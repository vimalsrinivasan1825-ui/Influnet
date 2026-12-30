/**
 * The signed-in creator's own design data, for the app's preview: built from
 * the same filtered public view their visitors get, read fresh.
 */
import { loadPublicCreator, loadPublicCreatorExtras } from '@/lib/public-profile/load-public-creator';
import { creatorView } from '@/lib/public-profile/creator-view';
import { designPerson } from './person';

export async function myDesignPerson(userId: string, username: string | null | undefined, origin: string) {
  if (!username) return null;
  const profile = await loadPublicCreator(username, true);
  // The name must lead back to the caller: never build somebody else's.
  if (!profile || profile.userId !== userId) return null;
  const extras = await loadPublicCreatorExtras(userId, true);
  const view = creatorView(profile, extras, { origin, useMock: false });
  return designPerson(view, { levelUp: extras.levelUp, featured: extras.layout.featured });
}
