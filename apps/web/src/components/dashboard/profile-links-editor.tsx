"use client";

/** Extra links for a creator's public page. Saved with the rest of the form. */
import { useState } from "react";
import { ImagePlus, Plus, X } from "lucide-react";
import { MAX_PROFILE_LINKS, MAX_PROFILE_LINK_DESCRIPTION, MAX_PROFILE_LINK_TITLE, profileLinkProblem, type ProfileLink } from "@influnet/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadToCloudinary } from "@/lib/storage/upload-client";

export function ProfileLinksEditor({ links, onChange }: { links: ProfileLink[]; onChange: (links: ProfileLink[]) => void }) {
  const set = (i: number, part: Partial<ProfileLink>) => onChange(links.map((l, n) => (n === i ? { ...l, ...part } : l)));
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const upload = async (i: number, file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setFailed(null);
    try {
      const { url } = await uploadToCloudinary(file, "profile");
      set(i, { image: url });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "Could not upload it. Please try again.");
    }
    setUploading(false);
  };

  return (
    // Everything is held while a picture uploads, so its answer lands on the list it started from.
    <fieldset disabled={uploading} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
      {links.map((link, i) => {
        // Nothing is wrong yet with a link still being typed.
        const problem = link.title && link.url ? profileLinkProblem(link) : null;
        return (
          <div key={i}>
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <Input aria-label={`Link ${i + 1} name`} value={link.title} maxLength={MAX_PROFILE_LINK_TITLE} onChange={(e) => set(i, { title: e.target.value })} placeholder="My shop" className="sm:w-56" />
              <Input aria-label={`Link ${i + 1} address`} value={link.url} inputMode="url" onChange={(e) => set(i, { url: e.target.value })} placeholder="https://myshop.in" className="min-w-0 flex-1" />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove link ${i + 1}`} onClick={() => onChange(links.filter((_, n) => n !== i))}><X /></Button>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <label className="relative flex size-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-surface-muted text-content-muted focus-within:ring-2 focus-within:ring-[var(--brand-ring)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {link.image ? <img src={link.image} alt="" className="size-full object-cover" /> : <ImagePlus className="size-4" aria-hidden />}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Link ${i + 1} picture`} onChange={(e) => { void upload(i, e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <Input aria-label={`Link ${i + 1} description`} value={link.description ?? ""} maxLength={MAX_PROFILE_LINK_DESCRIPTION} onChange={(e) => set(i, { description: e.target.value })} placeholder="Description (optional)" className="min-w-0 flex-1" />
              {link.image && <Button type="button" variant="ghost" size="sm" onClick={() => set(i, { image: undefined })}>Remove picture</Button>}
            </div>
            {problem && <p role="alert" className="mt-1 text-xs font-semibold text-danger">{problem}</p>}
          </div>
        );
      })}
      {uploading && <p role="status" className="text-xs text-content-muted">Uploading the picture</p>}
      {failed && <p role="alert" className="text-xs font-semibold text-danger">{failed}</p>}
      {links.length < MAX_PROFILE_LINKS && (
        <Button type="button" variant="surface" size="sm" className="self-start" onClick={() => onChange([...links, { title: "", url: "" }])}><Plus /> Add a link</Button>
      )}
    </fieldset>
  );
}
