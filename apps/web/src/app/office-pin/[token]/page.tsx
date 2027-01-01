import type { Metadata } from 'next';
import { PinScreen } from './pin-screen';

// The address is the key that saves the pin: keep it out of search and referrers.
export const metadata: Metadata = {
  title: 'Share your office location',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function OfficePinPage({ params }: { params: Promise<{ token: string }> }) {
  return <PinScreen token={(await params).token} />;
}
