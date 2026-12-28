"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, ShieldCheck } from "lucide-react";
import { isValidIndianPhone, sanitizePhoneInput } from "@influnet/core";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { usePhoneAvailability } from "@/lib/hooks/use-availability";
import { track } from "@/lib/analytics";

// Long enough for "+91 98765 43210" with room to spare.
const PHONE_MAX_LENGTH = 20;
// The HTML `maxLength` attribute truncates the RAW keystrokes before our
// onChange ever runs — so a native maxLength of 20 cut a pasted
// "88777899797abcXYZ989869869" down to its first 20 characters (most of them
// letters) BEFORE sanitizePhoneInput got a chance to drop the letters,
// leaving only a handful of real digits in the field. The native attribute is
// now just a coarse backstop against a genuinely huge paste; the real cap is
// applied in handlePhoneChange, after sanitizing.
const RAW_MAX_LENGTH = 64;

const OTP_LENGTH = 6;

// ── Runtime OTP-flag read ────────────────────────────────────────────────────
// The gate used to be baked in from NEXT_PUBLIC_PHONE_OTP_ENABLED, so flipping
// it meant a web rebuild. It now comes from GET /api/auth/config — a runtime
// read of the `feature_flags` table (migration 137) — fetched once per page
// load and shared across every consumer.
let cachedOtpFlag: boolean | null = null;
let otpFlagInflight: Promise<boolean> | null = null;

function loadPhoneOtpFlag(): Promise<boolean> {
  if (cachedOtpFlag !== null) return Promise.resolve(cachedOtpFlag);
  if (!otpFlagInflight) {
    otpFlagInflight = fetch("/api/auth/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        cachedOtpFlag = d?.phoneOtpEnabled === true;
        return cachedOtpFlag;
      })
      .catch(() => {
        // Network hiccup → treat as off. Safe: /api/auth/register independently
        // rejects an unverified number when the server-side flag is on, so the
        // worst case is a 403 the wizard already knows how to recover from.
        cachedOtpFlag = false;
        return false;
      })
      .finally(() => {
        otpFlagInflight = null;
      });
  }
  return otpFlagInflight;
}

/**
 * Whether the phone-OTP signup gate is on. `false` until the one-time
 * /api/auth/config fetch resolves (a few hundred ms), then the real value.
 */
