import { View } from 'react-native';
import { Image } from 'expo-image';
import { personColor } from '@/lib/seed';
import { useTheme } from '@/lib/theme';
import { Txt } from './text';

/** Deterministic initials so a missing photo still reads as a person. */
function initialsOf(name?: string | null) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

/**
 * One colour per person, derived rather than stored.
 *
 * Every avatar used to be `brandSoft` with `brand` initials, which meant a
 * column of six people was six identical pink circles — the initials were
 * doing all the work, and two letters at 16pt is not something you recognise
 * peripherally. A person you have messaged before should be findable in a list
 * by colour before you read anything.
 *
 * Derived from the user id (falling back to the name) so it needs no column,
 * no migration and no backfill, and so the same person is the same colour on
 * every screen and in every list. Deliberately OFF the role accent: `brand`
 * recolours per signed-in role, and an identity that changes depending on who
 * is looking is not an identity.
 *
 * Deep grounds with white initials (personColor in lib/seed.ts).
 */
export function Avatar({
  uri,
  name,
  size = 44,
  seed,
}: {
  uri?: string | null;
  name?: string | null;
  size?: number;
  /**
   * What the colour is derived from — a user id. Falls back to the name, which
   * is stable enough to be useful and unstable enough to be worth avoiding:
   * two people called "Priya" would share a colour, and a rename would change
   * one. Pass the id wherever there is one.
   */
  seed?: string | null;
}) {
  const t = useTheme();

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: personColor(seed || name || '?'),
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: size, height: size }}
          contentFit="cover"
          transition={150}
          accessibilityLabel={name ? `${name}'s photo` : undefined}
        />
      ) : (
        <Txt
          style={{
            color: t.color.white,
            fontSize: size * 0.36,
            fontWeight: '700',
          }}
        >
          {initialsOf(name)}
        </Txt>
      )}
    </View>
  );
}
