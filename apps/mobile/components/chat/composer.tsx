/**
 * The message box. It owns what is being typed, so the thread above is not
 * drawn again on every key, and it is always ready: a message written with no
 * connection waits in the thread and goes when there is one.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { ArrowUp, ClipboardPaste, FileText, Plus, X } from 'lucide-react-native';
import { Field, Txt } from '@/components/ui';
import type { OutgoingFile } from '@/lib/chat-messages';
import { useTheme } from '@/lib/theme';

/** The picture on the clipboard as a file to send, or null. iOS may ask first. */
export async function copiedImage(): Promise<OutgoingFile | null> {
  const img = await Clipboard.getImageAsync({ format: 'jpeg', jpegQuality: 0.9 }).catch(() => null);
  if (!img?.data) return null;
  return { uri: img.data, name: `pasted-${Date.now()}.jpg`, mime: 'image/jpeg', image: true };
}

export function Composer({ draft, files, bottom, onDraft, onFiles, onAttach, onSend }: {
  /** Set once the saved draft has been read; typing is then the composer's own. */
  draft: string;
  files: OutgoingFile[];
  bottom: number;
  onDraft: (text: string) => void;
  onFiles: (files: OutgoingFile[]) => void;
  onAttach: () => void;
  onSend: (text: string) => void;
}) {
  const t = useTheme();
  const [text, setText] = useState(draft);
  const [canPaste, setCanPaste] = useState(false);
  /** Offered once until they leave and return: a picture can sit there for days. */
  const offered = useRef(false);

  useEffect(() => {
    if (draft) setText((now) => now || draft);
  }, [draft]);

  const change = (next: string) => {
    setText(next);
    onDraft(next);
  };

  // Asks only whether there is one, which shows no permission prompt.
  const lookForImage = async () => {
    if (offered.current) return;
    if (await Clipboard.hasImageAsync().catch(() => false)) {
      offered.current = true;
      setCanPaste(true);
    }
  };

  // Copying a picture means leaving for another app, and coming back with the
  // keyboard still up is not a new focus.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      offered.current = false;
      setCanPaste(false);
      void lookForImage();
    });
    return () => sub.remove();
  }, []);

  const paste = async () => {
    setCanPaste(false);
    const file = await copiedImage();
    if (file) onFiles([...files, file]);
  };

  const ready = !!text.trim() || files.length > 0;
  const send = () => {
    if (!ready) return;
    onSend(text.trim());
    change('');
  };

  return (
    <View style={{ backgroundColor: t.color.surfaceCard, paddingBottom: bottom + t.spacing.sm }}>
      {files.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingHorizontal: 14, paddingTop: 10 }}>
          {files.map((f, i) => (
            <View key={`${f.name}-${i}`} style={{ paddingTop: 6, paddingRight: 6 }}>
              {f.image ? (
                <Image source={{ uri: f.uri }} contentFit="cover" style={{ width: 68, height: 68, borderRadius: 14, backgroundColor: t.color.surfaceMuted }} />
              ) : (
                <View style={{ height: 68, maxWidth: 180, borderRadius: 14, paddingHorizontal: 12, gap: 6, justifyContent: 'center', backgroundColor: t.color.surfaceMuted }}>
                  <FileText size={18} color={t.color.content} />
                  <Txt variant="caption" numberOfLines={1}>{f.name}</Txt>
                </View>
              )}
              <Pressable
                onPress={() => onFiles(files.filter((_, n) => n !== i))}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${f.name}`}
                style={{ position: 'absolute', top: 0, right: 0, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.content }}
              >
                <X size={13} color={t.color.white} strokeWidth={2.6} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : canPaste ? (
        <Pressable
          onPress={paste}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginLeft: 14, marginTop: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: t.radii.pill, backgroundColor: t.color.surfaceMuted }}
        >
          <ClipboardPaste size={15} color={t.color.content} />
          <Txt variant="footnote" style={{ fontWeight: '600' }}>Paste copied image</Txt>
        </Pressable>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.spacing.sm, paddingHorizontal: 14, paddingTop: t.spacing.sm }}>
        <Pressable
          onPress={onAttach}
          accessibilityRole="button"
          accessibilityLabel="Attach"
          style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.surfaceCard, borderWidth: 1, borderColor: t.color.hairline }}
        >
          <Plus size={21} color={t.color.content} />
        </Pressable>
        <Field
          containerStyle={{ flex: 1 }}
          value={text}
          onChangeText={change}
          onFocus={() => void lookForImage()}
          placeholder={files.length ? 'Add a caption' : 'Message'}
          multiline
          style={{ minHeight: 44, maxHeight: 120 }}
        />
        <Pressable
          onPress={send}
          disabled={!ready}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: ready ? t.color.brand : t.color.hairlineStrong }}
        >
          <ArrowUp size={21} color={t.color.white} strokeWidth={2.4} />
        </Pressable>
      </View>
    </View>
  );
}
