'use client';

/** Opened by the app in the phone's browser: one press, one pin, and back to the app. */
import { useState } from 'react';
import Image from 'next/image';
import { Check, Loader2, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function PinScreen({ token }: { token: string }) {
  const [state, setState] = useState<'ask' | 'busy' | 'done'>('ask');
  const [problem, setProblem] = useState<string | null>(null);

  async function share() {
    setState('busy');
    setProblem(null);
    const at = navigator.geolocation
      ? await new Promise<GeolocationPosition | GeolocationPositionError>((done) => navigator.geolocation.getCurrentPosition(done, done, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }))
      : null;
    if (!at || !('coords' in at)) {
      setState('ask');
      return setProblem(at?.code === 1 ? 'The location is not allowed for this browser. Allow it and press again, or close this page and paste a maps link in the app.' : 'We could not find where you are. Turn on location on your phone and press again.');
    }
    const res = await fetch(`/api/business-check/pin/${encodeURIComponent(token)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ latitude: at.coords.latitude, longitude: at.coords.longitude, accuracy: at.coords.accuracy }),
    }).catch(() => null);
    if (res?.ok) return setState('done');
    setState('ask');
    setProblem(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not save it. Check your internet and press again.');
  }

  const done = state === 'done';
  return (
    <main className="theme-brand flex min-h-dvh flex-col bg-surface-card px-6 pb-8 pt-6 text-content">
      <Image src="/influet_logo.png" alt="Influnet" width={32} height={32} className="size-8 object-contain" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-4 text-center" aria-live="polite">
        <span className={`grid size-20 place-items-center rounded-full ${done ? 'bg-ok-soft text-ok' : 'bg-brand-soft text-brand-strong'}`}>{done ? <Check className="size-9" strokeWidth={3} /> : <MapPin className="size-9" />}</span>
        <h1 className="text-balance text-2xl font-extrabold">{done ? 'Location saved' : 'Are you at your office or shop now?'}</h1>
        <p className="text-content-soft">{done ? 'Close this page to go back to the app.' : 'Press the button and allow your location. We save one pin, once. We never follow you.'}</p>
        {problem && <p role="alert" className="text-sm font-semibold text-danger">{problem}</p>}
      </div>
      {!done && (
        <Button variant="brand" size="xl" disabled={state === 'busy'} onClick={() => void share()} className="mx-auto h-14 w-full max-w-sm rounded-full text-base">
          {state === 'busy' ? <Loader2 className="animate-spin" /> : <MapPin />} Share this location
        </Button>
      )}
    </main>
  );
}
