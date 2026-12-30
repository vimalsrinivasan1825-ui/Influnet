/** Things to pick from as big picture cards, two in a row. The rest waits behind one tap. */
import { useState } from 'react';
import { Pressable, View, type ImageSourcePropType } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import Animated, { FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { useTheme } from '@/lib/theme';
import { Button, Field, Txt } from '@/components/ui';

export interface PictureOption { value: string; label: string; art: ImageSourcePropType }

export function PictureGrid({ options, chosen, onToggle, onAdd, onAdding, first = 6 }: { options: PictureOption[]; chosen: string[]; onToggle: (v: string) => void; /** Lets them type one that is not in the list. */ onAdd?: (v: string) => void; onAdding?: () => void; first?: number }) {
  const t = useTheme();
  const still = useReducedMotion();
  // What they chose earlier is never hidden behind "Show more".
  const [all, setAll] = useState(() => options.slice(first).some((o) => chosen.includes(o.value)));
  const [own, setOwn] = useState('');
  const add = () => {
    if (!own.trim()) return;
    onAdd?.(own);
    setOwn('');
  };
  const shown = all ? options : options.slice(0, first);
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {shown.map((o, i) => {
          const on = chosen.includes(o.value);
          return (
            <Animated.View key={o.value} entering={still ? undefined : FadeInDown.delay(Math.min((i % first) * 45, 300)).duration(320)} style={{ width: '46%', flexGrow: 1 }}>
              <Pressable
                onPress={() => { void Haptics.selectionAsync(); onToggle(o.value); }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={o.label}
                style={({ pressed }) => ({
                  height: 156, borderRadius: 26, alignItems: 'center', justifyContent: 'space-between', paddingTop: 16, paddingBottom: 14, paddingHorizontal: 8,
                  backgroundColor: on ? t.color.brandSoft : '#F3F3F5', borderWidth: 2.5, borderColor: on ? t.color.brand : 'transparent', transform: [{ scale: pressed ? 0.96 : 1 }],
                })}
              >
                <Image source={o.art} contentFit="contain" accessible={false} style={{ width: 92, height: 88 }} />
                <Txt variant="bodyStrong" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{o.label}</Txt>
                {on ? (
                  <Animated.View entering={still ? undefined : ZoomIn.duration(180)} style={{ position: 'absolute', top: 10, right: 10, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.brand }}>
                    <Check size={17} strokeWidth={3} color={t.color.white} />
                  </Animated.View>
                ) : null}
              </Pressable>
            </Animated.View>
          );
        })}
      </View>
      {!all && options.length > first ? <Button variant="secondary" size="md" label={onAdd ? `${options.length - first} more, or add your own` : `Show ${options.length - first} more`} onPress={() => setAll(true)} /> : null}
      {all && onAdd ? (
        <View style={{ gap: 10, paddingTop: 4 }}>
          <Field label="Not in the list?" value={own} onChangeText={setOwn} placeholder="Type your niche, like Pottery" maxLength={30} autoCapitalize="words" returnKeyType="done" onSubmitEditing={add} onFocus={onAdding} />
          {own.trim() ? <Button variant="secondary" size="md" label={`Add ${own.trim()}`} onPress={add} /> : null}
        </View>
      ) : null}
    </View>
  );
}
