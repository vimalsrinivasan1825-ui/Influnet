/**
 * Typed endpoint helpers over the existing /api/* routes.
 *
 * One named function per route the mobile app uses, so screens never hand-write
 * a path string and a rename here is a compile error rather than a 404 at
 * runtime. Paths mirror apps/web/src/app/api/**.
 *
 * Each helper takes a type parameter for its response body — the route handlers
 * build their JSON inline rather than returning a declared type, so the shape
 * is asserted at the call site by the screen that consumes it.
 */
import type { ApiClient } from './client';

export function createEndpoints(api: ApiClient) {
  return {
    // ── Home & dashboards ──────────────────────────────────────────
    home: <T = unknown>() => api.get<T>('/api/home'),
    /**
     * `range` buckets `earnings_by_brand` by week (default, 6), calendar month
     * (6) or year (4). The flat `earnings_trend` / `weekly_spend` stay weekly.
     */
    influencerDashboard: <T = unknown>(range?: 'week' | 'month' | 'year') =>
      api.get<T>(`/api/influencer/dashboard${range ? `?range=${range}` : ''}`),
    businessDashboard: <T = unknown>(range?: 'week' | 'month' | 'year') =>
      api.get<T>(`/api/business/dashboard${range ? `?range=${range}` : ''}`),
    activity: <T = unknown>() => api.get<T>('/api/activity'),
    /** S4 — the networking funnel: requests sent/accepted, projects, completions. */
    statsFunnel: <T = unknown>() => api.get<T>('/api/stats/funnel'),

    // ── Profile ────────────────────────────────────────────────────
    getProfile: <T = unknown>() => api.get<T>('/api/profile'),
    updateProfile: <T = unknown>(body: unknown) => api.patch<T>('/api/profile', body),
    refreshProfile: <T = unknown>() => api.postSlow<T>('/api/profile/refresh'),
    /** Who viewed your profile. Free sees the most-recent few + a locked count. */
    profileViewers: <T = unknown>() => api.get<T>('/api/profile/viewers'),
    /**
     * Level, stars and badges (migration 216) → `{ enabled, levelUp }`. `levelUp`
     * is null when the game is switched off or the account is a brand.
     */
    levelUp: <T = unknown>() => api.get<T>('/api/level-up'),
    /** The same answer, and collects today's star for opening the app. */
    levelUpCheckIn: <T = unknown>() => api.post<T>('/api/level-up/check-in'),
    /** The creator has watched these celebrations. */
    levelUpSeen: <T = unknown>(body: { level?: number; badges?: string[] }) => api.post<T>('/api/level-up/seen', body),
    /** Every star with its reason → `{ stars, total }`. */
    levelUpStars: <T = unknown>(offset = 0) => api.get<T>(`/api/level-up/stars?offset=${offset}`),
    dismissWelcome: <T = unknown>() => api.post<T>('/api/profile/welcome'),
    /** The creator's public-profile layout → `{ layout, username }` (migration 173). */
    profileLayout: <T = unknown>() => api.get<T>('/api/profile/layout'),
    /**
     * Page designs (migration 255) → `{ enabled, active, designs, … }`, or only
     * `{ enabled: false }`. `preview` adds `person`, the creator's own data.
     */
    pageDesigns: <T = unknown>(preview = false) => api.get<T>(`/api/page-designs${preview ? '?preview=1' : ''}`),
    /** Get one with stars. `stars` is the price that was shown; 409 with a `reason` when it cannot be had. */
    getPageDesign: <T = unknown>(design: string, stars: number) => api.post<T>('/api/page-designs/get', { design, stars }),
    /** Puts a design on the public page, or takes it off with `null`. A refusal carries `reason`. */
    setPageDesign: <T = unknown>(design: string | null) => api.put<T>('/api/page-designs/active', { design }),
    /** Publish a layout → `{ layout }`, as it will render. */
    publishProfileLayout: <T = unknown>(layout: unknown) => api.put<T>('/api/profile/layout', layout),
    /**
     * Registers (token) or clears (null) this device's Expo push token.
     * `meta` describes the device (migration 156); on clear, `meta.deviceToken`
     * switches off just this device instead of every device on the account.
     */
    registerPushToken: <T = unknown>(
      token: string | null,
      meta?: {
        platform?: 'ios' | 'android';
        appVersion?: string;
        osVersion?: string;
        permission?: 'granted' | 'denied' | 'undetermined';
        quiet?: boolean;
        /** Other accounts signed in on this phone. */
        keep?: string[];
        deviceToken?: string;
      },
    ) => api.post<T>('/api/profile/push-token', { token, ...(meta ?? {}) }),
    /** What they said when asked for notifications (migration 294). */
    recordPushAnswer: <T = unknown>(answer: { place: string; answer: string; platform?: 'ios' | 'android'; appVersion?: string }) =>
      api.post<T>('/api/notifications/answer', answer),
    /** Broadcast push/in-app open tracking (migration 157). */
    markNotificationOpened: <T = unknown>(deliveryId: number) =>
      api.post<T>('/api/notifications/opened', { deliveryId }),
    /** A daily reminder was tapped (migration 224). */
    markNudgeOpened: <T = unknown>(nudgeId: number) => api.post<T>('/api/notifications/opened', { nudgeId }),
    /** The collab Influnet offers every creator (migration 224). Every step answers the new state. */
    /** The card for this opening, and a creator's setup → `{ card, setup }` (migration 245). */
    /** `seen`: the new features this phone has opened, so they are not shown again. */
    appCards: <T = unknown>(seen: string[] = []) => api.get<T>(`/api/app-cards?seen=${seen.join(',')}&can=niche`),
    markAppCard: <T = unknown>(card: string, action: 'shown' | 'tapped') => api.post<T>('/api/app-cards', { card, action }),
    firstCollab: <T = unknown>() => api.get<T>('/api/first-collab'),
    firstCollabStep: <T = unknown>(body: { action: string } & Record<string, unknown>) => api.post<T>('/api/first-collab', body),
    /** In-app announcements (banners/pop-ups) the admin has broadcast. */
    announcements: <T = unknown>() => api.get<T>('/api/announcements'),
    markAnnouncement: <T = unknown>(broadcastId: string, action: 'seen' | 'dismissed' | 'clicked') =>
      api.post<T>('/api/announcements', { broadcastId, action }),
    /** Per-category opt-out for announcements, promotions and tips. */
    notificationPreferences: <T = unknown>() => api.get<T>('/api/profile/notification-preferences'),
    setNotificationPreference: <T = unknown>(body: {
      category: 'announcements' | 'promotions' | 'tips';
      push?: boolean;
      email?: boolean;
    }) => api.put<T>('/api/profile/notification-preferences', body),
    /**
     * Per-category EMAIL opt-outs (migration 100). Read the envelope: both calls
     * answer `{ preferences: { collab, project, payment, message, marketing } }`,
     * plus `migration_pending: true` on a database that predates 100.
     */
    emailPreferences: <T = unknown>() => api.get<T>('/api/profile/email-preferences'),
    setEmailPreferences: <T = unknown>(body: Partial<Record<'collab' | 'project' | 'payment' | 'message' | 'marketing', boolean>>) =>
      api.patch<T>('/api/profile/email-preferences', body),
    /** Deletes the signed-in account (with an optional reason). */
    deleteAccount: <T = unknown>(body?: { reason_code?: string; reason_text?: string }) =>
      api.del<T>('/api/profile', body),
    checkUsername: <T = unknown>(username: string) =>
      api.get<T>(`/api/auth/check-username?username=${encodeURIComponent(username)}`),
    checkEmail: <T = unknown>(email: string) =>
      api.get<T>(`/api/auth/check-email?email=${encodeURIComponent(email)}`),
    checkPhone: <T = unknown>(phone: string) =>
      api.get<T>(`/api/auth/check-phone?phone=${encodeURIComponent(phone)}`),
    checkInstagram: <T = unknown>(handle: string) =>
      api.get<T>(`/api/auth/check-instagram?handle=${encodeURIComponent(handle)}`),
    suggestUsername: <T = unknown>(name: string) =>
      api.get<T>(`/api/auth/suggest-username?name=${encodeURIComponent(name)}`),

    // ── Portfolio ──────────────────────────────────────────────────
    /** Manual entries merged with completed platform projects (migration 087). */
    listPortfolio: <T = unknown>() => api.get<T>('/api/portfolio'),
    /** `url` is the only required field — platform, thumbnail and (for YouTube) title are derived from it. */
    addPortfolioItem: <T = unknown>(body: {
      url: string;
      title?: string;
      brand_name?: string;
      description?: string;
      published_at?: string;
    }) => api.post<T>('/api/portfolio', body),
    deletePortfolioItem: <T = unknown>(id: string) =>
      api.del<T>(`/api/portfolio?id=${encodeURIComponent(id)}`),
    /** Show/hide one manual entry on the public profile without deleting it. */
    setPortfolioItemVisible: <T = unknown>(id: string, isVisible: boolean) =>
      api.patch<T>('/api/portfolio', { id, is_visible: isVisible }),
    register: <T = unknown>(body: unknown) => api.post<T>('/api/auth/register', body),

    /** Public signup flags (currently just `phoneOtpEnabled`). Read at runtime
     *  so a shipped mobile build follows the server, not its own build config. */
    getAuthConfig: <T = unknown>() => api.get<T>('/api/auth/config'),

    // ── Mobile-number OTP (2Factor) ────────────────────────────────
    // Both are called during signup, before a session exists, so they run
    // tokenless by design. The provider key never leaves the Edge Function.
    /** Sends a 6-digit code. Returns `providerSessionId`, needed to verify. */
    sendPhoneOtp: <T = unknown>(phone: string) =>
      api.post<T>('/api/phone-otp/send', { phone }),
    /** On success returns `verificationToken` — pass it to `register`. */
    verifyPhoneOtp: <T = unknown>(body: {
      phone: string;
      otp: string;
      providerSessionId: string;
      /** Kept until the account exists, so a drop-off can be written to. */
      signup?: { email?: string; name?: string; role?: string };
    }) => api.post<T>('/api/phone-otp/verify', body),
    /** Is this confirmation still good? Asked before the login is created. */
    checkPhoneOtp: <T = unknown>(phone: string, token: string) =>
      api.post<T>('/api/phone-otp/check', { phone, token }),

    // ── Campaigns ──────────────────────────────────────────────────
    /** `mine: true` lists every campaign the caller owns, any status — the
     *  live board otherwise never shows a draft, even to its own owner. */
    campaigns: <T = unknown>(opts?: {
      mine?: boolean;
      /** What this creator applied to, each with `my_application`. */
      applied?: boolean;
      /** What this creator saved. */
      saved?: boolean;
      offset?: number;
      /** Free-text keyword search over the board. Campaigns only — nothing to
       *  do with discover(), which searches creators. */
      q?: string;
      category?: string;
      sort?: 'newest' | 'closing_soon';
    }) => {
      const params = new URLSearchParams();
      if (opts?.mine) params.set('mine', 'true');
      if (opts?.applied) params.set('applied', 'true');
      if (opts?.saved) params.set('saved', 'true');
      if (opts?.offset) params.set('offset', String(opts.offset));
      if (opts?.q) params.set('q', opts.q);
      if (opts?.category) params.set('category', opts.category);
      if (opts?.sort) params.set('sort', opts.sort);
      const qs = params.toString();
      return api.get<T>(`/api/campaigns${qs ? `?${qs}` : ''}`);
    },
    createCampaign: <T = unknown>(body: unknown) => api.post<T>('/api/campaigns', body),
    updateCampaign: <T = unknown>(id: string, body: unknown) => api.patch<T>(`/api/campaigns/${id}`, body),
    getCampaign: <T = unknown>(id: string) => api.get<T>(`/api/campaigns/${id}`),
    applyToCampaign: <T = unknown>(id: string, body: unknown) => api.post<T>(`/api/campaigns/${id}/applications`, body),
    listCampaignApplications: <T = unknown>(id: string) => api.get<T>(`/api/campaigns/${id}/applications`),
    updateApplicationStatus: <T = unknown>(campaignId: string, appId: string, body: unknown) =>
      api.patch<T>(`/api/campaigns/${campaignId}/applications/${appId}`, body),

    // ── Billing & entitlements ────────────────────────────────────
    /**
     * The caller's own plan, resolved at runtime. Returns the entitlement
     * object at the TOP LEVEL (not wrapped) — see the route. This is also how
     * the client learns whether paid plans exist at all in this deployment
     * (`subscriptionsEnabled`).
     */
    getEntitlements: <T = unknown>() => api.get<T>('/api/billing/entitlements'),
    /**
     * Opens a Pro purchase. Server decides the amount and currency from
     * `billing_settings` and the offer; `shown` is only compared with it, and a
     * different price is a 409 with `code: 'price_changed'`. Returns the Razorpay order
     * the checkout sheet needs. Never grants anything — the tier changes only
     * when the signed webhook confirms the capture.
     */
    startProCheckout: <T = unknown>(body?: { shown: { paise: number; days: number } }) => api.post<T>('/api/billing/checkout', body),
    /** Android: confirm a Google Play subscription purchase (migration 212). */
    verifyPlayPurchase: <T = unknown>(body: { purchaseToken: string; productId: string }) =>
      api.post<T>('/api/billing/google-play/verify', body),
    /** Manual subscription request: `{ request }` (null when there is none). */
    getSubscriptionRequest: <T = unknown>() => api.get<T>('/api/billing/requests'),
    createSubscriptionRequest: <T = unknown>(body: { months?: number; offer?: boolean; contactPhone?: string; note?: string }) =>
      api.post<T>('/api/billing/requests', body),
    cancelSubscriptionRequest: <T = unknown>() => api.del<T>('/api/billing/requests'),

    // ── Saved items (favourites) ──────────────────────────────────
    listSavedItems: <T = unknown>() => api.get<T>('/api/saved-items'),
    saveItem: <T = unknown>(kind: 'creator' | 'campaign', targetId: string) =>
      api.post<T>('/api/saved-items', { kind, target_id: targetId }),
    unsaveItem: <T = unknown>(id: string) =>
      api.del<T>(`/api/saved-items?id=${encodeURIComponent(id)}`),

    // ── Project documents ──────────────────────────────────────────
    listProjectDocuments: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/documents`),
    issueProjectDocument: <T = unknown>(id: string, kind: 'receipt' | 'proforma' | 'tax_invoice') =>
      api.post<T>(`/api/projects/${id}/documents`, { kind }),
    /** Mints a short-lived signed link this device's system browser can open
     *  without an Authorization header — see download-token.ts. */
    getDocumentDownloadLink: <T = unknown>(projectId: string, docId: string) =>
      api.post<T>(`/api/projects/${projectId}/documents/${docId}/token`),

    // ── Discovery ──────────────────────────────────────────────────
    discover: <T = unknown>(query: string) => api.get<T>(`/api/discover${query ? `?${query}` : ''}`),
    /** Full public-profile view model for one creator, by username — same shape the web overlay renders. */
    getCreatorProfile: <T = unknown>(username: string) =>
      api.get<T>(`/api/creators/${encodeURIComponent(username)}`),
    /**
     * "A visitor tapped one of this creator's outbound links." Feeds the reach
     * figure on their Home. Fire-and-forget: the route answers 204 whatever
     * happens, and nothing should ever await this before opening the link.
     */
    recordLinkClick: <T = unknown>(username: string, linkType: string) =>
      api.post<T>(`/api/creators/${encodeURIComponent(username)}/link-click`, {
        link_type: linkType,
      }),
    /**
     * A business's private profile, by username — the JSON twin of the
     * business branch of web's /<username>. Unlike a creator's, this 404s for
     * anyone without an established relationship (a request or a project) —
     * see apps/web's /api/businesses/[username] for the access rule.
     */
    /** Spend a contact reveal (Free: 5 lifetime) and get the business's details. */
    revealBusinessContact: <T = unknown>(username: string) =>
      api.post<T>(`/api/businesses/${encodeURIComponent(username)}/reveal-contact`),
    getBusinessProfile: <T = unknown>(username: string) =>
      api.get<T>(`/api/businesses/${encodeURIComponent(username)}`),

    // ── Collaboration requests ─────────────────────────────────────
    /** Newest first. `has_more` in the reply says older ones exist; ask again with a bigger limit. */
    listCollabs: <T = unknown>(limit?: number) =>
      api.get<T>(limit ? `/api/collabs?limit=${limit}` : '/api/collabs'),
    createCollab: <T = unknown>(body: unknown) => api.post<T>('/api/collabs', body),
    /** Creator → creator collaboration request. Free: 10/month → 402. */
    createPeerCollab: <T = unknown>(body: { to_user_id: string; message?: string }) =>
      api.post<T>('/api/collabs/peer', body),
    getCollab: <T = unknown>(id: string) => api.get<T>(`/api/collabs/${id}`),
    /** Status changes PATCH the collection with { id, status } — not /collabs/:id. */
    /** The creator has read these: they stop counting as unread on Home. */
    markCollabsOpened: (ids: string[]) => api.post<{ ok: boolean }>('/api/collabs/opened', { ids }),
    updateCollabStatus: <T = unknown>(id: string, status: string) =>
      api.patch<T>('/api/collabs', { id, status }),

    // ── Conversations & deals ──────────────────────────────────────
    /** Newest activity first, pinned chats always included. Pages like listCollabs. */
    listConversations: <T = unknown>(limit?: number) =>
      api.get<T>(limit ? `/api/conversations?limit=${limit}` : '/api/conversations'),
    /** Pin / unpin a conversation for the caller. Free caps at 3 → 402. */
    setConversationPinned: <T = unknown>(id: string, pinned: boolean) =>
      api.patch<T>(`/api/conversations/${id}/pin`, { pinned }),
    /** Opens (or returns) the conversation with another user. */
    createConversation: <T = unknown>(body: { other_user_id: string }) =>
      api.post<T>('/api/conversations', body),
    getConversation: <T = unknown>(id: string) => api.get<T>(`/api/conversations/${id}`),
    listMessages: <T = unknown>(id: string) => api.get<T>(`/api/conversations/${id}/messages`),
    sendMessage: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/conversations/${id}/messages`, body),
    getDeal: <T = unknown>(id: string) => api.get<T>(`/api/conversations/${id}/deal`),
    /** Proposes new terms — POST creates a project_proposals row. */
    updateDeal: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/conversations/${id}/deal`, body),
    /** Accept / decline / withdraw the terms currently on the table. */
    respondToDeal: <T = unknown>(id: string, body: { proposal_id: string; action: 'accept' | 'decline' | 'withdraw'; note?: string }) =>
      api.patch<T>(`/api/conversations/${id}/deal`, body),

    // ── Projects ───────────────────────────────────────────────────
    listProjects: <T = unknown>(opts?: { deleted?: boolean }) =>
      api.get<T>(opts?.deleted ? '/api/projects?deleted=true' : '/api/projects'),
    createProject: <T = unknown>(body: unknown) => api.post<T>('/api/projects', body),
    getProject: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}`),
    updateProject: <T = unknown>(id: string, body: unknown) => api.patch<T>(`/api/projects/${id}`, body),
    projectActivity: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/activity`),
    listStageEntries: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/stage-entries`),
    createStageEntry: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/projects/${id}/stage-entries`, body),
    /**
     * The stage checklist. Items are SEEDED from DEFAULT_STAGE_ITEMS on first
     * read — there is no way to add one, on either client, by design: the
     * checklist is the platform's definition of what a stage requires, and the
     * gate that blocks advancement reads it. A user-authored required item
     * would be a user-authored gate.
     *
     * (There was a `createStageItem` helper here pointing at a POST that has
     * never existed on the route — GET and PATCH only. Nothing called it; it
     * would have returned 405.)
     */
    listStageItems: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/stage-items`),
    /** Toggle a single checklist item done/undone. */
    updateStageItem: <T = unknown>(id: string, body: { item_id: string; done: boolean }) =>
      api.patch<T>(`/api/projects/${id}/stage-items`, body),
    listChangeRequests: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/change-requests`),
    createChangeRequest: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/projects/${id}/change-requests`, body),
    /** Accept, reject or withdraw a pending change request. */
    respondToChangeRequest: <T = unknown>(id: string, body: {
      request_id: string;
      action: 'accept' | 'reject' | 'withdraw';
      note?: string;
    }) => api.patch<T>(`/api/projects/${id}/change-requests`, body),
    listProjectPayments: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/payments`),
    createProjectPayment: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/projects/${id}/payments`, body),
    /** Which creator brought this brand here (migration 306). */
    getBrandSource: <T = unknown>() => api.get<T>('/api/brand-source'),
    saveBrandSource: <T = unknown>(body: { source: string; via: string; creator?: string; creator_id?: string }) =>
      api.post<T>('/api/brand-source', body),
    /** Up to six creators who fit what this brand can pay (migration 309). */
    getSuggestions: <T = unknown>() => api.get<T>('/api/creator-suggestions'),
    setBudget: <T = unknown>(body: { min: number | null; max: number | null }) => api.post<T>('/api/creator-suggestions', body),
    hideSuggestion: <T = unknown>(creatorId: string) => api.del<T>(`/api/creator-suggestions?creator=${encodeURIComponent(creatorId)}`),
    /** Creators a brand invited who were not here yet (migration 303), and its stars. */
    getBrandInvites: <T = unknown>() => api.get<T>('/api/brand-invites'),
    /** `q` is what was typed: an Instagram name or link. Asking twice answers the same invite. */
    inviteCreator: <T = unknown>(q: string) => api.post<T>('/api/brand-invites', { q }),
    /** What a brand sent so that we can check it is real, and what is missing (migration 301). */
    getBusinessCheck: <T = unknown>() => api.get<T>('/api/business-check'),
    /** details, file, place, remove, send or take_back. Answers the same as the GET. */
    businessCheck: <T = unknown>(body: { action: string; [k: string]: unknown }) => api.post<T>('/api/business-check', body),
    signBusinessProof: <T = unknown>(body: { content_type: string }) => api.post<T>('/api/business-check/upload', body),
    /** A page in the phone's own browser that can save one pin. */
    startOfficePin: <T = unknown>() => api.post<T>('/api/business-check/pin', {}),
    /** Where to upload the payment screenshot. PUT the file to `upload_url`, then send `path`. */
    signPaymentProof: <T = unknown>(id: string, body: { content_type: string }) =>
      api.post<T>(`/api/projects/${id}/payments/outside/proof`, body),
    /** The brand: "I paid this another way". */
    claimOutsidePayment: <T = unknown>(id: string, body: {
      stage_key: string;
      method: string;
      reference?: string;
      proof_path?: string;
    }) => api.post<T>(`/api/projects/${id}/payments/outside`, body),
    /** The creator confirms or refuses it; the brand can take it back. */
    answerOutsidePayment: <T = unknown>(id: string, body: {
      claim_id: string;
      action: 'confirm' | 'reject' | 'withdraw';
      reason?: string;
    }) => api.patch<T>(`/api/projects/${id}/payments/outside`, body),
    listReviews: <T = unknown>(id: string) => api.get<T>(`/api/projects/${id}/reviews`),
    createReview: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/projects/${id}/reviews`, body),

    // ── Social accounts and devices (209, 210) ─────────────────────
    listSocials: <T = unknown>() => api.get<T>('/api/profile/socials'),
    saveSocial: <T = unknown>(body: { platform: string; handle: string; followers?: number | null }) =>
      api.put<T>('/api/profile/socials', body),
    /** Every account's numbers and recent posts, as last captured. */
    socialAnalytics: <T = unknown>() => api.get<T>('/api/profile/social-analytics'),
    /** Reads the count from the network. */
    countSocial: <T = unknown>(platform: string) => api.postSlow<T>('/api/profile/socials', { platform }),
    removeSocial: <T = unknown>(platform: string) => api.del<T>('/api/profile/socials', { platform }),
    getAccess: <T = unknown>() => api.get<T>('/api/access'),
    renameDevice: <T = unknown>(sessionId: string, label: string) =>
      api.patch<T>('/api/access', { session_id: sessionId, label }),
    signOutDevice: <T = unknown>(sessionId: string) => api.del<T>('/api/access', { session_id: sessionId }),

    // ── Notifications ──────────────────────────────────────────────
    listNotifications: <T = unknown>() => api.get<T>('/api/notifications'),
    listUnreadNotifications: <T = unknown>() => api.get<T>('/api/notifications?unread=true&limit=20'),
    markNotificationsRead: <T = unknown>(body: unknown) => api.patch<T>('/api/notifications', body),
    /** Clears the message notifications for one conversation — see the chat screen. */
    markConversationNotificationsRead: <T = unknown>(conversationId: string) =>
      api.patch<T>('/api/notifications', { action: 'mark_read', conversationId }),
    notificationSummary: <T = unknown>() => api.get<T>('/api/notifications/summary'),

    // ── Creator's own work: contacts, own projects, shoot reminders (208) ──
    listContacts: <T = unknown>() => api.get<T>('/api/contacts'),
    createContact: <T = unknown>(body: unknown) => api.post<T>('/api/contacts', body),
    updateContact: <T = unknown>(id: string, body: unknown) => api.patch<T>(`/api/contacts/${id}`, body),
    deleteContact: <T = unknown>(id: string) => api.del<T>(`/api/contacts/${id}`),
    listPersonalProjects: <T = unknown>() => api.get<T>('/api/personal-projects'),
    createPersonalProject: <T = unknown>(body: unknown) => api.post<T>('/api/personal-projects', body),
    updatePersonalProject: <T = unknown>(id: string, body: unknown) =>
      api.patch<T>(`/api/personal-projects/${id}`, body),
    deletePersonalProject: <T = unknown>(id: string) => api.del<T>(`/api/personal-projects/${id}`),
    /** One external project with its tasks, deliverables, payments and notes (migration 213). */
    getPersonalProject: <T = unknown>(id: string) => api.get<T>(`/api/personal-projects/${id}`),
    createProjectEntry: <T = unknown>(id: string, body: unknown) =>
      api.post<T>(`/api/personal-projects/${id}/entries`, body),
    updateProjectEntry: <T = unknown>(id: string, entryId: string, body: unknown) =>
      api.patch<T>(`/api/personal-projects/${id}/entries/${entryId}`, body),
    deleteProjectEntry: <T = unknown>(id: string, entryId: string) =>
      api.del<T>(`/api/personal-projects/${id}/entries/${entryId}`),
    listReminders: <T = unknown>() => api.get<T>('/api/reminders'),
    createReminder: <T = unknown>(body: unknown) => api.post<T>('/api/reminders', body),
    updateReminder: <T = unknown>(id: string, body: unknown) => api.patch<T>(`/api/reminders/${id}`, body),
    deleteReminder: <T = unknown>(id: string) => api.del<T>(`/api/reminders/${id}`),

    // ── Trust & safety ─────────────────────────────────────────────
    listBlocks: <T = unknown>() => api.get<T>('/api/blocks'),
    createBlock: <T = unknown>(body: unknown) => api.post<T>('/api/blocks', body),
    // DELETE /api/blocks reads { blocked_id } from the JSON body (see
    // apps/web/src/app/api/blocks/route.ts) — a query string is never read
    // there, so this has to send a body rather than use api.del().
    removeBlock: <T = unknown>(blockedId: string) =>
      api.request<T>('/api/blocks', { method: 'DELETE', body: JSON.stringify({ blocked_id: blockedId }) }),
    createReport: <T = unknown>(body: unknown) => api.post<T>('/api/reports', body),

    // ── Support & feedback ─────────────────────────────────────────
    listTickets: <T = unknown>() => api.get<T>('/api/support/tickets'),
    createTicket: <T = unknown>(body: unknown) => api.post<T>('/api/support/tickets', body),
    getTicket: <T = unknown>(id: string) =>
      api.get<T>(`/api/support/tickets/${encodeURIComponent(id)}`),
    replyToTicket: <T = unknown>(id: string, message: string) =>
      api.post<T>(`/api/support/tickets/${encodeURIComponent(id)}`, { message }),
    closeTicket: <T = unknown>(id: string) =>
      api.patch<T>(`/api/support/tickets/${encodeURIComponent(id)}`, { status: 'closed' }),
    /** The one conversation with Influnet Support. `read` marks it as seen. */
    getSupportChat: <T = unknown>(opts: { read?: boolean; summary?: boolean } = {}) =>
      api.get<T>(`/api/support/chat${opts.summary ? '?summary=1' : opts.read ? '?read=1' : ''}`),
    sendSupportMessage: <T = unknown>(body: { message: string; category?: string; context?: Record<string, string | undefined> }) =>
      api.post<T>('/api/support/chat', body),
    /** The two buttons under an automatic answer. */
    answerSupport: <T = unknown>(action: 'helped' | 'person') => api.post<T>('/api/support/chat', { action }),
    sendFeedback: <T = unknown>(body: unknown) => api.post<T>('/api/feedback', body),

    // ── Verification ───────────────────────────────────────────────
    getVerification: <T = unknown>() => api.get<T>('/api/verification'),
    startVerification: <T = unknown>(body: unknown) => api.post<T>('/api/verification', body),
    /** Business email-domain verification (business accounts only). */
    getBusinessEmail: <T = unknown>() => api.get<T>('/api/verification/email-domain'),
    businessEmailAction: <T = unknown>(body: { action: 'initiate' | 'confirm'; email: string; code?: string }) =>
      api.post<T>('/api/verification/email-domain', body),
    /**
     * GET returns the current claim; POST drives it with
     * { action: 'initiate' | 'confirm' }.
     *
     * Both REQUIRE a handle. The server keys claims on (user, platform, handle)
     * — a user may hold several — so it cannot infer which one you mean:
     * POST without a handle is a hard 400 ('A handle is required') and GET
     * without one silently returns { status: 'none' }, which reads as "not
     * started" rather than "you didn't ask properly". Mobile shipped calling
     * both with no handle, which is why ownership verification was dead there.
     * Making the parameter required in the signature is what stops that
     * recurring.
     */
    checkOwnershipStatus: <T = unknown>(handle: string, platform = 'instagram') =>
      api.get<T>(
        `/api/verification/ownership?platform=${encodeURIComponent(platform)}&handle=${encodeURIComponent(handle)}`,
      ),
    checkOwnership: <T = unknown>(body: {
      action: 'initiate' | 'confirm';
      handle: string;
      platform?: string;
    }) => api.postSlow<T>('/api/verification/ownership', { platform: 'instagram', ...body }),
    /**
     * Signup-time Instagram prefill. GET with the handle in the query string —
     * the route exports GET only, so the POST this helper used to send would
     * have 405'd. Unauthenticated by design (it runs before the account exists)
     * and rate-limited to 5/min per IP, since every call spends provider credit.
     */
    scrapeInstagram: <T = unknown>(handle: string) =>
      api.getSlow<T>(`/api/auth/scrape-instagram?handle=${encodeURIComponent(handle)}`),
    /**
     * Signup-time lookup for ANY platform (Instagram, YouTube, Facebook, X;
     * Snapchat answers 'unsupported' without a network call). Same guarantees
     * as scrapeInstagram — unauthenticated, 5/min per IP per platform — but
     * the client now calls it on an explicit "Connect" tap instead of a typing
     * debounce, so one lookup costs one provider call rather than one per
     * pause mid-handle.
     *
     * scrapeInstagram stays for builds already on people's phones, which can't
     * be updated retroactively.
     */
    socialPreview: <T = unknown>(platform: string, handle: string) =>
      api.getSlow<T>(
        `/api/auth/social-preview?platform=${encodeURIComponent(platform)}&handle=${encodeURIComponent(handle)}`,
      ),
    /**
     * Signup-time bio-link ownership check. Unauthenticated (it runs before the
     * account exists) and rate-limited to 6/min per IP — every call spends
     * provider credit. Gates signup only; the Verified badge still requires the
     * single-use code flow. See the route for the threat model.
     */
    verifyInstagramBio: <T = unknown>(body: { handle: string; username: string }) =>
      api.postSlow<T>('/api/auth/verify-instagram-bio', body),

    // ── Chat & uploads ─────────────────────────────────────────────
    streamToken: <T = unknown>() => api.post<T>('/api/stream/token'),
    streamChannel: <T = unknown>(body: unknown) => api.post<T>('/api/stream/channel', body),
    /** Reads a page's name, one line and picture for a creator's link. */
    previewLink: <T = unknown>(url: string) => api.post<T>('/api/profile/link-preview', { url }),
    signUpload: <T = unknown>(body: unknown) => api.post<T>('/api/uploads/sign', body),

    health: <T = unknown>() => api.get<T>('/api/health'),
  };
}

export type Endpoints = ReturnType<typeof createEndpoints>;
