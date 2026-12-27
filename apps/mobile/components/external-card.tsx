/** A creator's own project (a customer outside Influnet) in the list. */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatCurrency } from '@/lib/format';
import { lookForProject } from '@/lib/project-icon';
import { ProjectIcon } from '@/components/project-cover';
import { Card, PressableScale, Txt } from '@/components/ui';

export interface ExternalProject {
  id: string;
  title: string;
  customer_name: string | null;
  budget: number | null;
  status: 'planning' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  due_date: string | null;
}

const STATUS: Record<ExternalProject['status'], string | null> = {
  planning: 'Not started', active: null, on_hold: 'On hold', completed: 'Finished', cancelled: 'Cancelled',
};

export function ExternalCard({ project: p }: { project: ExternalProject }) {
  const router = useRouter();
  const due = p.due_date ? new Date(`${p.due_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null;
  const status = STATUS[p.status] ?? (due ? `Due ${due}` : 'Going on');
  const meta = [p.customer_name, p.budget != null ? formatCurrency(p.budget) : null].filter(Boolean).join(' · ') || 'No customer named';
  return (
    <PressableScale
      onPress={() => router.push({ pathname: '/external-project', params: { id: p.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${p.title}. ${meta}. ${status}`}
    >
      <Card style={{ borderRadius: 26, padding: 14, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <ProjectIcon look={lookForProject(p.title, p.id)} size={64} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="title3" numberOfLines={2}>{p.title}</Txt>
          <Txt variant="footnote" tone="muted" numberOfLines={1}>{meta}</Txt>
          <Txt variant="footnote" tone="soft" style={{ fontWeight: '700' }}>{status}</Txt>
        </View>
      </Card>
    </PressableScale>
  );
}
