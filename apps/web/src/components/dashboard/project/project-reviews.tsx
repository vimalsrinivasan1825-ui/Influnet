'use client';

/** Ratings on a finished project: one from each side, and it cannot be edited. */
import { useCallback, useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/input';
import { FieldLabel, WideButton } from './project-job';

interface Review { id: string; rating: number; comment: string | null; from_user?: { id: string; name: string | null } | null }
const PARTS = [['quality_score', 'Quality of work'], ['communication_score', 'Communication'], ['timeliness_score', 'On time'], ['professionalism_score', 'Professionalism']] as const;

function Stars({ value, label, onChange, big }: { value: number; label: string; onChange?: (n: number) => void; big?: boolean }) {
  const star = (n: number) => <Star className={cn(big ? 'size-8' : 'size-5', n <= value ? 'fill-[#f5a524] text-[#f5a524]' : 'text-content-muted')} />;
  if (!onChange) return <span role="img" aria-label={`${value} out of 5`} className="flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <span key={n}>{star(n)}</span>)}</span>;
  return (
    <span role="radiogroup" aria-label={label} className="flex">
      {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`${n} star${n === 1 ? '' : 's'}`} onClick={() => onChange(n)} className="p-1.5">{star(n)}</button>)}
    </span>
  );
}

export function ProjectReviews({ projectId, me, partner }: { projectId: string; me: string | null; partner: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [rating, setRating] = useState(5);
  const [parts, setParts] = useState<Record<string, number>>({ quality_score: 5, communication_score: 5, timeliness_score: 5, professionalism_score: 5 });
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{ reviews: Review[] }>(`/api/projects/${projectId}/reviews`);
    if (res.ok && res.data) setReviews(res.data.reviews ?? []);
  }, [projectId]);
   
  useEffect(() => { void load(); }, [load]);

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await apiFetch(`/api/projects/${projectId}/reviews`, { method: 'POST', body: JSON.stringify({ rating, comment: comment.trim(), ...parts }) });
    setBusy(false);
    if (!res.ok) return setError(res.error || 'Could not save your rating.');
    void load();
  }

  if (!reviews) return null;
  const rated = reviews.some((r) => r.from_user?.id === me);
  return (
    <section id="rate" className="flex scroll-mt-24 flex-col gap-4 rounded-[28px] border border-hairline bg-surface-card p-6">
      {!rated && (
        <>
          <div>
            <h2 className="text-xl font-extrabold">Rate {partner}</h2>
            <p className="text-sm text-content-muted">It shows on their public profile. You cannot edit it afterwards.</p>
          </div>
          <Stars big value={rating} label="Overall" onChange={setRating} />
          {PARTS.map(([key, label]) => (
            <div key={key} className="flex flex-wrap items-center justify-between gap-x-3"><span className="text-base">{label}</span><Stars value={parts[key]} label={label} onChange={(n) => setParts((p) => ({ ...p, [key]: n }))} /></div>
          ))}
          <FieldLabel label="Comment (optional)"><Textarea rows={3} maxLength={400} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="How was working together?" className="text-base" /></FieldLabel>
          {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
          <WideButton variant="brand" busy={busy} onClick={submit}>Send rating</WideButton>
        </>
      )}
      {reviews.map((r) => (
        <div key={r.id} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3"><span className="font-bold">{r.from_user?.id === me ? 'Your rating' : r.from_user?.name || partner}</span><Stars value={r.rating} label="Rating" /></div>
          {r.comment && <p className="whitespace-pre-wrap text-content-soft">{r.comment}</p>}
        </div>
      ))}
    </section>
  );
}
