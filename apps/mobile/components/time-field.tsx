/**
 * A time-of-day picker in plain JS (a native picker would need a new store
 * build). Value in and out is "HH:MM" in 24-hour form.
 */
import { Pressable, View } from 'react-native';
import { Clock } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Chip, ChipRail, Txt } from '@/components/ui';

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

export function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useTheme();
  const [hh, mm] = /^\d{2}:\d{2}$/.test(value) ? value.split(':').map(Number) : [9, 0];
  const pm = hh >= 12;
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const set = (h12v: number, m: number, isPm: boolean) => {
    const h24 = (h12v % 12) + (isPm ? 12 : 0);
    onChange(`${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  };

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Clock size={16} color={t.color.contentMuted} />
        <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>{label}</Txt>
        <Txt variant="callout" style={{ marginLeft: 'auto', fontWeight: '700' }}>
          {h12}:{String(mm).padStart(2, '0')} {pm ? 'PM' : 'AM'}
        </Txt>
      </View>
      <ChipRail>
        {HOURS.map((h) => (
          <Chip key={h} label={String(h)} selected={h === h12} onPress={() => set(h, mm, pm)} />
        ))}
      </ChipRail>
      <ChipRail>
        {MINUTES.map((m) => (
          <Chip key={m} label={`:${String(m).padStart(2, '0')}`} selected={m === mm} onPress={() => set(h12, m, pm)} />
        ))}
      </ChipRail>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['AM', 'PM'] as const).map((p) => (
          <Pressable key={p} accessibilityRole="button" onPress={() => set(h12, mm, p === 'PM')} style={{ flex: 1 }}>
            <Chip label={p} selected={(p === 'PM') === pm} onPress={() => set(h12, mm, p === 'PM')} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}
