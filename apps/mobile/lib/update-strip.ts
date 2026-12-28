/** What the "Update ready" bar above the tab bar shows. Filled by lib/quiet-update.ts. */
import { create } from 'zustand';

interface UpdateStrip {
  state: 'hidden' | 'ready' | 'restarting' | 'stuck';
  restart: () => void;
}

export const useUpdateStrip = create<UpdateStrip>(() => ({ state: 'hidden', restart: () => {} }));
/** Until the next time the app is opened, when the update is used anyway. */
export const hideUpdateStrip = () => useUpdateStrip.setState({ state: 'hidden' });
