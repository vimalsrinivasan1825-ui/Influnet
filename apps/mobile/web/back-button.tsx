import { Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { palette } from '@influnet/tokens';

/** The phone's own back arrow, for screens that use the plain bar. */
export function BackButton() {
  const router = useRouter();
  return (
    <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back" style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
      <ChevronLeft size={26} color={palette.content} />
    </Pressable>
  );
}
