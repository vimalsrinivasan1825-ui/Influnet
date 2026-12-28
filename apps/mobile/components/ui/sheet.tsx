/**
 * Bottom sheet — the app's default container for anything the web would put in
 * a modal, dropdown or side panel: filters, deal terms, stage actions,
 * confirmations.
 */
import {
  createContext,
  useContext,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Keyboard, TextInput, View, useWindowDimensions, type ScrollView } from 'react-native';
import BottomSheet, {
  BottomSheetBackdrop,
  BottomSheetFooter,
  BottomSheetScrollView,
  type BottomSheetScrollViewMethods,
  type BottomSheetBackdropProps,
  type BottomSheetFooterProps,
} from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import { useKeyboard } from '@/lib/use-keyboard';
import { roomUnder, RevealFocusedInputProvider, type RevealFocusedInput } from './keyboard-avoider';
import { Txt } from './text';

/** True inside a Sheet: fields there must use the sheet-aware TextInput to rise above the keyboard. */
const InSheetContext = createContext(false);
export const useInSheet = () => useContext(InSheetContext);

/**
 * Only `expand` and `close` are exposed — the two methods every caller in the
 * app actually uses. The sheet does not exist until `expand()`, so a wider
 * surface (collapse/snapToIndex/…) would have nothing to act on.
 */
export type SheetRef = { expand: () => void; close: () => void };

/** Longest wait for the keyboard to leave before a sheet opens anyway. */
const KEYBOARD_LEAVE = 400;

/** Open once the keyboard is out of the way: a sheet that arrives under one left
 *  up by the page behind it has no field of its own in focus, so never rises. */
function afterKeyboard(open: () => void) {
  if (!Keyboard.isVisible()) return open();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    sub.remove();
    clearTimeout(timer);
    open();
  };
  const sub = Keyboard.addListener('keyboardDidHide', go);
  const timer = setTimeout(go, KEYBOARD_LEAVE);
  Keyboard.dismiss();
}

/**
 * Scrolls a sheet to the field being typed in. The library lifts the sheet above
 * the keyboard and shortens its scroll area to what is left, but does not move the
 * content, so in a tall sheet the lower fields stayed out of sight.
 *
 * `top` is an empty view at the start of the content: how far it has moved above
 * the scroll area is how far the sheet is scrolled.
 */
function useRevealInSheet(footerHeight: { current: number }) {
  const scroller = useRef<BottomSheetScrollViewMethods>(null);
  const top = useRef<View>(null);
  const kb = useKeyboard();
  const reveal = useCallback<RevealFocusedInput>((delayMs = 0) => {
    setTimeout(() => {
      const input = TextInput.State.currentlyFocusedInput();
      // A plain ScrollView underneath, which the library's own type leaves out.
      const frame = (scroller.current as unknown as ScrollView | null)?.getNativeScrollRef?.();
      if (!input || !frame || !top.current) return;
      top.current.measureInWindow((_tx, start) => {
        frame.measureInWindow((_fx: number, fy: number, _fw: number, fh: number) => {
          input.measureInWindow((_ix, iy, _iw, ih) => {
            const margin = 24;
            const room = fh - footerHeight.current;
            const below = iy + ih + roomUnder(room, ih) - (fy + room);
            const above = iy - margin - fy;
            const delta = below > 0 ? below : above < 0 ? above : 0;
            if (delta) scroller.current?.scrollTo({ y: Math.max(0, fy - start + delta), animated: true });
          });
        });
      });
    }, delayMs);
  }, [footerHeight]);
  useEffect(() => {
    if (!kb.shown) return;
    // Once the sheet has risen, and again for a slow phone still moving it.
    reveal(kb.duration + 120);
    reveal(kb.duration + 450);
  }, [kb.shown, kb.top, kb.duration, reveal]);
  return { scroller, top, reveal };
}

/** Tap-to-dismiss scrim. */
function Backdrop(props: BottomSheetBackdropProps) {
  return <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={0.4} />;
}

/**
 * The buttons of a tall sheet. They stay put at its bottom, above the keyboard
 * when it is up, while the content scrolls behind them. Read from a context
 * because the library remounts its footer whenever it is handed a new function.
 */
const FooterContext = createContext<{ node: ReactNode; height: { current: number } } | null>(null);

function Footer(props: BottomSheetFooterProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboard();
  const footer = useContext(FooterContext);
  if (!footer?.node) return null;
  return (
    <BottomSheetFooter {...props}>
      <View
        onLayout={(e) => { footer.height.current = e.nativeEvent.layout.height; }}
        style={{
          gap: t.spacing.sm,
          paddingHorizontal: t.spacing.xl,
          paddingTop: t.spacing.md,
          paddingBottom: (kb.shown ? 0 : insets.bottom) + t.spacing.md,
          borderTopWidth: 1,
          borderTopColor: t.color.hairline,
          backgroundColor: t.color.surfaceCard,
        }}
      >
        {footer.node}
      </View>
    </BottomSheetFooter>
  );
}

