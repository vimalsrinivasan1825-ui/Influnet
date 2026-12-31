/** After the plan: paste the reel's link, then send its views as they grow. */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { collabSay, parseReelLink, type FirstCollab, type FirstCollabTerms } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import type { CollabAction } from '@/lib/first-collab';
import { uploadImage, type PickedImage } from '@/lib/upload';
import { ReelChecks, WhiteCard } from '@/components/first-collab/parts';
import { Button, Field, ProgressBar, Txt } from '@/components/ui';

type Step = (b: CollabAction) => Promise<boolean>;

const MUSTS = ['must_show', 'must_tag', 'must_ad'] as const;

export function Musts({ terms }: { terms: FirstCollabTerms }) {
  const t = useTheme();
  return (
    <WhiteCard>
      <Txt variant="title3">{collabSay(terms, 'musts_title')}</Txt>
      {MUSTS.map((m) => (
        <View key={m} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.color.brand }} />
          <Txt variant="callout" style={{ flex: 1 }}>{collabSay(terms, m)}</Txt>
        </View>
      ))}
    </WhiteCard>
  );
}

export function LinkStep({ terms, step, busy, replace, onDone }: { terms: FirstCollabTerms; step: Step; busy: boolean; replace?: boolean; onDone?: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const paste = async () => {
    const text = await Clipboard.getStringAsync().catch(() => '');
    setError(null);
    if (text) setUrl(text.trim());
  };
  const send = async () => {
    if (!parseReelLink(url)) return setError('In Instagram, tap Share on your reel, then Copy link.');
    if (await step({ action: 'link', url, replace })) onDone?.();
  };
  return (
    <WhiteCard>
      <Txt variant="title3">{replace ? 'Send a different link' : collabSay(terms, 'link_title')}</Txt>
      <Field
        value={url}
        onChangeText={(v) => { setUrl(v); setError(null); }}
        placeholder="instagram.com/reel/…"
        accessibilityLabel="Link to your reel"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        error={error}
      />
      {url ? <Button variant="brand" label="Send my reel" loading={busy} onPress={() => void send()} /> : <Button variant="brand" label="Paste link" onPress={() => void paste()} />}
    </WhiteCard>
  );
}

export function ViewsStep({ c, terms, step, busy, refresh }: { c: FirstCollab; terms: FirstCollabTerms; step: Step; busy: string | null; refresh: () => void }) {
  const t = useTheme();
  const [image, setImage] = useState<PickedImage | null>(null);
  const [count, setCount] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relink, setRelink] = useState(false);
  const daysLeft = Math.max(0, Math.ceil((Date.parse(c.count_until ?? '') - Date.now()) / 86_400_000)) || 0;
  const bad = c.reel_checks?.some((k) => k.ok === false);

  const pick = async () => {
    setError(null);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    const a = res.canceled ? null : res.assets[0];
    if (a) setImage({ uri: a.uri, fileName: a.fileName, mimeType: a.mimeType });
  };
  const send = async () => {
    const views = Number(count.replace(/\D/g, ''));
    if (!image) return setError('Add the screenshot first.');
    if (!count.trim()) return setError('Type the views it shows.');
    setSending(true);
    setError(null);
    try {
      const { url } = await uploadImage(image, 'stage');
      if (await step({ action: 'views', url, views })) { setImage(null); setCount(''); }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The picture did not upload. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={{ gap: t.spacing.lg }}>
      <WhiteCard>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <Txt variant="display">{c.views.toLocaleString('en-IN')}</Txt>
          <Txt variant="callout" tone="muted">of {c.goal_views.toLocaleString('en-IN')} views</Txt>
        </View>
        <ProgressBar progress={c.views / c.goal_views} style={{ height: 8, borderRadius: 4 }} />
        <Txt variant="footnote" tone="muted">
          {daysLeft > 0 ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left to count` : 'The counting days are over. Send your final number.'}
        </Txt>
      </WhiteCard>

      {c.proof_status === 'pending' ? (
        <WhiteCard>
          <Txt variant="title3">{collabSay(terms, 'checking_title', c)}</Txt>
          <Txt variant="body" tone="soft">You sent {(c.proof_views ?? 0).toLocaleString('en-IN')} views. {collabSay(terms, 'checking_body', c)}</Txt>
        </WhiteCard>
      ) : (
        <WhiteCard>
          <Txt variant="title3">{collabSay(terms, 'views_title', c)}</Txt>
          {c.proof_status === 'rejected' ? <Txt variant="callout" tone="danger">{c.proof_note || 'We could not read the last screenshot.'}</Txt> : null}
          <Txt variant="footnote" tone="muted">{collabSay(terms, 'views_body', c)}</Txt>
          {image ? <Image source={{ uri: image.uri }} contentFit="contain" accessibilityLabel="Your screenshot" style={{ height: 180, borderRadius: 16, backgroundColor: t.color.surfaceMuted }} /> : null}
          <Button variant="secondary" size="md" label={image ? 'Choose another' : 'Add screenshot'} onPress={() => void pick()} />
          {image ? <Field label="Views it shows" value={count} onChangeText={setCount} keyboardType="number-pad" placeholder="4200" /> : null}
          {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
          {image ? <Button variant="brand" label="Send my views" loading={sending} onPress={() => void send()} /> : null}
        </WhiteCard>
      )}

      <WhiteCard>
        <Txt variant="title3">Your reel</Txt>
        {c.reel_checks ? <ReelChecks checks={c.reel_checks} /> : (
          <>
            <Txt variant="footnote" tone="muted">We are reading it now. It takes about a minute.</Txt>
            <Button variant="secondary" size="md" label="See if it is ready" onPress={refresh} />
          </>
        )}
        {bad ? <Button variant="brand" size="md" label="I fixed it, check again" loading={busy === 'check'} onPress={() => void step({ action: 'check' })} /> : null}
        {c.reel_url ? <Button variant="secondary" size="md" label="Open my reel" onPress={() => void Linking.openURL(c.reel_url!).catch(() => {})} /> : null}
        {relink ? null : <Button variant="ghost" size="md" label="Send a different link" onPress={() => setRelink(true)} />}
      </WhiteCard>
      {relink ? <LinkStep terms={terms} step={step} busy={busy === 'link'} replace onDone={() => setRelink(false)} /> : null}
    </View>
  );
}
