/** Sending a brand to your Influnet page: the one thing a creator does to bring a deal in. */
import { Share } from 'react-native';
import { router } from 'expo-router';
import { publicProfileUrl } from './site';

/** What to answer a brand that wrote on Instagram or WhatsApp. */
export const brandReply = (username: string) =>
  `Hi! Thanks for reaching out. Please send your request on my Influnet page and we can do the whole project there: ${publicProfileUrl(username)}`;

/** Opens the phone's share sheet. Without a username there is no link yet, so it opens the profile. */
export function sendLinkToBrand(username: string | null | undefined) {
  if (!username) return router.push('/edit-profile');
  void Share.share({ message: brandReply(username) }).catch(() => {});
}
