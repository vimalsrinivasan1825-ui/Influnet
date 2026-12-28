import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isPayToken, payPath } from '@/lib/payments/pro-payment';
import { PayScreen } from './pay-screen';

// The address is the key to this payment: keep it out of search and referrers.
export const metadata: Metadata = {
  title: 'Pay for Influnet Pro',
  description: 'Pay by UPI or bank transfer and send your receipt.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
  openGraph: { title: 'Pay for Influnet Pro', description: 'Pay by UPI or bank transfer and send your receipt.' },
};

export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isPayToken(token)) notFound();
  return <PayScreen payPath={payPath(token)} />;
}
