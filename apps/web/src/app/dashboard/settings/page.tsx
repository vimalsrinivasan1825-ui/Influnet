"use client";
import { toast } from "sonner";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ExternalLink, Loader2, Plus, Save, Store, X } from "lucide-react";
import { sanitizePhoneInput, WORK_CATEGORIES } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Button, ButtonLink } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";
import { MAX_PROFILE_LINKS, profileLinkProblem, type ProfileLink } from "@influnet/core";
import { ProfileLinksEditor } from "@/components/dashboard/profile-links-editor";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/ui/page-header";
import { uploadToCloudinary } from "@/lib/storage/upload-client";
import { VerificationPanel } from "@/components/dashboard/verification-panel";
import { BusinessEmailPanel } from "@/components/dashboard/business-email-panel";
import { NotificationPreferences } from "@/components/dashboard/notification-preferences";
import { BlockedAccountsPanel } from "@/components/dashboard/blocked-accounts-panel";
import { DevicesPanel } from "@/components/dashboard/devices-panel";
import { SocialAccountsPanel } from "@/components/dashboard/social-accounts-panel";
import { EmailPreferencesPanel } from "@/components/dashboard/email-preferences-panel";
import { GuideReplayControl } from "@/components/guides/guide-replay-control";
import { PortfolioEditor } from "@/components/dashboard/portfolio-editor";
import { PublicEmailEditor } from "@/components/dashboard/public-email-editor";
import { ProfileVisibilityEditor } from "@/components/dashboard/profile-visibility-editor";
import { publicProfileUrl, publicProfileUrlDisplay } from "@/lib/site";

type Slice = { label: string; pct: number };
type SliceRow = { label: string; pct: string };

interface AudienceDemographics {
  locations?: Slice[];
  age?: Slice[];
  gender?: Slice[];
}

interface Profile {
  role?: string;
  email?: string;
  name?: string;
  username?: string;
  phone?: string;
  location?: string;
  company_name?: string;
  industry?: string;
  bio?: string;
  headline?: string;
  instagram_handle?: string;
  facebook_handle?: string;
  linkedin_handle?: string;
  youtube_handle?: string;
  pricing_min?: number | null;
  price_negotiable?: boolean | null;
  profile_links?: ProfileLink[];
  past_collaborations?: unknown[] | null;
  work_categories?: string[] | null;
  audience_demographics?: AudienceDemographics | null;
  // Undefined = migration 088 not applied; {} = applied with everything on.
  profile_section_visibility?: Record<string, boolean> | null;
  public_email?: string | null;
  avatar_url?: string;
  logo_url?: string;
  cover_image_url?: string;
}

// Stored slices may arrive as {label,pct} objects; map to editable string rows.
function toRows(slices: unknown): SliceRow[] {
  if (!Array.isArray(slices)) return [];
  return slices
    .map((s): SliceRow => ({
      label: String((s as any)?.label ?? ""),
      pct: (s as any)?.pct != null ? String((s as any).pct) : "",
    }))
    .filter((r) => r.label);
}

// Editable rows → clean {label,pct} slices (drop blanks / non-numeric).
function fromRows(rows: SliceRow[]): Slice[] {
  return rows
    .map((r) => ({ label: r.label.trim(), pct: Number(r.pct) }))
    .filter((s) => s.label && Number.isFinite(s.pct))
    .map((s) => ({ label: s.label, pct: Math.max(0, Math.min(100, Math.round(s.pct))) }));
}

// past_collaborations may be strings or {brand|name} objects → display names.
function collabNames(raw: unknown[] | null | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c: any) => (typeof c === "string" ? c : c?.brand ?? c?.name ?? ""))
    .map((s: string) => s.trim())
    .filter(Boolean);
}

