/**
 * Opens a page in the phone's browser and answers when the person is back in the app.
 *
 * openBrowserAsync does that by itself on an iPhone. On Android it answers `opened`
 * at once, while the page is still in front, so whatever the page should have saved
 * is not there yet. There we wait for the app to leave and return.
 */
export interface AppStates {
  addEventListener(type: 'change', on: (state: string) => void): { remove(): void };
}

export async function openAndReturn(open: () => Promise<{ type: string }>, app: AppStates): Promise<void> {
  let left = false;
  let back = () => {};
  const returned = new Promise<void>((resolve) => { back = resolve; });
  // Listens before opening: on a fast phone the app leaves before `open` answers.
  const sub = app.addEventListener('change', (state) => {
    if (state !== 'active') left = true;
    else if (left) back();
  });
  try {
    if ((await open()).type === 'opened') await returned;
  } finally {
    sub.remove();
  }
}
