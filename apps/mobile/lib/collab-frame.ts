import { Platform } from 'react-native';

/**
 * The app is running inside the console's phone frame (Admin > First collab > Screens).
 * It then never reads the login and never calls the server: the browser is signed in as an
 * admin, and the app must not use, refresh or end that. Kept free of other imports, because
 * the API client needs it too.
 */
export const inCollabFrame = (): boolean =>
  Platform.OS === 'web' && typeof window !== 'undefined' && window.parent !== window && window.location.pathname.endsWith('/first-collab/preview');
