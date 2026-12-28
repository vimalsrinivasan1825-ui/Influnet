"use client";

/**
 * A login with no profile behind it. Asks only for what stopped the signup and
 * finishes with the answers kept on the login. The app has the same screen
 * (apps/mobile/components/finish-signup.tsx).
 */
import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PHONE_EXPIRED } from "@/lib/finish-signup";
import { useInstagramAvailability, useUsernameAvailability } from "@/lib/hooks/use-availability";
import { PhoneOtpField, usePhoneOtpEnabled } from "@/components/signup/phone-otp-field";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const SOCIAL_KEYS = ["instagramHandle", "youtubeHandle", "twitterHandle", "facebookHandle", "linkedinHandle", "tiktokHandle"];

export default function FinishSignupPage() {
  const router = useRouter();
  const phoneOtpEnabled = usePhoneOtpEnabled();
  const [answers, setAnswers] = useState<Record<string, unknown> | null>(null);
  const [phone, setPhone] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [instagram, setInstagram] = useState("");
  const [username, setUsername] = useState("");
  const [taken, setTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const sb = createClient();
      const { data } = await sb.auth.getSession();
      if (!data.session) return router.replace("/login");
      const { data: profile } = await sb.from("profiles").select("id").eq("id", data.session.user.id).maybeSingle();
      if (profile) return router.replace("/dashboard");
      const meta = data.session.user.user_metadata ?? {};
      setAnswers(meta);
      if (typeof meta.phone === "string") setPhone(meta.phone);
    })();
  }, [router]);

  const askInstagram =
    answers?.role === "influencer" && !SOCIAL_KEYS.some((k) => String(answers[k] ?? "").trim());
  const handle = instagram.trim().replace(/^@/, "");
  const instagramCheck = useInstagramAvailability(askInstagram ? instagram : "");
  const usernameCheck = useUsernameAvailability(taken ? username : "");
  const instagramBad = instagramCheck.status === "taken" || instagramCheck.status === "invalid";
  const ready =
    (!phoneOtpEnabled || !!token) &&
    (!askInstagram || (handle.length > 1 && !instagramBad)) &&
    (!taken || usernameCheck.status === "available");

  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      const sb = createClient();
      const { data } = await sb.auth.getSession();
      if (!data.session) return router.replace("/login");
      const auth = { Authorization: `Bearer ${data.session.access_token}` };
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Influnet-Client": "web", ...auth },
        body: JSON.stringify({
          phone,
          phoneVerificationToken: token ?? undefined,
          instagramHandle: askInstagram ? handle : undefined,
          username: taken ? username : undefined,
        }),
      });
      if (res.ok) {
        void fetch("/api/verification", { method: "POST", headers: auth }).catch(() => {});
        router.replace("/dashboard");
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (body.reason === "phone_unverified") setToken(null);
      if (body.reason === "username_taken") setTaken(true);
      setError(
        body.reason === "phone_unverified" ? PHONE_EXPIRED : body.error || "Could not finish your signup. Please try again.",
      );
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await createClient().auth.signOut();
    router.replace("/login");
  };

  const first = String(answers?.name ?? "").trim().split(" ")[0];
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-surface px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Image src="/influet_logo.png" alt="Influnet" width={36} height={36} className="mx-auto mb-4 size-9" />
          <h1 className="text-2xl font-semibold tracking-tight text-content">
            {first ? `Almost there, ${first}` : "Almost there"}
          </h1>
          <p className="mt-1.5 text-sm text-content-soft">
            Your answers are saved. Finish this last bit and your account is ready.
          </p>
        </div>
        {!answers ? (
          <Loader2 className="mx-auto size-6 animate-spin text-content-muted" />
        ) : (
          <div className="space-y-5">
            {phoneOtpEnabled && (
              <PhoneOtpField phone={phone} onPhoneChange={setPhone} verifiedToken={token} onVerifiedChange={setToken} />
            )}
            {askInstagram && (
              <div>
                <Label htmlFor="finish-instagram">Instagram handle</Label>
                <Input
                  id="finish-instagram"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  placeholder="yourhandle"
                  autoCapitalize="none"
                />
                <p className={`mt-1.5 text-xs ${instagramBad ? "font-semibold text-danger" : "text-content-muted"}`}>
                  {instagramBad ? instagramCheck.message : "Brands look at this first. You can verify it after you're in."}
                </p>
              </div>
            )}
            {taken && (
              <div>
                <Label htmlFor="finish-username">Pick a new username</Label>
                <Input
                  id="finish-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ""))}
                  placeholder="yourname"
                  autoCapitalize="none"
                />
                <p className={`mt-1.5 text-xs ${usernameCheck.status === "taken" ? "font-semibold text-danger" : "text-content-muted"}`}>
                  {usernameCheck.status === "taken"
                    ? "That one is taken too. Try another."
                    : "Someone took the one you chose while your signup was waiting."}
                </p>
              </div>
            )}
            {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
            <Button variant="brand" size="xl" className="w-full" disabled={!ready || busy} onClick={finish}>
              {busy ? <Loader2 className="animate-spin" /> : "Finish signing up"}
            </Button>
            <button type="button" onClick={signOut} className="w-full text-sm font-semibold text-content-muted hover:text-content">
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
