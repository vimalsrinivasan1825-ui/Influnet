/**
 * What a browser needs before the first screen: pop-ups, sharing and links that
 * react-native-web leaves empty, and a page that behaves like an app.
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, Keyboard, Linking, Share, TextInput, type AlertButton } from 'react-native';
import { router } from 'expo-router';
import { AlertCard } from '@/web/alert-card';
import { openUrl } from '@/web/open-url';

// react-native-web's Alert does nothing at all, which would swallow every
// "are you sure?" and every error the app shows.
Alert.alert = (title: string, message?: string, buttons?: AlertButton[], options?: { onDismiss?: () => void }) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const close = (after?: () => void) => {
    root.unmount();
    host.remove();
    after?.();
  };
  root.render(
    createElement(AlertCard, {
      title,
      message,
      buttons: buttons?.length ? buttons : [{ text: 'OK' }],
      onPick: (b) => close(() => b?.onPress?.()),
      onDismiss: () => close(options?.onDismiss),
    }),
  );
};

Linking.openURL = async (url: string) => {
  openUrl(url);
  return true;
};

Share.share = async (content) => {
  const url = 'url' in content ? content.url : undefined;
  const text = 'message' in content ? content.message : undefined;
  if (navigator.share) {
    await navigator.share({ title: content.title, text, url });
  } else {
    await navigator.clipboard.writeText([text, url].filter(Boolean).join(' '));
    Alert.alert('Copied', 'Paste it anywhere to share it.');
  }
  return { action: Share.sharedAction, activityType: null };
};

// react-native-web has it under its old name.
const inputs = TextInput.State as unknown as { currentlyFocusedField: () => unknown; currentlyFocusedInput?: () => unknown };
inputs.currentlyFocusedInput ??= () => inputs.currentlyFocusedField();

// "Tap outside a field to put the keyboard away" also hears the tap ON the field
// in a browser, which closed it before a letter could be typed.
const dismiss = Keyboard.dismiss;
Keyboard.dismiss = () => {
  const tapped = window.event?.type === 'click' ? (window.event.target as Element | null) : null;
  if (tapped && tapped === document.activeElement) return;
  dismiss.call(Keyboard);
};

/** Going back, a screen comes in from the left (SCREEN_ENTER, screen-motion.web.tsx). */
let forward: ReturnType<typeof setTimeout>;
const fromTheLeft = () => {
  document.documentElement.style.setProperty('--screen-from', '-26vw');
  clearTimeout(forward);
  forward = setTimeout(() => document.documentElement.style.removeProperty('--screen-from'), 600);
};
window.addEventListener('popstate', fromTheLeft);
const back = router.back;
router.back = () => {
  fromTheLeft();
  // A link can open any screen first, with nothing behind it to go back to.
  if (router.canGoBack()) back();
  else router.replace('/home');
};

/**
 * The page is as tall as what can be seen, so when the phone's keyboard opens
 * the bar at the bottom rides up with it, as it does in the app.
 */
const view = window.visualViewport;
const fit = () => {
  // Pinched to look closer: that is not a smaller page.
  if (view && view.scale > 1.01) return;
  window.scrollTo(0, 0);
  const page = document.documentElement.style;
  page.setProperty('--app-h', `${view ? view.height : window.innerHeight}px`);
  // An iPhone slides the page up to show a field. Whatever scrollTo could not undo
  // is followed, or the top of the screen is out of sight and the bottom is blank.
  page.setProperty('--app-top', `${view ? Math.max(0, view.offsetTop) : 0}px`);
};
fit();
view?.addEventListener('resize', fit);
view?.addEventListener('scroll', fit);

const style = document.createElement('style');
style.textContent = `
html, body { height: var(--app-h, 100%); overflow: hidden; overscroll-behavior: none; position: fixed; inset: var(--app-top, 0px) 0 auto 0; -webkit-text-size-adjust: 100%; }
#root { height: 100%; display: flex; }
* { -webkit-tap-highlight-color: transparent; }
a, button, [role=button], [role=tab], [role=link] { -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
input, textarea, [contenteditable] { outline: none; user-select: text; -webkit-user-select: text; }
/* iPhones zoom the whole page into any field with smaller text. */
@supports (-webkit-touch-callout: none) { input, textarea { font-size: max(16px, 1em) !important; } }
/* A message box grows with its text, as it does in the app. */
/* A browser gives a field a width of its own, so six code boxes ran off the screen. */
input { min-width: 0; }
textarea { field-sizing: content; }
::-webkit-scrollbar { display: none; }
* { scrollbar-width: none; }
@keyframes app-screen-in { from { opacity: 0; transform: translateX(var(--screen-from, 26vw)); } }
@keyframes app-alert-in { from { opacity: 0; transform: scale(.94); } }
@keyframes app-fade-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { :root { --screen-from: 0px; } [data-app-alert], [data-app-alert] * { animation: none !important; } }
`;
document.head.appendChild(style);
