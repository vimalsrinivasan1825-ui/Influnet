import { Avatar } from '@/components/ui';
import { usePersonPhoto, type Person } from '@/lib/people-photos';

/** Someone else's round picture: their photo or logo, or their initials without one. */
export function PersonAvatar({ id, role, username, name, size }: Person & { name?: string | null; size?: number }) {
  const uri = usePersonPhoto({ id, role, username });
  return <Avatar uri={uri} name={name} seed={id} size={size} />;
}
