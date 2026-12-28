/** Once per visit: a refresh, or coming back from a payment, goes straight in. */
const KEY = 'influnet:intro-seen';
export const introSeen = (): boolean => sessionStorage.getItem(KEY) === '1';
export const markIntroSeen = (): void => sessionStorage.setItem(KEY, '1');
