/**
 * The legal pages' content, in one file.
 *
 * ── Where the text comes from ────────────────────────────────────────────
 * Terms, Privacy and Refunds are the PUBLISHED text from the landing site
 * (apps/landing/src/lib/legal-data.ts → influnet.io/terms, /privacy, /refunds),
 * copied verbatim so the app, the dashboard and the store listings all show
 * one binding text. tests/unit/legal-content.test.ts fails if the two drift —
 * change the landing file first, then copy it here.
 *
 * Contact is ours alone (the landing site has no contact page) and uses only
 * facts the published text already states.
 *
 * ── The placeholder guard stays ─────────────────────────────────────────
 * `unresolved()` still scans for `[[ ... ]]` markers and the page shows a
 * draft banner + noindex while any remain, so an unfinished edit can never
 * look published.
 */

export interface LegalSection {
  heading: string;
  /** Paragraphs. Markdown-free: rendered as plain paragraphs. */
  body: string[];
}

export interface LegalDoc {
  slug: string;
  title: string;
  /** One line under the title. */
  summary: string;
  updated: string;
  sections: LegalSection[];
}

const PUBLISHED: Record<'terms' | 'privacy' | 'refunds', LegalDoc> = {
  terms: {
    slug: 'terms',
    title: 'Terms of Service',
    summary: 'The legal agreement governing your use of the Influnet platform, collaboration workflows, and payment milestones.',
    updated: 'September 2026',
    sections: [
      {
        heading: '1. Introduction & Overview',
        body: [
          'Welcome to Influnet ("Platform", "we", "our", or "us"). By creating an account, connecting social profiles, or interacting with collaboration requests on Influnet, you agree to comply with and be bound by these Terms of Service.',
          'Influnet is owned and operated by Tecstellar Solutions LLP ("Tecstellar"), India, which is the provider of the Platform and the publisher of the Influnet mobile app. References to "Influnet", "we", "our" and "us" in these Terms mean Tecstellar Solutions LLP.',
          'Influnet is a specialized collaboration and deal-management platform matching verified social media creators with businesses and brands. We provide the infrastructure for discovery, brief negotiations, stage-gated collaboration workflows, and verified milestone payments.',
        ],
      },
      {
        heading: '2. Nature of Platform & Scope of Agency',
        body: [
          'Influnet acts as a technology platform connecting independent creators and brands. We are not an employer, talent agency, or advertising broker. The specific deliverables, creative briefs, revision limits, usage rights, and fee structures are negotiated directly between the creator and the brand.',
          'While we enforce bilateral consent and milestone payment gates through our platform tools, Influnet is not a direct signatory to the collaboration contract between parties, and we do not guarantee specific marketing metrics, sales conversions, or organic algorithmic reach from any campaign.',
        ],
      },
      {
        heading: '3. Eligibility, Accounts & Verification',
        body: [
          'Users must be at least 18 years of age or possess legal parental/guardian consent where permitted by applicable local laws to enter into binding agreements.',
          'You agree to provide authentic, accurate, and current information during registration. Creator account ownership is verified through an automated bio-token verification handshake. Falsifying account metrics, purchasing bot engagement, or impersonating individuals or brands is strictly prohibited and constitutes grounds for immediate account termination.',
          'You are solely responsible for maintaining the confidentiality of your credentials and all activities occurring under your account.',
        ],
      },
      {
        heading: '4. Collaboration Workflow & Stage Gating',
        body: [
          'Influnet enforces structured project milestones through our stage machine. Key stages require bilateral sign-off (both brand and creator mutual approval) before a project advances.',
          'Advance and final payment gates open exclusively upon cryptographic confirmation from our authorized payment gateway (Razorpay). Project progress cannot be manually bypassed by either counterparty without verified payment clearance.',
        ],
      },
      {
        heading: '5. Fees, Invoices & Milestone Payments',
        body: [
          'Payments for campaigns and deliverables are processed securely through certified payment partner APIs. The agreed split, advance percentages, and final balances are locked upon mutual acceptance of the collaboration terms.',
          'GST-compliant invoices and tax receipts are generated for completed commercial milestones where applicable based on the business entity information provided.',
        ],
      },
      {
        heading: '6. Content Licensing & Intellectual Property Rights',
        body: [
          'Unless expressly amended in writing within the project brief terms, creators retain underlying copyright in the original content they produce. Upon confirmation of final payment, creators grant the commissioning brand a non-exclusive, worldwide license to display and distribute the approved deliverables for the duration and media channels stipulated in the project agreement.',
          'Creators warrant that their content is original, does not infringe third-party intellectual property or privacy rights, and complies with applicable advertising standards and mandatory sponsored-content disclosure regulations (e.g. ASCI guidelines).',
        ],
      },
      {
        heading: '7. Prohibited Conduct',
        body: [
          'Users agree not to: (a) engage in fraudulent activities, harassment, hate speech, or defamatory conduct; (b) reverse engineer, scrape, or probe vulnerabilities in the Influnet infrastructure; (c) attempt to circumvent platform escrow gates or take conversations off-platform to evade agreed terms; or (d) violate any applicable local, state, national, or international laws.',
        ],
      },
      {
        heading: '8. Termination & Suspension',
        body: [
          'We reserve the right to suspend or terminate accounts that breach these Terms, misrepresent social credentials, or fail stage-machine payment commitments. You may delete your account at any time through account settings, provided all active, funded collaboration commitments have reached formal completion or mutual cancellation.',
        ],
      },
      {
        heading: '9. Limitation of Liability & Governing Law',
        body: [
          'Influnet is provided on an "as-is" and "as-available" basis without warranties of any kind. To the maximum extent permitted by applicable law, our aggregate liability for claims arising out of your use of the Platform is strictly limited to the platform service fees collected in relation to the relevant project.',
          'These Terms are governed by and construed in accordance with the laws of India. Any disputes arising hereunder shall be subject to the exclusive jurisdiction of the competent courts in India.',
        ],
      },
    ],
  },

  privacy: {
    slug: 'privacy',
    title: 'Privacy Policy',
    summary: 'How Influnet collects, stores, protects, and handles your personal and professional profile information.',
    updated: 'January 2027',
    sections: [
      {
        heading: '1. Information We Collect',
        body: [
          'Influnet is owned and operated by Tecstellar Solutions LLP, India, which is the data controller for the personal information described in this policy.',
          'Account & Identity Data: When you register, we collect your name, email address, contact telephone number (for SMS/WhatsApp OTP verification), and account role (creator or brand representative). Passwords are encrypted using irreversible salted cryptographic hashes.',
          'Public Social Media Data: When creators connect their channels (such as Instagram, YouTube, X, Facebook), we ingest only public metrics: handle names, follower tallies, public post counts, engagement averages, and public media thumbnails.',
          'Commercial & Transactional Data: We record collaboration contracts, stage sign-offs, deliverables feedback, and transaction references. Financial details (credit/debit cards, UPI VPA, net banking credentials) are processed directly by our RBI-licensed payment aggregator (Razorpay) and never stored on Influnet servers.',
          'Business Verification Data: When a brand asks to be verified, it chooses what to send: a registration paper, a GST number, a website or social page, a photo of the shop or office, or one location pin of the shop or office, shared once by pressing a button. We never track location. Files are kept in private storage, only our review team can open them, each opening is logged, and they are deleted with the account.',
          'Device & Telemetry Data: IP addresses, browser types, session timestamps, and diagnostic logs collected to ensure security, enforce rate-limits, and prevent unauthorized scraping.',
          'Event Registration Data: When you register for an Influnet event (for example through influnet.io/join), we collect your name, phone number, and, if you choose to give them, your email address, city, and Instagram handle. We use these only to issue your entry pass, manage attendance, and contact you about that event.',
        ],
      },
      {
        heading: '2. Purpose & Legal Basis for Processing',
        body: [
          'We process your data to: (a) operate and maintain the platform marketplace; (b) facilitate instant notifications when brands send deal requests; (c) verify creator identity and prevent fraudulent accounts; (d) manage stage milestones, payment clearances, and GST invoice generation; (e) safeguard platform infrastructure from malicious attacks; (f) run and admit attendees to events you register for; and (g) measure how well our advertising performs.',
        ],
      },
      {
        heading: '3. Data Sharing & Third-Party Processors',
        body: [
          'Public Visibility: Creator profile metrics (handle, follower tier, niche, portfolio links, city) are displayed on your custom public influnet.io link and discovery search for prospective brand collaborations.',
          'Trusted Infrastructure Partners: We share minimal necessary data with vetted infrastructure partners: Microsoft Azure (cloud hosting & compute), Supabase (relational database & authentication), Razorpay (milestone payments & payouts), Stream (in-app messaging), and Resend (transactional notification emails).',
          'Advertising Measurement: Our event registration page (influnet.io/join) uses the Meta Pixel, provided by Meta Platforms (Facebook and Instagram), to measure which of our ads bring visitors and how many of them register. Meta receives that you viewed the page and whether you completed a registration, along with standard browser and device information and its own cookies, and may link this to your Meta account under Meta’s own privacy policy. We do not send Meta your name, phone number, email address, or any other details you type into the form.',
          'Website Analytics: Our website (influnet.io) uses Google Analytics, provided by Google LLC, to understand how visitors use the site, such as which pages are viewed and which links are followed into the Influnet app. Google Analytics sets its own cookies and receives standard browser and device information and an approximate location derived from your IP address (Google Analytics 4 does not store IP addresses). We have turned off Google’s advertising features: this data is not used for ad personalisation or shared with Google Ads. We do not send Google your name, email, phone number or anything you type into a form.',
          'No Data Brokering: We never sell, rent, or trade your personal or contact information to third-party data brokers or advertisers.',
        ],
      },
      {
        heading: '4. Security & Data Retention',
        body: [
          'We employ enterprise-grade security controls including Row-Level Security (RLS) policies, TLS 1.3 encryption in transit, AES-256 encryption at rest, and automated audit trails.',
          'Personal account information is retained for the active lifecycle of your account. Transaction and invoice records are preserved following account deactivation in compliance with applicable statutory taxation and auditing guidelines.',
        ],
      },
      {
        heading: '5. Your Rights & Account Control',
        body: [
          'You maintain full authority over your data. Through your dashboard, you can edit profile details, revoke linked social accounts, and adjust public visibility.',
          'You may request a complete export of your personal information or request permanent account deletion via your settings or by writing to support@influnet.io.',
        ],
      },
      {
        heading: '6. Cookies & Advertising Choices',
        body: [
          'We use cookies and similar browser storage that are necessary to keep you signed in, keep the platform secure, and remember your event pass on your device.',
          'On our event registration page only, the Meta Pixel sets advertising cookies as described in section 3. You can block them with your browser’s privacy settings or an ad blocker (registration still works) and control how Meta uses this activity in your Facebook or Instagram ad settings under “Ad preferences”.',
          'Across influnet.io, Google Analytics sets analytics cookies (_ga, _ga_*). You can opt out with Google’s browser add-on (tools.google.com/dlpage/gaoptout), your browser’s privacy settings, or an ad blocker. The site works the same without them.',
        ],
      },
      {
        heading: '7. Grievance Redressal Officer',
        body: [
          'In accordance with India’s Information Technology Act, 2000 and the Consumer Protection (E-Commerce) Rules, 2020, our appointed Grievance Officer can be contacted for data inquiries, regulatory notices, or privacy complaints at grievance@influnet.io. Inquiries are acknowledged within 48 hours and resolved within statutory timeframes.',
        ],
      },
    ],
  },

  refunds: {
    slug: 'refunds',
    title: 'Cancellation & Refund Policy',
    summary: 'Rules and procedures governing collaboration cancellations, escrow returns, and payment resolutions.',
    updated: 'September 2026',
    sections: [
      {
        heading: '1. Stage-Gated Milestone Framework',
        body: [
          'Influnet utilizes a milestone-gated project workflow to safeguard funds for both brands and creators. Payments for campaigns are held in stage escrow and released only upon bilateral confirmation of completed milestones.',
        ],
      },
      {
        heading: '2. Cancellation Prior to Work Commencement',
        body: [
          'Either party may mutually cancel a collaboration before formal agreement sign-off without financial penalty.',
          'If an advance payment has been funded into escrow and both parties agree to cancel prior to the creator initiating production or content drafting, the advance amount is returned to the brand’s original payment method, less any non-refundable banking/gateway processing fees.',
        ],
      },
      {
        heading: '3. Cancellation During Active Production',
        body: [
          'Once a project has moved into active production (e.g. script approval, shooting, initial drafts delivered), the advance payment compensates the creator for time and resources expended.',
          'If a dispute arises regarding deliverable quality or revised scopes, parties can submit a review request. Influnet evaluates the project history, agreed brief clauses, and draft revisions to mediate an equitable resolution or prorated adjustment.',
        ],
      },
      {
        heading: '4. Final Payment & Completion',
        body: [
          'Final milestone payments are authorized only when both the brand and creator explicitly sign off on completed deliverables. Once mutual sign-off is recorded, final milestone disbursements are non-reversible.',
        ],
      },
      {
        heading: '5. Processing & Timelines',
        body: [
          'Approved refunds are initiated within 48 hours of dispute resolution and processed back to the original source payment instrument (Card, UPI, or Net Banking) within 5 to 7 business days, depending on issuing banking institution protocols.',
        ],
      },
    ],
  },
};