function SliceEditor({
  label,
  hint,
  placeholder,
  rows,
  onChange,
}: {
  label: string;
  hint?: string;
  placeholder: string;
  rows: SliceRow[];
  onChange: (rows: SliceRow[]) => void;
}) {
  const set = (i: number, patch: Partial<SliceRow>) =>
    onChange(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex flex-col gap-2">
        {rows.map((row, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              value={row.label}
              onChange={(e) => set(i, { label: e.target.value })}
              placeholder={placeholder}
              className="flex-1"
            />
            <Input
              value={row.pct}
              onChange={(e) => set(i, { pct: e.target.value.replace(/[^0-9]/g, "").slice(0, 3) })}
              placeholder="%"
              className="w-20"
            />
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, idx) => idx !== i))}
              aria-label="Remove"
              className="p-2 text-content-muted hover:text-danger"
              title="Remove"
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {rows.length < 12 && (
          <button
            type="button"
            onClick={() => onChange([...rows, { label: "", pct: "" }])}
            className="flex items-center gap-1 self-start text-sm font-semibold text-brand hover:text-brand-strong"
          >
            <Plus size={14} /> Add row
          </button>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-content-muted">{hint}</p>}
    </div>
  );
}

function ImageUploadField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  
  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const { url } = await uploadToCloudinary(file, 'profile');
      onChange(url);
    } catch (err: any) {
      toast.error(err.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-4">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={label} className="size-16 rounded-xl object-cover border border-hairline shadow-sm bg-surface-muted" />
        ) : (
          <div className="size-16 rounded-xl bg-surface-muted border border-hairline flex items-center justify-center text-content-muted shadow-sm">
            <Plus size={24} />
          </div>
        )}
        <div>
          <label className="relative cursor-pointer rounded-lg bg-surface px-3 py-1.5 text-sm font-semibold text-content border border-hairline hover:bg-surface-muted transition-colors">
            {busy ? <Loader2 size={16} className="animate-spin inline mr-2" /> : null}
            {busy ? 'Uploading...' : 'Change image'}
            <input type="file" className="hidden" accept="image/*" onChange={handleUpload} disabled={busy} />
          </label>
        </div>
      </div>
    </Field>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label>{label}</Label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-content-muted">{hint}</p>}
    </div>
  );
}

