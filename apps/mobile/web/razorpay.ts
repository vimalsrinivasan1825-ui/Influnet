/** Razorpay's own payment window, over the page. Nothing here settles a payment: the server asks Razorpay. */
declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Razorpay?: any;
  }
}

function loadScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

export type CheckoutResult = { status: 'paid' } | { status: 'closed' } | { status: 'failed'; message: string };

export async function openRazorpay(options: Record<string, unknown>): Promise<CheckoutResult> {
  if (!(await loadScript()) || !window.Razorpay) {
    return { status: 'failed', message: 'Could not load the secure checkout. Check your connection and try again.' };
  }
  return new Promise((resolve) => {
    // Razorpay keeps its window open after a failed try, so the person can try
    // another way to pay. The reason only matters if they then close it.
    let problem: string | null = null;
    const rzp = new window.Razorpay({
      ...options,
      handler: () => resolve({ status: 'paid' }),
      modal: { ondismiss: () => resolve(problem ? { status: 'failed', message: problem } : { status: 'closed' }) },
    });
    rzp.on('payment.failed', (r: { error?: { description?: string } }) => {
      problem = r?.error?.description || 'The payment did not go through. Please try again.';
    });
    rzp.open();
  });
}