export function usePhoneOtpEnabled(): boolean {
  const [enabled, setEnabled] = useState(cachedOtpFlag ?? false);
  useEffect(() => {
    let alive = true;
    void loadPhoneOtpFlag().then((v) => {
      if (alive) setEnabled(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  return enabled;
}

interface PhoneOtpFieldProps {
  phone: string;
  onPhoneChange: (phone: string) => void;
  /**
   * Fires with the verification token on success, and with `null` whenever
   * verification is invalidated (e.g. the number was edited). Parents gate
   * submission on this being non-null.
   */
  onVerifiedChange: (token: string | null) => void;
  verifiedToken: string | null;
  label?: string;
  disabled?: boolean;
  /** Kept with the confirmed number until the account exists (migration 239). */
  signup?: { email: string; name: string; role: string };
}

export function PhoneOtpField({
  phone,
  onPhoneChange,
  onVerifiedChange,
  verifiedToken,
  label = "Mobile number",
  disabled = false,
  signup,
}: PhoneOtpFieldProps) {
  const phoneOtpEnabled = usePhoneOtpEnabled();
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [providerSessionId, setProviderSessionId] = useState<string | null>(null);
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const boxRefs = useRef<Array<HTMLInputElement | null>>([]);

  const verified = !!verifiedToken;
  // Gates the Send OTP button — used to be `phoneDigits.length >= 10`, a lower
  // bound only. A 26-digit paste satisfied that and reached the 2Factor
  // provider call, which costs quota on a number nobody could ever verify.
  const phoneUsable = isValidIndianPhone(phone);

  const { status: phoneStatus, message: phoneMessage } = usePhoneAvailability(phone);
  const phoneOk = phoneStatus === "available" || phoneStatus === "error";

  // Resend cooldown ticker.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  /** Editing the number must void an existing verification — otherwise someone
   *  could verify one number and submit another. Also where letters and other
   *  junk get dropped — `type="tel"` is a keyboard hint, not a filter, so
   *  without this the field took anything typed into it. */
  const handlePhoneChange = (raw: string) => {
    const next = sanitizePhoneInput(raw).slice(0, PHONE_MAX_LENGTH);
    onPhoneChange(next);
    if (verified) onVerifiedChange(null);
    setProviderSessionId(null);
    setDigits(Array(OTP_LENGTH).fill(""));
    setError("");
    setNotice("");
  };

  const sendOtp = async () => {
    setError("");
    setNotice("");
    setSending(true);
    try {
      const res = await fetch("/api/phone-otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not send the code. Try again.");
        if (typeof data.retryAfterSec === "number") setResendIn(data.retryAfterSec);
        return;
      }
      track("signup_otp_sent");
      setProviderSessionId(data.providerSessionId ?? data.sessionId ?? null);
      setDigits(Array(OTP_LENGTH).fill(""));
      setResendIn(data.resendAfterSec ?? 30);
      setNotice(`Code sent to ${data.phoneE164 ? `+${data.phoneE164}` : "your mobile"}.`);
      setTimeout(() => boxRefs.current[0]?.focus(), 50);
    } catch {
      setError("Network error — could not send the code.");
    } finally {
      setSending(false);
    }
  };

  const verifyOtp = useCallback(
    async (code: string) => {
      if (!providerSessionId) return;
      setError("");
      setNotice("");
      setVerifying(true);
      try {
        const res = await fetch("/api/phone-otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, otp: code, providerSessionId, signup }),
        });
        const data = await res.json();
        if (!res.ok || !data.verified) {
          setError(data.error || "Incorrect code. Try again.");
          setDigits(Array(OTP_LENGTH).fill(""));
          setTimeout(() => boxRefs.current[0]?.focus(), 50);
          // A burned session can't be retried — force a fresh send.
          if (data.reason === "expired" || data.reason === "max_attempts") {
            setProviderSessionId(null);
            setResendIn(0);
          }
          return;
        }
        track("signup_otp_verified");
        onVerifiedChange(data.verificationToken ?? null);
      } catch {
        setError("Network error — could not verify the code.");
      } finally {
        setVerifying(false);
      }
    },
    [phone, providerSessionId, onVerifiedChange, signup],
  );

  const setDigitsAndMaybeSubmit = (next: string[]) => {
    setDigits(next);
    const code = next.join("");
    if (code.length === OTP_LENGTH && !next.includes("")) void verifyOtp(code);
  };

  const handleBoxChange = (index: number, raw: string) => {
    const value = raw.replace(/\D/g, "");
    if (!value) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }
    // Handles both single keystrokes and a pasted/autofilled full code.
    const next = [...digits];
    for (let i = 0; i < value.length && index + i < OTP_LENGTH; i++) {
      next[index + i] = value[i];
    }
    const landed = Math.min(index + value.length, OTP_LENGTH - 1);
    boxRefs.current[landed]?.focus();
    setDigitsAndMaybeSubmit(next);
  };

  const handleBoxKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      e.preventDefault();
      const next = [...digits];
      next[index - 1] = "";
      setDigits(next);
      boxRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && index > 0) boxRefs.current[index - 1]?.focus();
    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) boxRefs.current[index + 1]?.focus();
  };

  // Feature off → behave exactly like the old plain phone input.
  if (!phoneOtpEnabled) {
    return (
      <div>
        <Label>{label}</Label>
        <Input
          type="tel"
          value={phone}
          onChange={(e) => onPhoneChange(sanitizePhoneInput(e.target.value).slice(0, PHONE_MAX_LENGTH))}
          placeholder="+91 98765 43210"
          autoComplete="tel"
          disabled={disabled}
          maxLength={RAW_MAX_LENGTH}
        />
      </div>
    );
  }

  return (
    <div>
      <Label>
        {label} <span className="text-danger">*</span>
      </Label>

      <div className="flex items-start gap-2">
        <div className="flex-1">
          <Input
            type="tel"
            value={phone}
            onChange={(e) => handlePhoneChange(e.target.value)}
            placeholder="+91 98765 43210"
            autoComplete="tel"
            disabled={disabled || verified}
            aria-invalid={!!error}
            maxLength={RAW_MAX_LENGTH}
          />
        </div>
        {verified ? (
          <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 text-xs font-bold text-emerald-600">
            <ShieldCheck className="size-3.5" /> Verified
          </span>
        ) : (
          <Button
            type="button"
            variant="secondary"
            onClick={sendOtp}
            disabled={disabled || sending || !phoneUsable || !phoneOk || resendIn > 0}
            className="shrink-0"
          >
            {sending || phoneStatus === "checking" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : resendIn > 0 ? (
              `Resend in ${resendIn}s`
            ) : providerSessionId ? (
              "Resend OTP"
            ) : (
              "Send OTP"
            )}
          </Button>
        )}
      </div>

      {/* Verifying locks the field, so without this a mistyped-but-verified
          number would be a dead end. */}
      {verified && (
        <button
          type="button"
          onClick={() => {
            onVerifiedChange(null);
            setProviderSessionId(null);
            setDigits(Array(OTP_LENGTH).fill(""));
            setError("");
            setNotice("");
          }}
          className="mt-1.5 text-xs font-semibold text-content-muted underline transition-colors hover:text-content"
        >
          Use a different number
        </button>
      )}

      {!verified && providerSessionId && (
        <div className="mt-3 rounded-xl border border-hairline-strong bg-surface-muted p-3">
          <p className="mb-2 text-xs font-semibold text-content-soft">
            Enter the 6-digit code sent to your mobile
          </p>
          <div className="flex items-center gap-2">
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => {
                  boxRefs.current[i] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                maxLength={OTP_LENGTH}
                value={d}
                onChange={(e) => handleBoxChange(i, e.target.value)}
                onKeyDown={(e) => handleBoxKeyDown(i, e)}
                disabled={verifying}
                aria-label={`Digit ${i + 1}`}
                className={cn(
                  "size-10 rounded-lg border border-hairline-strong bg-surface text-center text-lg font-bold text-content outline-none transition-all",
                  "focus:border-brand focus:ring-2 focus:ring-brand/30",
                  error && "border-danger",
                )}
              />
            ))}
            {verifying && <Loader2 className="ml-1 size-4 animate-spin text-content-muted" />}
          </div>
        </div>
      )}

      {error && <p className="mt-1.5 text-xs font-semibold text-danger">{error}</p>}
      {!error && phoneMessage && !verified && !providerSessionId && (
        <p className={cn(
          "mt-1.5 text-xs font-semibold",
          phoneStatus === "available" ? "text-emerald-600" : "text-danger"
        )}>
          {phoneMessage}
        </p>
      )}
      {!error && !phoneMessage && notice && (
        <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
          <Check className="size-3" /> {notice}
        </p>
      )}
      {!error && !phoneMessage && !notice && !verified && !providerSessionId && (
        <p className="mt-1.5 text-xs text-content-muted">
          We&apos;ll text you a code to confirm this number.
        </p>
      )}
      {signup && !verified && (
        <p className="mt-1.5 text-xs text-content-muted">If you stop halfway, we may email you to help you finish.</p>
      )}
    </div>
  );
}
