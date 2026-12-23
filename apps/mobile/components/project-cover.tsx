/**
 * The square badge that fronts a project in a list. Its object comes from
 * `lookForProject`, which reads the title and falls back to one of several
 * neutral looks fixed by the project's id (see lib/project-icon.ts).
 */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { PROJECT_ART } from '@/lib/topic-art';
import { lookForProject, type ProjectLook } from '@/lib/project-icon';

export function useProjectLook(title?: string | null, seed?: string | null): ProjectLook {
  return lookForProject(title, seed);
}

/** The square badge that fronts a project in a list. */
export function ProjectIcon({
  title,
  /**
   * The project's id. Only decides WHICH neutral look an unclassifiable title
   * gets — see lib/project-icon.ts. Always pass it; omitting it collapses
   * every unmatched project back onto the one slate folder.
   */
  seed,
  size = 56,
  look,
}: {
  title?: string | null;
  seed?: string | null;
  size?: number;
  /** Pass a look already computed by the caller rather than recomputing it. */
  look?: ProjectLook;
}) {
  const resolved = look ?? lookForProject(title, seed);

  return (
    <View
      style={{
        width: size,
        height: size,
        // Squircle rather than a circle: a circle is a person in this app, and
        // a project is not a person. The shape is the first thing that says
        // which kind of thing you are looking at.
        borderRadius: Math.round(size * 0.32),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: resolved.bg,
      }}
    >
      <Image
        source={PROJECT_ART[resolved.glyph]}
        contentFit="contain"
        accessible={false}
        style={{ width: Math.round(size * 0.68), height: Math.round(size * 0.68) }}
      />
    </View>
  );
}
