/**
 * One message in a conversation. Memoised: the thread redraws while someone
 * types, and only the bubble that changed should be drawn again.
 */
import { memo } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { AlertCircle, Check, CheckCheck, Clock, FileText } from 'lucide-react-native';
import { Txt } from '@/components/ui';
import { formatMessageTime } from '@/lib/format';
import type { ChatAttachment, ChatMessage, OutgoingFile } from '@/lib/chat-messages';
import { textParts } from '@/lib/message-links';
import { useTheme } from '@/lib/theme';

/**
 * Same six types (and same emoji) as the web dashboard's default reaction bar
 * — see `defaultReactionOptions` in stream-chat-react. Keeping the type
 * strings identical means a reaction added on one platform renders correctly
 * on the other.
 */
export const REACTIONS: { type: string; emoji: string }[] = [
  { type: 'like', emoji: '👍' },
  { type: 'love', emoji: '❤️' },
  { type: 'haha', emoji: '😂' },
  { type: 'wow', emoji: '😮' },
  { type: 'sad', emoji: '😔' },
  { type: 'fire', emoji: '🔥' },
];
const REACTION_EMOJI = new Map(REACTIONS.map((r) => [r.type, r.emoji]));

export const openLink = (href: string) => void Linking.openURL(href).catch(() => {});

function hostOf(href: string) {
  return href.replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#]/)[0];
}

/** What a file still on this phone looks like while it uploads. */
const local = (f: OutgoingFile): ChatAttachment =>
  f.image ? { type: 'image', image_url: f.uri } : { type: 'file', title: f.name };

export interface BubbleProps {
  message: ChatMessage;
  mine: boolean;
  /** The other side's bubble colour: it depends on the wallpaper. */
  theirs: string;
  scale: number;
  seen: boolean;
  quotedSender: string;
  onActions: (m: ChatMessage) => void;
  onImage: (url: string) => void;
  onReact: (m: ChatMessage, type: string) => void;
  onRetry: (m: ChatMessage) => void;
}

