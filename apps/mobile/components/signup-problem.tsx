/**
 * What went wrong in signup, and what to do next.
 *
 * It sits just above the wizard's button. It used to be one red line inside the
 * scrolling form, under the title: on the last step, scrolled down to "Create
 * account", nobody ever saw it, and the button just looked broken.
 */
import { Pressable, View } from 'react-native';
import { CircleAlert, X } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { Txt } from '@/components/ui';

interface Advice {
  title: string;
  /** What the person can try. Left out when the message already says it. */
  help?: string;
  signIn?: boolean;
}

function adviceFor(message: string, creating: boolean): Advice {
  if (/already (exists|registered)/i.test(message)) {
    return { title: 'You already have an account', signIn: true };
  }
  if (/confirm your address/i.test(message)) return { title: 'Check your email', signIn: true };
  if (/finish this step/i.test(message)) return { title: 'One thing is missing' };
  if (!creating) return { title: 'Something went wrong', help: 'Please try again.' };
  return {
    title: 'Your account was not created yet',
    help: 'Tap Create account again. If it still fails, close the app fully, open it again and retry. Signed up before? Sign in instead.',
    signIn: true,
  };
}

export function SignupProblem({
  message,
  creating,
  onSignIn,
  onClose,
}: {
  message: string;
  /** On the last step, where the button creates the account. */
  creating: boolean;
  onSignIn?: () => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const advice = adviceFor(message, creating);
  // A failing server can hand back "{}" or a developer's sentence. Say it plainly.
  const shown = /^\s*[{[]|invalid registration payload/i.test(message) ? 'Our server could not finish this.' : message;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 16, backgroundColor: t.color.dangerSoft }}
    >
      <CircleAlert size={20} color={t.color.danger} />
      <View style={{ flex: 1, gap: 4 }}>
        <Txt style={{ fontSize: 14.5, lineHeight: 20, fontWeight: '700', color: t.color.content }}>{advice.title}</Txt>
        <Txt style={{ fontSize: 13.5, lineHeight: 19, color: t.color.danger, fontWeight: '500' }}>{shown}</Txt>
        {advice.help ? <Txt style={{ fontSize: 13, lineHeight: 18.5, color: t.color.content }}>{advice.help}</Txt> : null}
        {advice.signIn && onSignIn ? (
          <Pressable onPress={onSignIn} accessibilityRole="button" hitSlop={10} style={{ alignSelf: 'flex-start', paddingTop: 4 }}>
            <Txt style={{ fontSize: 14, fontWeight: '700', color: t.color.brand }}>Sign in →</Txt>
          </Pressable>
        ) : null}
      </View>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
        <X size={18} color={t.color.content} />
      </Pressable>
    </View>
  );
}
