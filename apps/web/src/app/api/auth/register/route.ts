import { checkContent, contentProblemBody } from '@/lib/content-filter';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { jsonError, parseClientHeader } from '@/lib/api';
import { RegisterProfileSchema } from '@/lib/validators';
import { enforceRateLimit } from '@/lib/rate-limit';
import { phoneOtpEnabled, validatePhoneVerification } from '@/lib/phone-otp';
import { deliverEmail } from '@/lib/email/policy';
import { consentProblem, consentVersion, stripConsentFields } from '@/lib/signup-consent';
import { captureServer } from '@/lib/analytics-server';
import { rememberVerifyLater } from '@/lib/instagram-verify-later';
import { beginShortSignup } from '@/lib/creator-setup';
import { forgetSignupStart } from '@/lib/signup-starts';

export async function POST(req: Request) {
  try {
    // Rate limit: account registration is a high-impact action.
    // Per IP, and Indian mobile carriers put thousands of phones behind one.
    // Set for a crowd arriving together, not for one household.
    const limited = await enforceRateLimit(req, {
      bucket: 'auth:register', limit: 60, windowMs: 60_000,
    });
    if (limited) return limited;

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return NextResponse.json({ error: 'Missing Authorization header' }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => ({}));

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: {
            Authorization: authHeader,
          },
        },
      }
    );

    // Recovery path: rebuild the payload from auth metadata when the caller
    // hasn't got one.
    //
    // With email confirmation on, signUp returns no session, so register_profile
    // can't run at signup time. The wizards pass the answers to signUp as
    // `options.data`, so they live on the auth user as user_metadata — server
    // side, device independent, and already there. Reading them here means
    // recovery needs no client storage at all (no more localStorage payloads,
    // which is what the CodeQL clear-text-storage findings flagged).
    //
    // The one thing metadata deliberately does NOT hold is the phone-OTP token
    // (it is single-use and short-lived, and auth metadata is permanent). When
    // email confirmation is required, the signup page stores it server-side in
    // pending_registrations (migration 105) keyed by the user id; we spend that
    // row here so first login — from any device — keeps the verified phone. A
    // fresh token supplied in the body wins. The row is single-use and deleted
    // whether or not its token is still valid: an expired one must force a
    // fresh verification, not a silent retry.
    //
    // Deliberately NOT merged with the body: a caller who sends a payload gets
    // exactly that payload validated, and metadata is consulted only when there
    // is nothing to validate. Half-and-half would let a partial body silently
    // inherit fields nobody re-confirmed.
    let rawPayload = rawBody;
    const reconstructed = !rawBody || typeof rawBody !== 'object' || !('role' in rawBody);
    if (reconstructed) {
      const { data: userData, error: userErr } = await supabase.auth.getUser();
      if (userErr || !userData?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      // Consume the server-side pending registration (best-effort: a database
      // where migration 105 hasn't been applied must not break registration).
      let pendingToken: unknown = rawBody?.phoneVerificationToken;
      try {
        const { data: pendingRow, error: pendingErr } = await supabase
          .from('pending_registrations')
          .select('phone_verification_token')
          .eq('user_id', userData.user.id)
          .maybeSingle();
        if (pendingErr) {
          console.error('[register] pending_registrations lookup failed (is migration 105 applied?):', pendingErr.message);
        } else {
          await supabase.from('pending_registrations').delete().eq('user_id', userData.user.id);
          if (!pendingToken && pendingRow?.phone_verification_token) {
            pendingToken = pendingRow.phone_verification_token;
          }
        }
      } catch (err) {
        console.error('[register] pending_registrations consumption failed:', err);
      }

      // Idempotent: if the profile is already there this is a no-op, not an
      // error. Both clients call this on any "signed in but no profile" state,
      // which races with a profile that just appeared.
      const { data: existing } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', userData.user.id)
        .maybeSingle();
      if (existing) {
        return NextResponse.json({ ok: true, already_registered: true });
      }

      const metadata = (userData.user.user_metadata ?? {}) as Record<string, unknown>;
      if (!metadata.role) {
        return NextResponse.json(
          {
            error:
              'We could not find your signup details. Please sign up again — nothing was charged and no account is left behind.',
            reason: 'no_signup_metadata',
          },
          { status: 422 },
        );
      }
      // Reconstruction must never be a way to skip mobile verification: if no
      // valid token is available (body or pending row) and the OTP gate is on,
      // the phone gate below rejects with 403 phone_unverified.
      // The finish-signup screens may correct the three details that can leave
      // someone stuck. Named one by one: nothing else is inherited silently.
      const fixes: Record<string, string> = {};
      for (const key of ['phone', 'instagramHandle', 'username'] as const) {
        const value = rawBody?.[key];
        if (typeof value === 'string' && value.trim()) fixes[key] = value.trim();
      }
      rawPayload = { ...metadata, ...fixes, phoneVerificationToken: pendingToken };
    }

    // Validate the body — role is guaranteed to be business_owner | influencer after this.
    // 'admin' is not an accepted value and will cause a 400.
    const parsed = RegisterProfileSchema.safeParse(rawPayload);
    if (!parsed.success) {
      if (parsed.error.issues.some((i) => i.code === 'custom' && i.path[0] === 'instagramHandle')) {
        return NextResponse.json(
          { error: 'Add your Instagram to finish signing up.', reason: 'no_social_handle' },
          { status: 400 },
        );
      }
      return NextResponse.json(
        { error: 'Invalid registration payload', details: parsed.error.format() },
        { status: 400 }
      );
    }
    const payload = parsed.data; // role is now guaranteed: business_owner | influencer

    // SECURITY: never let the client set its own approval status. The schema
    // accepts (and .passthrough() would forward) `approvalStatus`, and the
    // register_profile RPC reads it — so without this strip a caller could POST
    // `approvalStatus: 'approved'` and self-approve their business, bypassing
    // admin review. Approval is server-authoritative only (admin flow / RPC).
    if ('approvalStatus' in payload) {
      delete (payload as Record<string, unknown>).approvalStatus;
    }

    // Consent is enforced here for the same reason: a client that skips the
    // checkboxes (or POSTs directly) still cannot open an account. Checked
    // BEFORE the OTP token is spent or anything is written, so a refusal costs
    // the person nothing and the same signup can simply be resubmitted.
    const consent = consentProblem(payload as Record<string, unknown>);
    if (consent) {
      return NextResponse.json({ error: consent.error, reason: consent.reason }, { status: consent.status });
    }
    const termsVersion = consentVersion(payload as Record<string, unknown>);
    stripConsentFields(payload as Record<string, unknown>);

    // Objectionable-content filter (Apple 1.2): refuse, naming the field.
    const contentProblem = checkContent(payload as Record<string, unknown>, ['name', 'bio', 'companyName', 'location', 'city']);
    if (contentProblem) return NextResponse.json(contentProblemBody(contentProblem), { status: contentProblem.status });

    // SECURITY: mobile verification is enforced HERE, not in the wizard UI.
    // The client sends a token minted by the phone-otp Edge Function after a
    // real 2Factor match; we re-check it against phone_otp_sessions so a caller
    // who skips the UI (or POSTs this endpoint directly) still can't register
    // with an unverified number.
    const instagramDeferred = payload.instagramDeferred === true;
    delete payload.instagramDeferred;
    const shortSignup = payload.shortSignup === true && payload.role === 'influencer';
    delete payload.shortSignup;

    const phoneToken = (payload as Record<string, unknown>).phoneVerificationToken;
    delete (payload as Record<string, unknown>).phoneVerificationToken;

    if (phoneOtpEnabled()) {
      const check = await validatePhoneVerification(
        typeof phoneToken === 'string' ? phoneToken : null,
        payload.phone,
      );
      if (!check.ok) {
        return NextResponse.json(
          { error: check.error, reason: 'phone_unverified' },
          { status: 403 },
        );
      }
    }

    // payload.phone is already E.164 here — PhoneSchema (packages/core) both
    // validates and normalises it, so registration can no longer write one of
    // the three shapes ('+91 8270942966' / '8270942966' / '+918270942966')
    // that let the same person register the same number twice under different
    // strings. Migration 107 normalises the rows written before this existed.
    // Record the consent BEFORE the profile: the row keys on the auth user (which
    // exists), so a failed profile write leaves true evidence and a retry is
    // idempotent (the first acceptance is kept). The timestamps are the
    // database's clock, never the client's. If this cannot be written the
    // signup is refused — an account without consent evidence is the very gap
    // this closes.
    const { error: consentErr } = await supabase.rpc('record_signup_consent', {
      p_terms_version: termsVersion,
      p_source: parseClientHeader(req).platform,
    });
    if (consentErr) {
      console.error('[register] record_signup_consent failed (is migration 162 applied?):', consentErr.message);
      return NextResponse.json(
        { error: 'We could not record your acceptance of the Terms. Please try again.', reason: 'consent_not_recorded' },
        { status: 500 },
      );
    }

    const { data, error } = await supabase.rpc('register_profile', { payload });

    if (error) {
      console.error('Error calling register_profile:', error);
      // Passed through on purpose: register_profile raises messages written
      // for the person signing up ('Username already taken', 'Invalid Influnet
      // username' — see migration 031). Replacing them with a generic string
      // would turn a fixable form error into a dead end.
      // Suspended, or signing up again as someone who is (269).
      if (/identity_suspended|account_suspended/.test(error.message)) {
        return NextResponse.json(
          { error: 'This email, phone number or Instagram account cannot be used right now. Write to support@influnet.io.', reason: 'suspended' },
          { status: 403 },
        );
      }
      if (/already taken/i.test(error.message)) {
        return NextResponse.json({ error: error.message, reason: 'username_taken' }, { status: 409 });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (payload.phone) await forgetSignupStart(payload.phone);

    // register_profile only knows the old price tiers. Non-fatal: the account
    // exists either way, and Settings can set the price.
    if (payload.role === 'influencer' && (payload.startingPrice != null || payload.priceNegotiable != null)) {
      const { data: userData } = await supabase.auth.getUser();
      if (userData?.user?.id) {
        const { error: priceErr } = await supabase
          .from('influencer_profiles')
          .update({
            ...(payload.startingPrice != null ? { pricing_min: payload.startingPrice, pricing_max: null } : {}),
            ...(payload.priceNegotiable != null ? { price_negotiable: payload.priceNegotiable } : {}),
          })
          .eq('user_id', userData.user.id);
        if (priceErr) console.error('saving the starting price failed:', priceErr.message);
      }
    }

    // Stamp phone_verified / phone_verified_at on the fresh profile. Done after
    // register_profile because the row must exist first. Non-fatal: the account
    // is already created, and Settings can re-verify.
    if (phoneOtpEnabled() && payload.phone) {
      const { data: userData } = await supabase.auth.getUser();
      if (userData?.user?.id) {
        const { error: markErr } = await supabase.rpc('mark_profile_phone_verified', {
          p_user_id: userData.user.id,
          p_phone: payload.phone,
          p_provider: '2factor',
        });
        if (markErr) {
          console.error('mark_profile_phone_verified failed:', markErr.message);
        }
      }
    }

    // Welcome mail. Fired here rather than at signUp because this is the point
    // a profile actually exists — signUp with email confirmation on produces an
    // auth user and nothing else, and welcoming someone to a dashboard they
    // have no profile for is worse than saying nothing.
    //
    // Awaited but never fatal: the account is created either way, and email is
    // best-effort by design (see lib/email/policy.ts).
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id;
      if (userId) {
        // The funnel's first fact: a profile now exists for this account.
        captureServer('signup_completed', userId, { role: payload.role, reconstructed, short: shortSignup }, req);
        // register_profile persists the FULL profile (bio/niche/handles/collab
        // types) in one RPC — unlike the funnel's intended web wizard, there is
        // no separate "complete your profile" step after account creation, so
        // this fires at the same instant rather than never firing at all.
        captureServer('profile_completed', userId, { role: payload.role }, req);
        if (shortSignup) await beginShortSignup(userId);
        if (instagramDeferred && payload.role === 'influencer' && payload.instagramHandle) {
          await rememberVerifyLater(userId);
        }
        await deliverEmail({
          userId,
          templateId: 'welcome',
          data: { name: payload.name, role: payload.role, dashboardUrl: '/dashboard' },
          // One welcome per account, ever — a re-registration attempt or a
          // client retry must not produce a second one.
          dedupeKey: `welcome:${userId}`,
        });
      }
    } catch (emailErr) {
      console.error('[register] welcome email failed:', emailErr);
    }

    return NextResponse.json({ ok: true, data, reconstructed });
  } catch (error) {
    // Unlike the register_profile branch above, an exception here is an
    // unexpected fault (network, JSON parse, a thrown library error) whose
    // message is written for a developer, not a user.
    return jsonError(500, 'Could not complete signup. Please try again.', error);
  }
}
