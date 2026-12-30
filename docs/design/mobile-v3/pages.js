// Written by scripts/prototype-pages.mjs. New ideas, not in the app yet; shown before the captured flows.
window.FLOWS.unshift(...[
 {
  "id": "new-folio",
  "name": "New: portfolio website",
  "role": "creator",
  "section": "page",
  "idea": true,
  "screens": [
   {
    "id": "new-folio",
    "title": "Arjun, scroll it",
    "path": "/{username}",
    "why": "It only needs the profile photo. The photo is one side of a coin. Scroll, and the coin flips over to show the level badge. Then badges, followers, star ratings, work, reels, links and rates. Drag the coin to spin it."
   },
   {
    "id": "new-folio-laptop",
    "title": "The same page on a laptop",
    "path": "/{username}",
    "why": "One page for every screen size. This is what a brand sees at a desk.",
    "wide": true
   },
   {
    "id": "new-folio-meera",
    "title": "A small creator, 14K followers",
    "path": "/{username}",
    "why": "The colours come from the level badge, so this page is teal where Arjun is red and gold. A new creator with three badges and one rating still gets a full show, with no empty boxes."
   },
   {
    "id": "new-folio-letter",
    "title": "No photo at all",
    "path": "/{username}",
    "why": "If Instagram gives us no photo, the coin carries the first letter of the name."
   },
   {
    "id": "new-folio-links",
    "title": "Links, for the Instagram bio",
    "path": "/{username}/links",
    "why": "Followers who tap the link in the bio want the links, not the whole show. So the links also have their own short address. 10 links are free, more needs Pro."
   },
   {
    "id": "new-folio-cut",
    "title": "Extra: with a cut-out photo",
    "path": "/{username}",
    "why": "The opening you saw first. It needs a large photo with the background removed, so it is an extra for creators who have one."
   }
  ]
 },
 {
  "id": "new-ideas",
  "name": "New: two other ideas",
  "role": "creator",
  "section": "page",
  "idea": true,
  "screens": [
   {
    "id": "new-gallery",
    "title": "Gallery, walk through it",
    "path": "/{username}",
    "why": "Scroll down and you walk sideways through a gallery. A frame makes any photo look good, even a small profile photo."
   },
   {
    "id": "new-gallery-laptop",
    "title": "Gallery on a laptop",
    "path": "/{username}",
    "why": "The same walk on a wide screen.",
    "wide": true
   },
   {
    "id": "new-story",
    "title": "Story, it plays by itself",
    "path": "/{username}",
    "why": "Plays like Instagram stories. Tap the right side for next and the left side to go back. Hold to pause."
   },
   {
    "id": "new-story-laptop",
    "title": "Story on a laptop",
    "path": "/{username}",
    "why": "The arrow keys work too.",
    "wide": true
   }
  ]
 },
 {
  "id": "new-page",
  "name": "New: public page",
  "role": "creator",
  "section": "page",
  "idea": true,
  "screens": [
   {
    "id": "new-page-studio",
    "title": "Studio, the free page",
    "path": "/{username}",
    "why": "Order: who, proof, numbers, brand work, reels, audience, reviews, rates. Badges sit straight under the name because a brand decides on trust first."
   },
   {
    "id": "new-page-links",
    "title": "The Links tab",
    "path": "/{username}/links",
    "why": "Brands read Work, followers use Links. One address, two tabs, and /links opens this tab directly for an Instagram bio."
   },
   {
    "id": "new-page-work",
    "title": "One project up close",
    "path": "/{username}/work/{id}",
    "why": "A brand wants to see what was asked, what was made and what it did. Views from Influnet projects are read from the post, not typed in."
   },
   {
    "id": "new-page-cover",
    "title": "Cover, free",
    "path": "/{username}",
    "why": "A magazine front page. Second free choice, so nobody is stuck with one look."
   },
   {
    "id": "new-page-bento",
    "title": "Bento, 40 stars",
    "path": "/{username}",
    "why": "Blocks of colour. Good for comedy, tech and food."
   },
   {
    "id": "new-page-night",
    "title": "Night, 80 stars",
    "path": "/{username}",
    "why": "Dark and cinematic, with work you swipe through. Good for film, music and fitness."
   },
   {
    "id": "new-page-post",
    "title": "Postcard, 120 stars",
    "path": "/{username}",
    "why": "A travel wall. The place under the photo and the stamp come from the creator city."
   },
   {
    "id": "new-page-laptop",
    "title": "Studio on a laptop",
    "path": "/{username}",
    "why": "Many brands open this at a desk. The person stays on the left while the work scrolls.",
    "wide": true
   }
  ]
 },
 {
  "id": "new-build",
  "name": "New: build your page",
  "role": "creator",
  "section": "page",
  "idea": true,
  "screens": [
   {
    "id": "new-build-ready",
    "title": "What to do before a campaign",
    "path": "/page",
    "why": "Gives a creator something useful to do while business approvals are slow. Each step also makes the page better for the brand."
   },
   {
    "id": "new-build-sections",
    "title": "Edit section by section",
    "path": "/page/sections",
    "why": "Today the order is fixed. This adds order and on/off, and keeps the designs per section that already exist."
   },
   {
    "id": "new-build-work",
    "title": "Add a past project",
    "path": "/portfolio/add",
    "why": "Builds on the existing Add past work screen with the brief, what was made and the result. Free plan still holds 5 pieces."
   },
   {
    "id": "new-build-proof",
    "title": "Ask the brand to confirm",
    "path": "/portfolio/confirm",
    "why": "Three honest labels: Done on Influnet, Confirmed by the brand, Added by the creator. It also brings new businesses in."
   }
  ]
 },
 {
  "id": "new-links",
  "name": "New: links",
  "role": "creator",
  "section": "page",
  "idea": true,
  "screens": [
   {
    "id": "new-link-empty",
    "title": "No links yet",
    "path": "/links",
    "why": "Replaces a separate link page. The address is the one creators already paste in their bio to verify."
   },
   {
    "id": "new-link-add",
    "title": "Paste a link",
    "path": "/links/add",
    "why": "Two sample links: one page has a picture, the other does not."
   },
   {
    "id": "new-link-found",
    "title": "The page has a picture",
    "path": "/links/add",
    "why": "The card above is exactly what followers will see."
   },
   {
    "id": "new-link-plain",
    "title": "The page has no picture",
    "path": "/links/add",
    "why": "No grey placeholder box: a words-only card is its own design."
   },
   {
    "id": "new-link-list",
    "title": "Your links",
    "path": "/links",
    "why": "Taps per link tell the creator what works, and give a brand proof when a code or shop is theirs."
   },
   {
    "id": "new-link-full",
    "title": "Ten links used",
    "path": "/links",
    "why": "Hidden links do not count towards 10. If Pro ends, extra links are hidden and never deleted."
   }
  ]
 },
 {
  "id": "new-trust",
  "name": "New: is this brand real?",
  "role": "creator",
  "idea": true,
  "screens": [
   {
    "id": "new-trust-request",
    "title": "Request from a checked business",
    "path": "/requests/{id}",
    "why": "The answer to \"is this brand real?\" sits on the request itself, not on another page."
   },
   {
    "id": "new-trust-wait",
    "title": "Request from an unchecked one",
    "path": "/requests/{id}",
    "why": "Keeps today's rule: a business waiting for review can send a request. This makes the wait visible and says what to be careful about."
   },
   {
    "id": "new-trust-brand",
    "title": "What we checked",
    "path": "/business/{id}",
    "why": "Shows what was checked and when, never the GST number, the full address or the phone."
   }
  ]
 },
 {
  "id": "new-check",
  "name": "New: get your business checked",
  "role": "brand",
  "idea": true,
  "screens": [
   {
    "id": "new-check-start",
    "title": "Start",
    "path": "/verification",
    "why": "Replaces a silent wait after sign-up. The four checks are listed before anything is asked. The email check already exists in the app: tap that row."
   },
   {
    "id": "new-check-gst",
    "title": "1 · GST number",
    "path": "/verification/gst",
    "why": "Today GST is optional and only its format is checked. The look-up needs a paid GST service."
   },
   {
    "id": "new-check-found",
    "title": "1 · Is this you?",
    "path": "/verification/gst",
    "why": "Nothing to type. A name that does not match, or a cancelled GST, goes to a person and is not refused on its own."
   },
   {
    "id": "new-check-nogst",
    "title": "1 · No GST",
    "path": "/verification/papers",
    "why": "Without this route, real small brands would be locked out."
   },
   {
    "id": "new-check-place",
    "title": "2 · Your place",
    "path": "/verification/place",
    "why": "The photo is what stops someone using another company's GST number."
   },
   {
    "id": "new-check-call",
    "title": "3 · Pick a call time",
    "path": "/verification/call",
    "why": "A chosen time means fewer missed calls for the team and less waiting for the brand."
   },
   {
    "id": "new-check-wait",
    "title": "While you wait",
    "path": "/verification",
    "why": "Matches today's rules: requests are allowed while waiting, publishing a campaign is not."
   },
   {
    "id": "new-check-fix",
    "title": "Something needs fixing",
    "path": "/verification",
    "why": "A reason and one button, instead of a plain rejection."
   },
   {
    "id": "new-check-done",
    "title": "Checked",
    "path": "/verification",
    "why": "The tick is purple for businesses and blue for creators, so the two are never confused."
   },
   {
    "id": "new-check-admin",
    "title": "What our team sees",
    "path": "/dashboard/admin/approvals",
    "why": "Everything for the call in one place. Approve should stay off until the GST, place and call are each marked, and every decision is kept in the audit log.",
    "wide": true
   }
  ]
 }
]);
