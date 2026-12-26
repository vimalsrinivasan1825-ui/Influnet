/**
 * The flat two-colour icons on Home's cards and over the Messages groups: ink
 * for the object, the accent for the part that matters. Drawn on a 32 grid.
 */
import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '@/lib/theme';

export type FlatIconName = 'proposal' | 'todo' | 'requests' | 'messages' | 'money' | 'projects' | 'views' | 'visitors' | 'done' | 'verify';

const TICK = { fill: 'none', stroke: '#fff', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function FlatIcon({ name, size = 30 }: { name: FlatIconName; size?: number }) {
  const t = useTheme();
  const ink = t.color.content;
  const pop = t.color.brand;
  const soft = t.color.hairlineStrong;
  const art: Record<FlatIconName, ReactNode> = {
    proposal: (
      <>
        <Rect x={4} y={3} width={19} height={25} rx={5} fill={ink} />
        <Path d="M9 10h9M9 15h6" {...TICK} />
        <Circle cx={23} cy={22} r={7.5} fill={pop} stroke="#fff" strokeWidth={2} />
        <Path d="m19.8 22.2 2.3 2.2 4-4.3" {...TICK} />
      </>
    ),
    todo: (
      <>
        <Rect x={4} y={5} width={24} height={24} rx={6} fill={ink} />
        <Rect x={10} y={2} width={12} height={7} rx={3.5} fill={pop} stroke="#fff" strokeWidth={2} />
        <Path d="m9.5 15.5 1.7 1.7 3-3.3M18.5 15.5h4.5M18.5 22.5h4.5" {...TICK} />
        <Circle cx={11.8} cy={22.5} r={2.2} fill={pop} />
      </>
    ),
    requests: (
      <>
        <Rect x={7} y={3} width={18} height={17} rx={4.5} fill={pop} />
        <Path d="M12 9h8M12 13.5h5" {...TICK} />
        <Path d="M3 17.5h6.5c.8 0 1.5.5 1.8 1.2l.6 1.3c.3.7 1 1.2 1.8 1.2h4.6c.8 0 1.5-.5 1.8-1.2l.6-1.3c.3-.7 1-1.2 1.8-1.2H29V23a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z" fill={ink} stroke="#fff" strokeWidth={1.5} />
      </>
    ),
    messages: (
      <>
        <Path d="M8 4h11a6 6 0 0 1 6 6v3a6 6 0 0 1-6 6h-6l-5.4 4.2c-.7.5-1.6.1-1.6-.8V18.7A6 6 0 0 1 2 13v-3a6 6 0 0 1 6-6z" fill={ink} />
        <Path d="M17 13h8a5 5 0 0 1 5 5v2.5a5 5 0 0 1-2.5 4.3v2.9c0 .8-.9 1.2-1.5.8l-3.9-3H17a5 5 0 0 1-5-5V18a5 5 0 0 1 5-5z" fill={pop} stroke="#fff" strokeWidth={2} />
        <Circle cx={17} cy={19.4} r={1.4} fill="#fff" /><Circle cx={21} cy={19.4} r={1.4} fill="#fff" /><Circle cx={25} cy={19.4} r={1.4} fill="#fff" />
      </>
    ),
    money: (
      <>
        <Rect x={2} y={10} width={23} height={17} rx={5} fill={ink} />
        <Circle cx={12} cy={18.5} r={4} fill={soft} />
        <Circle cx={22} cy={11} r={8} fill={pop} stroke="#fff" strokeWidth={2} />
        <Path d="M19.2 7.6h5.8M19.2 10.4h5.8M19.6 7.6c4.2 0 4.2 5.2 0 5.2l3.6 2.8" {...TICK} strokeWidth={1.7} />
      </>
    ),
    projects: (
      <>
        <Path d="M3 9a5 5 0 0 1 5-5h4.2c1.3 0 2.5.5 3.4 1.4L17.2 7H24a5 5 0 0 1 5 5v11a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z" fill={ink} />
        <Path d="M3 15a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z" fill={pop} />
        <Path d="M10 17v5M16 17v3M22 17v5" {...TICK} />
      </>
    ),
    views: (
      <>
        <Path d="M1.8 17.3a2.6 2.6 0 0 1 0-2.6C5 9.2 10 6 16 6s11 3.2 14.2 8.7c.5.8.5 1.8 0 2.6C27 22.8 22 26 16 26S5 22.8 1.8 17.3z" fill={ink} />
        <Circle cx={16} cy={16} r={6.5} fill={pop} stroke="#fff" strokeWidth={2} />
        <Circle cx={18.2} cy={13.8} r={1.7} fill="#fff" />
      </>
    ),
    visitors: (
      <>
        <Rect x={2} y={4} width={25} height={20} rx={5.5} fill={ink} />
        <Path d="M7.5 9.5h.01M12 9.5h.01M7.5 15.5h6" {...TICK} />
        <Path d="M15.3 14.8c-.4-1 .6-1.9 1.6-1.5l12 4.9c1.1.4 1 2-.1 2.3l-4.6 1.4a1.5 1.5 0 0 0-1 1l-1.5 4.7c-.4 1.1-1.9 1.2-2.3.1z" fill={pop} stroke="#fff" strokeWidth={2} strokeLinejoin="round" />
      </>
    ),
    done: (
      <>
        <Circle cx={16} cy={16} r={13} fill={ink} />
        <Path d="m10.5 16.5 3.8 3.7 7.3-7.7" {...TICK} strokeWidth={3} />
      </>
    ),
    verify: (
      <>
        <Path d="M16 2.5 27 6.5v8.6c0 6.9-4.6 11.7-11 14.4C9.6 26.8 5 22 5 15.1V6.5z" fill={ink} strokeLinejoin="round" />
        <Path d="m11 15.8 3.5 3.4 6.7-7.1" {...TICK} strokeWidth={3} />
      </>
    ),
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" accessible={false}>
      {art[name]}
    </Svg>
  );
}
