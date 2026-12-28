// One source of truth for the app's address — see components/site/links.ts
// for why it is staging.
export { APP_URL } from "@/components/site/links";
import { APP_URL } from "@/components/site/links";

export const links = {
  login: `${APP_URL}/login`,
  signup: `${APP_URL}/signup`,
  signupBusiness: `${APP_URL}/signup/business`,
  signupInfluencer: `${APP_URL}/signup/influencer`,
};

/** This site's own address, for the sitemap, canonical links and share previews. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://influnet.io").replace(/\/+$/, "");