export const Sheet = forwardRef<
  SheetRef,
  {
    title?: string;
    children: ReactNode;
    /** Fractions or points, e.g. ['50%'] — omit for content-height sizing. */
    snapPoints?: (string | number)[];
    /** Fixed at the bottom while the content scrolls. */
    footer?: ReactNode;
    /** The tallest a content-height sheet may grow, as a share of the screen. */
    maxHeight?: number;
    onClose?: () => void;
  }
>(function Sheet({ title, children, snapPoints, footer, maxHeight, onClose }, ref) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const inner = useRef<BottomSheet>(null);
  const footerHeight = useRef(0);
  const { scroller, top, reveal } = useRevealInSheet(footerHeight);
  const { height: screen } = useWindowDimensions();
  if (!footer) footerHeight.current = 0;
  /**
   * A tall sheet is one to read or fill in, so a finger on its content always
   * scrolls. Letting the content drag the sheet as well locks the scroll whenever
   * the sheet is a hair off its resting place, and it stuck. The handle and a tap
   * outside still close it.
   */
  const tall = !!snapPoints || !!footer || !!maxHeight;

  /**
   * The sheet is mounted only while it is open, and opens at index 0 rather
   * than mounting closed at index -1 and waiting to be expanded.
   *
   * A permanently-mounted `index={-1}` sheet has to resolve its own position,
   * and with `enableDynamicSizing` that resolution cannot finish until the
   * content has measured itself. In that window the sheet is on screen with
   * no settled detent, which is how Settings' "Delete your account?"
   * confirmation ended up peeking above the bottom edge — half-open, with
   * nothing pressed, ready to be swiped up. Moving it out of the ScrollView
   * changed how far it travelled but not that it appeared at all, because the
   * cause is the mount, not the parent.
   *
   * Not rendering it until `expand()` removes the window rather than
   * narrowing it: before the first tap there is no sheet to place, and after
   * it, opening at index 0 is the library's own animate-on-mount path, which
   * already waits for layout.
   */
  const [open, setOpen] = useState(false);

  useImperativeHandle(
    ref,
    () => ({
      expand: () => afterKeyboard(() => setOpen(true)),
      // Animate out when it is on screen; `handleClose` unmounts it once the
      // animation lands. With nothing mounted there is nothing to animate.
      close: () => (inner.current ? inner.current.close() : setOpen(false)),
    }),
    []
  );

  const handleClose = useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose]);

  if (!open) return null;

  return (
    <FooterContext.Provider value={{ node: footer, height: footerHeight }}>
    <BottomSheet
      ref={inner}
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose
      enableContentPanningGesture={!tall}
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      // Not "adjustResize": the app draws edge to edge, so Android never resizes
      // the window. Told that it does, the sheet waits for a resize that does not
      // come and its fields stay under the keyboard.
      android_keyboardInputMode="adjustPan"
      enableDynamicSizing={!snapPoints}
      maxDynamicContentSize={maxHeight ? screen * maxHeight : undefined}
      footerComponent={footer ? Footer : undefined}
      onClose={handleClose}
      backdropComponent={Backdrop}
      handleIndicatorStyle={{ backgroundColor: t.color.hairlineStrong, width: 40 }}
      backgroundStyle={{
        backgroundColor: t.color.surfaceCard,
        borderTopLeftRadius: t.radii.xl,
        borderTopRightRadius: t.radii.xl,
      }}
    >
      <BottomSheetScrollView
        ref={scroller}
        enableFooterMarginAdjustment={!!footer}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: t.spacing.xl,
          // With a footer, the library adds its height to this.
          paddingBottom: (footer ? 0 : insets.bottom) + t.spacing.xl,
          gap: t.spacing.md,
        }}
      >
        <View ref={top} collapsable={false} style={{ marginBottom: -t.spacing.md }} />
        {title ? (
          <Txt variant="title2" style={{ marginBottom: t.spacing.xs }}>
            {title}
          </Txt>
        ) : null}
        <RevealFocusedInputProvider value={reveal}>
          <InSheetContext.Provider value>{children}</InSheetContext.Provider>
        </RevealFocusedInputProvider>
      </BottomSheetScrollView>
    </BottomSheet>
    </FooterContext.Provider>
  );
});

/** Sticky footer inside a screen — sign-off bars, primary CTAs. */
export function StickyFooter({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboard();

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderTopColor: t.color.hairline,
        backgroundColor: t.color.surfaceCard,
        paddingHorizontal: t.spacing.screen,
        paddingTop: t.spacing.md,
        // The bottom inset clears the home indicator. With the keyboard up the
        // keyboard is what sits there, and `KeyboardAvoider` has already lifted
        // this footer clear of it — keeping the inset would just wedge a strip
        // of dead space between the button and the keys.
        paddingBottom: (kb.shown ? 0 : insets.bottom) + t.spacing.md,
        gap: t.spacing.sm,
      }}
    >
      {children}
    </View>
  );
}
