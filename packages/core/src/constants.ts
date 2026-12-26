/**
 * The kinds of work a creator takes on. Closed list: mirrored by a CHECK in
 * migration 206, so change both together.
 */
export const WORK_CATEGORIES = [
  'Brands',
  'Movies',
  'TV Serials',
  'Short Films',
  'Web Series',
  'Music & Albums',
  'Advertisements',
  'YouTube',
  'Social Media',
  'Events',
] as const;

export type WorkCategory = (typeof WORK_CATEGORIES)[number];

export const NICHES = [
  'Fashion & Beauty',
  'Tech & Gadgets',
  'Food & Cooking',
  'Travel',
  'Fitness & Health',
  'Gaming',
  'Finance',
  'Lifestyle',
  'Education',
  'Entertainment',
  'Sports',
  'Parenting',
  'Home Decor',
  'Art & Design',
  'Music',
  'Comedy',
  'Business',
  'Environment',
];

export const LANGUAGES = [
  'English',
  'Hindi',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Marathi',
  'Bengali',
  'Gujarati',
  'Punjabi',
];

export const COLLAB_TYPES = ['Reel', 'Story', 'Post', 'YouTube Video', 'Event Appearance'];

/** What creators picked at signup before a single starting price replaced it. `from` is that tier's lower end. */
export const PRICE_TIERS = [
  { value: 'entry', label: 'Entry', range: '₹1K – ₹5K', from: 1_000 },
  { value: 'standard', label: 'Standard', range: '₹5K – ₹10K', from: 5_000 },
  { value: 'premium', label: 'Premium', range: '₹10K – ₹25K', from: 10_000 },
  { value: 'pro', label: 'Pro', range: '₹25K+', from: 25_000 },
];

/** Digits typed into a price box → rupees, or null when there is no usable price. */
export function parseStartingPrice(text: string): number | null {
  const n = Number(text.replace(/[^0-9]/g, ''));
  return n >= 1 && n <= 100_000_000 ? n : null;
}

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Chandigarh', 'Puducherry',
];

/**
 * Suggestion list for the free-text city field on signup/settings, not an
 * exhaustive gazetteer — the field stays free text so anyone in a town not
 * listed here can still type it. Ordered roughly by population so the
 * biggest, most-likely-to-match cities show first when a prefix matches many.
 */
export const INDIAN_CITIES = [
  'Mumbai', 'Delhi', 'Bengaluru', 'Hyderabad', 'Ahmedabad', 'Chennai',
  'Kolkata', 'Surat', 'Pune', 'Jaipur', 'Lucknow', 'Kanpur', 'Nagpur',
  'Indore', 'Thane', 'Bhopal', 'Visakhapatnam', 'Patna', 'Vadodara',
  'Ghaziabad', 'Ludhiana', 'Agra', 'Nashik', 'Faridabad', 'Meerut',
  'Rajkot', 'Kalyan', 'Vasai-Virar', 'Varanasi', 'Srinagar', 'Aurangabad',
  'Dhanbad', 'Amritsar', 'Navi Mumbai', 'Allahabad', 'Ranchi', 'Howrah',
  'Coimbatore', 'Jabalpur', 'Gwalior', 'Vijayawada', 'Jodhpur', 'Madurai',
  'Raipur', 'Kota', 'Guwahati', 'Chandigarh', 'Thiruvananthapuram',
  'Solapur', 'Hubballi-Dharwad', 'Bareilly', 'Moradabad', 'Mysuru',
  'Gurugram', 'Aligarh', 'Jalandhar', 'Tiruchirappalli', 'Bhubaneswar',
  'Salem', 'Warangal', 'Mira-Bhayandar', 'Thiruvottiyur', 'Bhiwandi',
  'Saharanpur', 'Guntur', 'Amravati', 'Bikaner', 'Noida', 'Jamshedpur',
  'Bhilai', 'Cuttack', 'Firozabad', 'Kochi', 'Nellore', 'Bhavnagar',
  'Dehradun', 'Durgapur', 'Asansol', 'Rourkela', 'Nanded', 'Kolhapur',
  'Ajmer', 'Akola', 'Gulbarga', 'Jamnagar', 'Ujjain', 'Loni', 'Siliguri',
  'Jhansi', 'Ulhasnagar', 'Jammu', 'Sangli-Miraj', 'Mangaluru', 'Erode',
  'Belagavi', 'Kurnool', 'Udaipur', 'Maheshtala', 'Davanagere', 'Kozhikode',
  'Tirupati', 'Panipat', 'Karnal', 'Rohtak', 'Shimla', 'Puducherry',
  'Gandhinagar', 'Goa', 'Panaji', 'Imphal', 'Shillong', 'Aizawl',
  'Kohima', 'Itanagar', 'Gangtok', 'Agartala', 'Dispur', 'Vellore',
  'Thoothukudi', 'Rajahmundry', 'Bokaro', 'Muzaffarpur', 'Bhagalpur',
  'Gaya', 'Muzaffarnagar', 'Bathinda', 'Patiala', 'Rewa', 'Satna',
  'Sagar', 'Bhilwara', 'Alwar', 'Sikar', 'Anantapur', 'Nizamabad',
  'Karimnagar', 'Ramagundam', 'Ongole', 'Eluru', 'Kadapa', 'Kakinada',
  'Kannur', 'Kollam', 'Thrissur', 'Alappuzha', 'Palakkad', 'Malappuram',
];

export const INDUSTRIES = [
  'Fashion & Apparel', 'Beauty & Personal Care', 'Food & Beverage', 'Technology',
  'Healthcare & Wellness', 'Finance', 'Education', 'Travel & Hospitality',
  'Home & Lifestyle', 'Automotive', 'Entertainment & Media', 'Sports & Fitness',
  'Real Estate', 'Other',
];

export const BUSINESS_TYPES = [
  'Startup', 'SME', 'Enterprise', 'Agency', 'D2C Brand', 'E-commerce',
  'NGO / Non-profit', 'Freelancer / Solo', 'Other',
];

export const BUDGET_RANGES = [
  'Under ₹25K/month', '₹25K – ₹50K', '₹50K – ₹1L', '₹1L – ₹5L', '₹5L – ₹10L', '₹10L+', 'Other',
];

/**
 * The one support mailbox. influnet.io has a mail server; influnet.in does NOT
 * (no MX record), so mail to an @influnet.in address bounces. Import this,
 * never type the address.
 */
export const SUPPORT_EMAIL = 'support@influnet.io';

/**
 * Version of the Terms of Service + Privacy Policy a person accepted at signup.
 * Stored beside the acceptance time (signup_consents, migration 162) so we can
 * always say WHICH text someone agreed to. Bump it whenever the legal text
 * changes materially; existing accounts keep the version they accepted.
 * '2026-09' is the landing site's published text (influnet.io/terms,
 * "Updated September 2026"), adopted for the app in October 2026. Earlier
 * signups recorded '2026-09-draft-1', the placeholder draft.
 */
export const TERMS_VERSION = '2026-09';

/** The minimum age to hold an account. The Terms say 18+, and signup now enforces it. */
export const MINIMUM_AGE = 18;