const CONTACT: LegalDoc = {
  slug: 'contact',
  title: 'Contact',
  summary: 'How to reach a person.',
  updated: 'October 2026',
  sections: [
    {
      heading: 'Who runs Influnet',
      body: [
        'Influnet is owned and operated by Tecstellar Solutions LLP, India.',
        'Write to us at influnet@tecstellar.com.',
      ],
    },
    {
      heading: 'Support',
      body: [
        'support@influnet.io — for anything about your account, a project, or a payment, including a request to export or delete your data.',
        'You can also delete your account yourself from Settings in the app.',
      ],
    },
    {
      heading: 'Grievance officer',
      body: [
        'grievance@influnet.io — for data inquiries, regulatory notices, or privacy complaints, under India’s Information Technology Act, 2000 and the Consumer Protection (E-Commerce) Rules, 2020.',
        'Inquiries are acknowledged within 48 hours and resolved within statutory timeframes.',
      ],
    },
  ],
};

export const LEGAL_DOCS: LegalDoc[] = [PUBLISHED.terms, PUBLISHED.privacy, PUBLISHED.refunds, CONTACT];

export function getLegalDoc(slug: string): LegalDoc | undefined {
  return LEGAL_DOCS.find((d) => d.slug === slug);
}

/**
 * Every unfilled placeholder in a document.
 *
 * The page renders a loud, unmissable banner while this is non-empty, and
 * `robots` is set to noindex. A half-finished policy page that Google has
 * indexed is materially worse than a 404.
 */
export function unresolved(doc: LegalDoc): string[] {
  const found = new Set<string>();
  const scan = (text: string) => {
    for (const m of text.matchAll(/\[\[[^\]]+\]\]/g)) found.add(m[0]);
  };
  scan(doc.updated);
  for (const s of doc.sections) {
    scan(s.heading);
    s.body.forEach(scan);
  }
  return [...found];
}
