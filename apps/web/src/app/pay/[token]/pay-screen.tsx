import { ProPayCard } from '@/components/pay/pro-pay-card';
import { PublicCardPage } from '@/components/public-card-page';

export function PayScreen({ payPath }: { payPath: string }) {
  return (
    <PublicCardPage>
      <h1 className="sr-only">Pay for Influnet Pro</h1>
      <ProPayCard payPath={payPath} />
    </PublicCardPage>
  );
}
