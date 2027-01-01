/**
 * The design for a creator's topic, standing on the edge of the card that gives it to
 * them: their own page in it, small. The topic's object holds the place until it is drawn.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { nicheDesign, type DesignKind } from '@influnet/core/page-designs';
import { designById } from '@/lib/page-designs/catalog';
import { useMyPage } from '@/lib/page-designs/use-my-page';
import { topicArt } from '@/lib/topic-art';
import { useTheme } from '@/lib/theme';
import { DesignStills } from '@/components/page-designs/design-view';

export function NewLook({ design, height }: { design: DesignKind; height: number }) {
  const t = useTheme();
  const { person } = useMyPage();
  const look = designById(design)!;
  const paper = nicheDesign(design)?.paper;
  const width = Math.round(height * 0.68);
  const [drawn, setDrawn] = useState<'wait' | 'ready' | 'failed'>('wait');
  // After the card has come up, so it comes up smoothly.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSettled(true), 620); return () => clearTimeout(timer); }, []);

  return (
    // It grows upwards: the foot stays where a medal's would be.
    <View accessible accessibilityLabel={`Your page in ${look.name}`} style={[{ position: 'absolute', bottom: -66, width, height, borderRadius: 24, backgroundColor: t.color.surfaceCard, padding: 5 }, t.shadows.card]}>
      <View style={{ flex: 1, borderRadius: 19, overflow: 'hidden', backgroundColor: paper, alignItems: 'center', justifyContent: 'center' }}>
        {drawn === 'failed'
          ? <Image source={look.art} contentFit="cover" contentPosition="top" style={{ width: '100%', height: '100%' }} />
          : <Image source={topicArt(look.niche ?? '')} contentFit="contain" style={{ width: width * 0.5, height: width * 0.5 }} />}
        {settled && person && drawn !== 'failed' ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: drawn === 'ready' ? 1 : 0 }}>
            <DesignStills boxes={[{ kind: design, x: 0, y: 0, w: width - 10, h: height - 10 }]} person={person} radius={19} onState={setDrawn} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