export const MessageBubble = memo(function MessageBubble({
  message, mine, theirs, scale, seen, quotedSender, onActions, onImage, onReact, onRetry,
}: BubbleProps) {
  const t = useTheme();
  const ink = mine ? t.color.white : t.color.content;
  const faint = mine ? 'rgba(255,255,255,0.7)' : t.color.contentMuted;
  const tile = mine ? 'rgba(255,255,255,0.15)' : t.color.surfaceMuted;
  const failed = message.status === 'failed';
  const attachments = message.deleted ? [] : message.files?.length ? message.files.map(local) : message.attachments;
  const actions = () => {
    if (!message.deleted && !message.status) onActions(message);
  };

  return (
    <Pressable
      onPress={failed ? () => onRetry(message) : undefined}
      onLongPress={actions}
      accessibilityHint={failed ? 'Not sent. Double tap to try again' : undefined}
      style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', gap: 3 }}
    >
      <View
        style={{
          // Your messages are ink, theirs white on the drawn paper (grey on the
          // plain ground, where white would vanish). Pink is kept for the deal
          // cards that need an action.
          backgroundColor: mine ? t.color.content : theirs,
          borderRadius: t.radii.lg,
          borderBottomRightRadius: mine ? 6 : t.radii.lg,
          borderBottomLeftRadius: mine ? t.radii.lg : 6,
          paddingHorizontal: 15,
          paddingVertical: 11,
          gap: 6,
          overflow: 'hidden',
        }}
      >
        {message.quoted && !message.deleted ? (
          <View style={{ borderLeftWidth: 2, borderLeftColor: mine ? t.color.brand2 : t.color.brand, paddingLeft: t.spacing.sm, opacity: 0.85 }}>
            <Txt variant="caption" style={{ fontWeight: '700', color: mine ? t.color.brand2 : t.color.brand }}>{quotedSender}</Txt>
            <Txt variant="caption" numberOfLines={1} style={{ color: mine ? t.color.white : t.color.contentSoft }}>
              {message.quoted.body || 'Message'}
            </Txt>
          </View>
        ) : null}

        {attachments.map((a, i) => {
          if (a.type === 'image') {
            return (
              <Pressable key={i} onPress={() => onImage(a.image_url!)} onLongPress={actions} accessibilityRole="imagebutton" accessibilityLabel="Photo. Tap to open">
                <Image
                  source={{ uri: a.image_url }}
                  // The same photo is a file on this phone first and an address later.
                  recyclingKey={`${message.id}-${i}`}
                  transition={0}
                  contentFit="cover"
                  style={{ width: 220, height: 220, borderRadius: t.radii.md, backgroundColor: tile, opacity: message.status ? 0.6 : 1 }}
                />
              </Pressable>
            );
          }
          if (a.type === 'link') {
            return (
              <Pressable key={i} onPress={() => openLink(a.link_url!)} onLongPress={actions} accessibilityRole="link" style={{ width: 240, maxWidth: '100%', borderRadius: t.radii.md, overflow: 'hidden', backgroundColor: tile }}>
                {a.image_url ? <Image source={{ uri: a.image_url }} contentFit="cover" style={{ width: '100%', height: 126 }} /> : null}
                <View style={{ padding: 10, gap: 2 }}>
                  {a.title ? <Txt variant="footnote" numberOfLines={2} style={{ fontWeight: '700', color: ink }}>{a.title}</Txt> : null}
                  {a.text ? <Txt variant="caption" numberOfLines={2} style={{ color: faint }}>{a.text}</Txt> : null}
                  <Txt variant="caption" numberOfLines={1} style={{ color: faint }}>{hostOf(a.link_url!)}</Txt>
                </View>
              </Pressable>
            );
          }
          return (
            <Pressable
              key={i}
              onPress={a.asset_url ? () => openLink(a.asset_url!) : undefined}
              onLongPress={actions}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, backgroundColor: tile, borderRadius: t.radii.md, padding: t.spacing.sm }}
            >
              <FileText size={18} color={ink} />
              <Txt variant="footnote" numberOfLines={1} style={{ flexShrink: 1, color: ink, fontSize: 13 * scale, lineHeight: 18 * scale }}>
                {a.title || 'File'}
              </Txt>
            </Pressable>
          );
        })}

        {message.deleted ? (
          <Txt variant="body" style={{ color: faint, fontStyle: 'italic', fontSize: 15 * scale, lineHeight: 22 * scale }}>Message deleted</Txt>
        ) : message.body ? (
          /* Scaled by the reader's own chat text size, on top of the OS setting.
             See lib/use-chat-display.ts. */
          <Txt variant="body" style={{ color: ink, fontSize: 16 * scale, lineHeight: 23 * scale }}>
            {textParts(message.body).map((p, i) =>
              p.href ? (
                <Txt
                  key={i}
                  accessibilityRole="link"
                  onPress={() => openLink(p.href!)}
                  onLongPress={actions}
                  style={{ color: mine ? t.color.brand2 : t.color.brand, fontSize: 16 * scale, lineHeight: 23 * scale, textDecorationLine: 'underline' }}
                >
                  {p.text}
                </Txt>
              ) : (
                p.text
              ),
            )}
          </Txt>
        ) : null}

        {/* Inside the bubble: small grey type on the drawn paper cannot be read. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, alignSelf: 'flex-end', marginTop: -3 }}>
          <Txt variant="caption" style={{ color: faint, fontSize: 11 * scale, lineHeight: 15 * scale }}>
            {message.edited && !message.deleted ? 'Edited · ' : ''}
            {formatMessageTime(message.created_at)}
          </Txt>
          {/* Only on your own: waiting, sent, seen. Stream has no "delivered"
              we could show honestly. */}
          {!mine || message.deleted || failed ? null : message.status === 'sending' ? (
            <Clock size={12} color={faint} accessibilityLabel="Sending" />
          ) : seen ? (
            <CheckCheck size={13} color={t.color.brand2} accessibilityLabel="Seen" />
          ) : (
            <Check size={13} color={faint} accessibilityLabel="Sent" />
          )}
        </View>
      </View>

      {failed ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', borderRadius: t.radii.pill, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: t.color.dangerSoft }}>
          <AlertCircle size={12} color={t.color.danger} />
          <Txt variant="caption" tone="danger" style={{ fontWeight: '600' }}>Not sent. Tap to try again</Txt>
        </View>
      ) : null}

      {message.reactions.length > 0 && !message.deleted ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -11, marginHorizontal: 12, alignSelf: mine ? 'flex-end' : 'flex-start' }}>
          {message.reactions.map((r) => (
            <Pressable
              key={r.type}
              onPress={() => onReact(message, r.type)}
              onLongPress={actions}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`${REACTION_EMOJI.get(r.type) ?? r.type} ${r.count}${r.mine ? ', yours. Tap to take it back' : ''}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                minHeight: 27,
                paddingHorizontal: 8,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: r.mine ? t.color.brand : t.color.hairline,
                backgroundColor: r.mine ? t.color.brandSoft : t.color.surfaceCard,
              }}
            >
              <Txt variant="caption" style={{ fontSize: 14, lineHeight: 19 }}>{REACTION_EMOJI.get(r.type) ?? r.type}</Txt>
              {r.count > 1 ? <Txt variant="caption" tone="soft" style={{ fontSize: 12, fontWeight: '600' }}>{r.count}</Txt> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
});