export default function SettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [verifyTick, setVerifyTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [nudgesOptOut, setNudgesOptOut] = useState(false);
  const [bio, setBio] = useState("");
  const [headline, setHeadline] = useState("");
  const [instagram, setInstagram] = useState("");
  const [facebook, setFacebook] = useState("");
  const [linkedin, setLinkedin] = useState("");
  
  const [avatarUrl, setAvatarUrl] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");

  // Media-kit fields (influencer)
  const [pricingMin, setPricingMin] = useState("");
  const [negotiable, setNegotiable] = useState<boolean | null>(null);
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [pastCollabs, setPastCollabs] = useState("");
  const [workCategories, setWorkCategories] = useState<string[]>([]);
  const [creatingSince, setCreatingSince] = useState<string>("");
  const [gstNumber, setGstNumber] = useState<string>("");
  const [locations, setLocations] = useState<SliceRow[]>([]);
  const [ages, setAges] = useState<SliceRow[]>([]);
  const [genders, setGenders] = useState<SliceRow[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ profile: Profile }>("/api/profile");
        if (!res.ok || !res.data) throw new Error(res.error || "Failed to load profile");
        const p = res.data.profile;
        setProfile(p);
        setName(p.name || "");
        setPhone(p.phone || "");
        setLocation(p.location || "");
        setAvatarUrl((p.role === "business_owner" ? p.logo_url : p.avatar_url) || "");
        setCoverImageUrl(p.cover_image_url || "");
        setCompanyName(p.company_name || "");
        setIndustry(p.industry || "");
        setContactName((p as any).contact_name || "");
        setContactPhone((p as any).contact_phone || "");
        setContactEmail((p as any).contact_email || "");
        setNudgesOptOut(Boolean((p as any).nudges_opt_out));
        setBio(p.bio || "");
        setUsername(p.username || "");
        setHeadline(p.headline || "");
        setInstagram(p.instagram_handle || "");
        setFacebook(p.facebook_handle || "");
        setLinkedin(p.linkedin_handle || "");
        setPricingMin(p.pricing_min != null ? String(p.pricing_min) : "");
        setNegotiable(p.price_negotiable ?? null);
        setLinks(p.profile_links ?? []);
        setPastCollabs(collabNames(p.past_collaborations).join("\n"));
        setWorkCategories(Array.isArray(p.work_categories) ? p.work_categories : []);
        if ((p as any).creating_since) setCreatingSince(String((p as any).creating_since));
        if ((p as any).gst_number) setGstNumber(String((p as any).gst_number));
        const ad = (p.audience_demographics || {}) as AudienceDemographics;
        setLocations(toRows(ad.locations));
        setAges(toRows(ad.age));
        setGenders(toRows(ad.gender));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load profile");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async () => {
    // A row left empty is not a link.
    const filledLinks = links.filter((l) => l.title.trim() || l.url.trim());
    const linkProblem = filledLinks.map(profileLinkProblem).find(Boolean);
    if (linkProblem) {
      toast.error(`Your links: ${linkProblem}`);
      return;
    }
    setSaving(true);
    setSuccess("");
    setError("");
    try {
      const payload: Record<string, unknown> = { name, phone, location, nudges_opt_out: nudgesOptOut };
      if (profile?.role === "business_owner") {
        payload.company_name = companyName;
        payload.industry = industry;
        payload.contact_name = contactName;
        payload.contact_phone = contactPhone;
        payload.contact_email = contactEmail;
        payload.instagram_handle = instagram.trim();
        payload.facebook_handle = facebook.trim();
        payload.linkedin_handle = linkedin.trim();
        if (avatarUrl) payload.logo_url = avatarUrl;
        if (coverImageUrl) payload.cover_image_url = coverImageUrl;
        if (username) payload.username = username;
      } else if (profile?.role === "influencer") {
        payload.bio = bio;
        payload.headline = headline;
        if (avatarUrl) payload.avatar_url = avatarUrl;
        if (coverImageUrl) payload.cover_image_url = coverImageUrl;
        if (username) payload.username = username;
        // Media-kit fields. Only send pricing when it parses to a number so we
        // don't wipe a saved value with an empty string.
        const pmin = Number(pricingMin);
        if (pricingMin.trim() && Number.isFinite(pmin)) payload.pricing_min = pmin;
        if (negotiable !== null) payload.price_negotiable = negotiable;
        payload.profile_links = filledLinks;
        if (creatingSince.trim()) {
          const yr = Number(creatingSince);
          if (Number.isInteger(yr) && yr >= 1990 && yr <= new Date().getFullYear()) {
            payload.creating_since = yr;
          }
        }
        // Optional — most creators are not GST-registered, and the server
        // validates the format when one is provided (see GstNumberSchema).
        payload.gst_number = gstNumber.trim().toUpperCase();
        payload.work_categories = workCategories;
        payload.past_collaborations = pastCollabs
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 24);
        payload.audience_demographics = {
          locations: fromRows(locations),
          age: fromRows(ages),
          gender: fromRows(genders),
        };
      }

      const res = await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(res.error || "Failed to save");

      const stored = localStorage.getItem("influnet_user");
      if (stored) {
        const user = JSON.parse(stored);
        user.name = name;
        localStorage.setItem("influnet_user", JSON.stringify(user));
      }

      setSuccess("Profile updated.");
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm("Are you sure you want to completely delete your account? This will instantly wipe all your data from the database and cannot be undone.")) {
      return;
    }
    setDeleting(true);
    setError("");
    try {
      const res = await apiFetch("/api/profile", {
        method: "DELETE",
        // The reason is the only thing kept afterwards, and it is stored without
        // a name, email or phone attached (migration 153).
        body: JSON.stringify(deleteReason ? { reason_code: deleteReason } : {}),
      });
      if (!res.ok) throw new Error(res.error || "Failed to delete account");
      
      localStorage.removeItem("influnet_user");
      window.location.href = "/login";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete account");
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-5 p-4 sm:p-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const isBusiness = profile?.role === "business_owner";
  const isInfluencer = profile?.role === "influencer";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 p-4 sm:p-6">
      <PageHeader
        title="Account settings"
        subtitle="Manage your profile and public presence."
      />

      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-ok/20 bg-ok-soft px-4 py-3 text-sm font-semibold text-ok">
          <Check className="size-4" /> {success}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
          <AlertTriangle className="size-4" /> {error}
        </div>
      )}

      {(isBusiness || isInfluencer) && (
        <VerificationPanel
          key={verifyTick}
          bioLink={isInfluencer && profile?.username ? publicProfileUrl(profile.username) : undefined}
        />
      )}

      {isBusiness && (
        <ButtonLink href="/dashboard/business-check" variant="surface" size="xl" className="self-start"><Store /> Verify your business</ButtonLink>
      )}

      {isBusiness && <BusinessEmailPanel onVerified={() => setVerifyTick((t) => t + 1)} />}

      {isInfluencer && <SocialAccountsPanel onVerified={() => setVerifyTick((t) => t + 1)} />}

      <SectionCard title="Profile information">
        <div className="flex flex-col gap-4">
          <ImageUploadField label="Profile picture" hint="Used as your avatar on Influnet." value={avatarUrl} onChange={setAvatarUrl} />
          <ImageUploadField label="Public profile image" hint="Cover image shown on your public page or media kit." value={coverImageUrl} onChange={setCoverImageUrl} />
          <Field label="Full name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          </Field>
          <Field label="Email" hint="Email can't be changed.">
            <Input value={profile?.email || ""} disabled />
          </Field>
          <Field label="Phone">
            {/* Same keystroke filter as signup's phone field — this one had
                none at all, so it took letters and any length. The real gate
                is server-side (ProfileUpdateSchema's PhoneSchema), this just
                stops someone finding out at submit time. maxLength stays
                generous (raw keystrokes, before sanitizing) and the real 20
                cap is applied AFTER stripping non-phone characters — a native
                maxLength of 20 truncates before the filter runs, which cuts a
                pasted "digits + letters" string down to mostly letters. See
                the identical fix and comment in phone-otp-field.tsx. */}
            <Input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(sanitizePhoneInput(e.target.value).slice(0, 20))}
              placeholder="+91 98765 43210"
              maxLength={64}
            />
          </Field>
          <Field label="Location">
            <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City, Country" />
          </Field>
        </div>
      </SectionCard>

      {isBusiness && (
        <SectionCard
          title="Business details"
          action={
            profile?.username ? (
              <Link
                href={`/b/${profile.username}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-strong"
              >
                Public profile <ExternalLink className="size-3.5" />
              </Link>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Platform username" hint={`Public URL: ${publicProfileUrlDisplay(username || "yourusername")}`}>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
                placeholder="yourusername"
              />
            </Field>
            <Field label="Company name">
              <Input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Your company" />
            </Field>
            <Field label="Industry">
              <Input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. Fashion, Tech, Food" />
            </Field>
            <Field label="Instagram">
              <Input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@yourbrand" />
            </Field>
            <Field label="Facebook">
              <Input value={facebook} onChange={(e) => setFacebook(e.target.value)} placeholder="Page name or link" />
            </Field>
            <Field label="LinkedIn">
              <Input value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="Company page name or link" />
            </Field>
          </div>

          <div className="mt-5 border-t border-hairline pt-5">
            <p className="text-sm font-bold text-content">Contact details</p>
            <p className="mb-3 text-xs text-content-muted">
              Shown to a creator only after they choose to reveal it (or on Pro). Never on your public profile.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact person">
                <Input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Who creators should reach" />
              </Field>
              <Field label="Phone">
                <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="+91…" />
              </Field>
              <Field label="Email">
                <Input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="you@company.com" />
              </Field>
            </div>
          </div>
        </SectionCard>
      )}

      {isInfluencer && (
        <SectionCard
          title="Creator profile"
          action={
            profile?.username ? (
              <Link
                href={`/${profile.username}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-strong"
              >
                Public profile <ExternalLink className="size-3.5" />
              </Link>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Platform username" hint={`Public URL: ${publicProfileUrlDisplay(username || "yourusername")}`}>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
                placeholder="yourusername"
              />
            </Field>
            <Field label="Headline">
              <Input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="e.g. Fitness creator · 50K followers" />
            </Field>
            <Field label="Bio">
              <Textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Tell brands about yourself…" rows={3} />
            </Field>
            <Field label="Creating since" hint="The year you started creating content. Shown on your public profile.">
              <Input
                type="number"
                value={creatingSince}
                onChange={(e) => setCreatingSince(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                placeholder="e.g. 2020"
                min="1990"
                max={new Date().getFullYear()}
              />
            </Field>
            <Field label="GST number (optional)" hint="Only if you're GST-registered. Needed to issue a tax invoice instead of a bill of supply.">
              <Input
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase().slice(0, 15))}
                placeholder="e.g. 22AAAAA0000A1Z5"
              />
            </Field>
          </div>
        </SectionCard>
      )}

      {/* Above the media-kit fields: this is what the public profile now leads
          with, so it should be what a creator meets first here too. */}
      {isInfluencer && (
        <ProfileVisibilityEditor initial={profile?.profile_section_visibility ?? undefined} />
      )}
      {isInfluencer && profile && profile.public_email !== undefined && (
        <PublicEmailEditor initial={profile.public_email} bio={profile.bio} loginEmail={profile.email} />
      )}
      {isInfluencer && (
        <SectionCard title="Your links">
          <p className="-mt-1 mb-4 text-sm text-content-muted">
            Up to {MAX_PROFILE_LINKS} links on your public page: your shop, blog, podcast or course. Saved with the rest of this page.
          </p>
          <ProfileLinksEditor links={links} onChange={setLinks} />
        </SectionCard>
      )}
      {isInfluencer && <PortfolioEditor />}

      {isInfluencer && (
        <SectionCard title="Media kit details">
          <div className="flex flex-col gap-5">
            <p className="-mt-1 text-sm text-content-muted">
              Powers your brand-facing media kit. Each section stays hidden until you fill it in.
            </p>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Starting price (₹)" hint="The least you charge for one collaboration.">
                <Input
                  value={pricingMin}
                  onChange={(e) => setPricingMin(e.target.value.replace(/[^0-9]/g, "").slice(0, 8))}
                  placeholder="5000"
                  inputMode="numeric"
                />
              </Field>
              <Field label="Open to negotiation?">
                <div className="flex gap-2">
                  {([[true, "Yes"], [false, "No, fixed price"]] as const).map(([value, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={negotiable === value}
                      onClick={() => setNegotiable(value)}
                      className={
                        "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors " +
                        (negotiable === value
                          ? "border-brand bg-brand-soft text-brand-strong"
                          : "border-hairline-strong bg-surface-card text-content-soft hover:bg-surface-muted")
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </Field>
            </div>

            <Field
              label="Areas of work"
              hint="Pick everything you take on, so brands and productions know where you fit."
            >
              <div className="flex flex-wrap gap-2">
                {WORK_CATEGORIES.map((c) => {
                  const on = workCategories.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setWorkCategories((prev) => (on ? prev.filter((x) => x !== c) : [...prev, c]))
                      }
                      className={
                        "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors " +
                        (on
                          ? "border-brand bg-brand-soft text-brand-strong"
                          : "border-hairline-strong bg-surface-card text-content-soft hover:bg-surface-muted")
                      }
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </Field>

            <Field
              label="Past collaborations"
              hint="One brand per line — a plain name wall on your media kit. For work you can actually show, add it under Selected work above instead."
            >
              <Textarea
                value={pastCollabs}
                onChange={(e) => setPastCollabs(e.target.value)}
                placeholder={"Mamaearth\nBoat\nUnacademy"}
                rows={3}
              />
            </Field>

            <SliceEditor
              label="Audience — top locations"
              placeholder="India"
              hint="Add your biggest audience locations and their share (%)."
              rows={locations}
              onChange={setLocations}
            />
            <SliceEditor
              label="Audience — age groups"
              placeholder="25-34"
              rows={ages}
              onChange={setAges}
            />
            <SliceEditor
              label="Audience — gender split"
              placeholder="Female"
              rows={genders}
              onChange={setGenders}
            />
          </div>
        </SectionCard>
      )}

      <SectionCard title="Notifications">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-content">Reminders when you&apos;re away</p>
            <p className="text-xs text-content-muted">
              Unread messages, projects waiting on you, and new campaigns since your
              last visit — in-app and on your phone. Never email.
            </p>
          </div>
          <Switch
            checked={!nudgesOptOut}
            onCheckedChange={(on) => setNudgesOptOut(!on)}
            label="Reminders when you're away"
          />
        </div>
      </SectionCard>

      <div className="flex justify-end">
        <Button variant="brand" size="xl" onClick={handleSave} disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="animate-spin" /> Saving…
            </>
          ) : (
            <>
              <Save /> Save changes
            </>
          )}
        </Button>
      </div>

      <div className="mt-8" id="devices">
        <DevicesPanel canUpgrade={isInfluencer} />
      </div>

      <div className="mt-8">
        <SectionCard eyebrow="Notifications" title="Email preferences">
          <EmailPreferencesPanel />
        </SectionCard>
      </div>

      <div className="mt-8">
        <SectionCard eyebrow="Help" title="Product guides">
          <GuideReplayControl />
        </SectionCard>
      </div>

      <div className="mt-8">
        <SectionCard eyebrow="Privacy" title="Blocked accounts" bodyClassName="p-0">
          <BlockedAccountsPanel />
        </SectionCard>
      </div>

      <div className="mt-8">
        <SectionCard eyebrow="Notifications" title="What we send you">
          <NotificationPreferences />
        </SectionCard>
      </div>

      <div className="mt-8">
        <SectionCard title="Danger zone">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-2">
              <div className="text-sm text-content-muted">
                Permanently delete your account and all associated data. This action cannot be undone.
                Active projects have to be completed or cancelled first.
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold uppercase tracking-[0.06em] text-content-muted">
                  Why are you leaving? (optional)
                </span>
                <select
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  className="h-9 w-full max-w-xs rounded-lg border border-hairline-strong bg-surface-card px-2 text-sm text-content-soft"
                >
                  <option value="">Prefer not to say</option>
                  <option value="not_useful">It wasn&apos;t useful for me</option>
                  <option value="privacy">Privacy concerns</option>
                  <option value="duplicate">I have another account</option>
                  <option value="found_alternative">I found another platform</option>
                  <option value="too_expensive">Too expensive</option>
                  <option value="bad_experience">I had a bad experience</option>
                  <option value="other">Something else</option>
                </select>
              </label>
            </div>
            <Button
              variant="outline"
              className="border-danger/30 text-danger hover:bg-danger-soft hover:text-danger-strong"
              onClick={handleDeleteAccount}
              disabled={deleting}
            >
              {deleting ? (
                <>
                  <Loader2 className="animate-spin mr-2 size-4" /> Deleting…
                </>
              ) : (
                "Delete account"
              )}
            </Button>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
