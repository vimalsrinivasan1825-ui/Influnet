/**
 * "Add this line to your bio": for a creator whose Instagram bio we have read and
 * found without it. Copied or closed, it stays away for a week; the next follower
 * update that finds the line ends it for good.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { CopyForBio } from '@/components/copy-for-bio';
import { Card, Txt } from '@/components/ui';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const keyFor = (userId: string) => `influnet.bio-line.v1.${userId}`;

/** Is the card due on this phone? False until storage has answered. */
export function useBioLineDue(userId: string | null | undefined, missing: boolean) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    let live = true;
    setDue(false);
    if (!userId || !missing) return;
    void AsyncStorage.getItem(keyFor(userId))
      .catch(() => null)
      .then((at) => live && setDue(Date.now() - Number(at ?? 0) > WEEK));
    return () => {
      live = false;
    };
  }, [userId, missing]);
  return due;
}

export function BioLineCard({ userId, link }: { userId: string; link: string }) {
  const t = useTheme();
  const [closed, setClosed] = useState(false);
  const snooze = () => void AsyncStorage.setItem(keyFor(userId), String(Date.now())).catch(() => {});
  if (closed) return null;
  return (
    <Card style={{ gap: t.spacing.md, borderWidth: 0 }}>
      <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="title3">Add this line to your Instagram bio</Txt>
          <Txt variant="footnote" tone="muted">
            It tells brands to reach you here. We look for it whenever your follower count updates.
          </Txt>
        </View>
        <Pressable
          onPress={() => {
            snooze();
            setClosed(true);
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Close for a week"
        >
          <X size={18} color={t.color.contentMuted} />
        </Pressable>
      </View>
      {/* Copying leaves it up for now: they may want the link next. */}
      <CopyForBio link={link} onCopied={snooze} />
    </Card>
  );
}
