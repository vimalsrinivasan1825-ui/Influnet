"use client";

/** Extra links for a creator's public page. Saved with the rest of the form. */
import { Plus, X } from "lucide-react";
import { MAX_PROFILE_LINKS, MAX_PROFILE_LINK_TITLE, profileLinkProblem, type ProfileLink } from "@influnet/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ProfileLinksEditor({ links, onChange }: { links: ProfileLink[]; onChange: (links: ProfileLink[]) => void }) {
  const set = (i: number, part: Partial<ProfileLink>) => onChange(links.map((l, n) => (n === i ? { ...l, ...part } : l)));
  return (
    <div className="flex flex-col gap-3">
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
            {problem && <p role="alert" className="mt-1 text-xs font-semibold text-danger">{problem}</p>}
          </div>
        );
      })}
      {links.length < MAX_PROFILE_LINKS && (
        <Button type="button" variant="surface" size="sm" className="self-start" onClick={() => onChange([...links, { title: "", url: "" }])}><Plus /> Add a link</Button>
      )}
    </div>
  );
}
