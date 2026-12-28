/** Every request is part of the one support chat now; old links still land there. */
import { Redirect } from 'expo-router';

export default function SupportThreadRedirect() {
  return <Redirect href="/support" />;
}
