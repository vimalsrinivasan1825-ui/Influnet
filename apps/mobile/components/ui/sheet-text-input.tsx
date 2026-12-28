/**
 * The text input for a field inside a Sheet.
 *
 * The library's own BottomSheetTextInput lifts the sheet above the keyboard, but
 * is built on the gesture handler's input, which on Android takes a touch the
 * moment it lands and cancels the scroll. A form is mostly fields, so dragging
 * it from anywhere but a heading did nothing. This is React Native's input, which
 * lets a drag through, with the same word to the sheet about who has the keyboard.
 */
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { TextInput, findNodeHandle, type TextInputProps } from 'react-native';
import { useBottomSheetInternal } from '@gorhom/bottom-sheet';

export function SheetTextInput({ ref, onFocus, onBlur, ...rest }: TextInputProps & { ref?: Ref<TextInput | null> }) {
  const input = useRef<TextInput>(null);
  const { animatedKeyboardState, textInputNodesRef } = useBottomSheetInternal();
  useImperativeHandle(ref, () => input.current!, []);

  useEffect(() => {
    const node = findNodeHandle(input.current);
    const nodes = textInputNodesRef.current;
    if (!node) return;
    nodes.add(node);
    return () => {
      nodes.delete(node);
      if (animatedKeyboardState.get().target === node) animatedKeyboardState.set((s) => ({ ...s, target: undefined }));
    };
  }, [animatedKeyboardState, textInputNodesRef]);

  return (
    <TextInput
      ref={input}
      // A long field grows with its text, so it never needs a scroll of its own
      // to compete with the sheet's (iOS).
      scrollEnabled={rest.multiline ? false : undefined}
      {...rest}
      onFocus={(e) => {
        const target = e.nativeEvent.target;
        animatedKeyboardState.set((s) => ({ ...s, target }));
        onFocus?.(e);
      }}
      onBlur={(e) => {
        // Going to another field of this sheet keeps the keyboard, and the sheet up.
        const now = findNodeHandle(TextInput.State.currentlyFocusedInput() as unknown as TextInput | null);
        const moved = !!now && textInputNodesRef.current.has(now);
        if (!moved && animatedKeyboardState.get().target === e.nativeEvent.target) {
          animatedKeyboardState.set((s) => ({ ...s, target: undefined }));
        }
        onBlur?.(e);
      }}
    />
  );
}
