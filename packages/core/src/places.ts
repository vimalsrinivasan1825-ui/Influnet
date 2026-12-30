/**
 * Where a creator is based: which state a town is in, a guess from the words of an
 * Instagram bio, and what the app says about each place. Plain word matching, on the
 * phone; nothing is sent anywhere.
 */
import { INDIAN_CITIES, INDIAN_STATES } from './constants';

export type StateName = (typeof INDIAN_STATES)[number];
export interface Place {
  /** Empty when only the state is known. */
  city: string;
  state: StateName;
}

/** Every state's towns: all of INDIAN_CITIES, plus others creators often write. */
const TOWNS: Record<string, string> = {
  'Andhra Pradesh': 'Visakhapatnam,Vijayawada,Guntur,Nellore,Kurnool,Tirupati,Rajahmundry,Anantapur,Ongole,Eluru,Kadapa,Kakinada,Amaravati,Srikakulam,Vizianagaram,Chittoor',
  'Arunachal Pradesh': 'Itanagar,Tawang,Ziro',
  Assam: 'Guwahati,Dispur,Dibrugarh,Silchar,Jorhat,Tezpur',
  Bihar: 'Patna,Muzaffarpur,Bhagalpur,Gaya,Darbhanga,Purnia',
  Chhattisgarh: 'Raipur,Bhilai,Bilaspur,Durg,Jagdalpur',
  Goa: 'Goa,Panaji,Margao,Mapusa,Vasco da Gama',
  Gujarat: 'Ahmedabad,Surat,Vadodara,Rajkot,Bhavnagar,Jamnagar,Gandhinagar,Junagadh,Anand,Bhuj,Vapi',
  Haryana: 'Faridabad,Gurugram,Panipat,Karnal,Rohtak,Hisar,Sonipat,Ambala,Panchkula,Kurukshetra',
  'Himachal Pradesh': 'Shimla,Manali,Dharamshala,Kullu,Solan,Mandi',
  Jharkhand: 'Dhanbad,Ranchi,Jamshedpur,Bokaro,Deoghar,Hazaribagh',
  Karnataka: 'Bengaluru,Hubballi-Dharwad,Mysuru,Gulbarga,Mangaluru,Belagavi,Davanagere,Udupi,Shivamogga,Ballari,Tumakuru,Hassan,Hubballi,Dharwad,Coorg',
  Kerala: 'Thiruvananthapuram,Kochi,Kozhikode,Kannur,Kollam,Thrissur,Alappuzha,Palakkad,Malappuram,Kottayam,Munnar,Wayanad,Kasaragod,Pathanamthitta,Idukki,Ernakulam',
  'Madhya Pradesh': 'Indore,Bhopal,Jabalpur,Gwalior,Ujjain,Rewa,Satna,Sagar',
  Maharashtra: 'Mumbai,Pune,Nagpur,Thane,Nashik,Kalyan,Vasai-Virar,Aurangabad,Navi Mumbai,Solapur,Mira-Bhayandar,Bhiwandi,Amravati,Nanded,Kolhapur,Akola,Ulhasnagar,Sangli-Miraj,Satara,Sangli,Lonavala,Ahmednagar,Latur,Jalgaon',
  Manipur: 'Imphal',
  Meghalaya: 'Shillong,Cherrapunji,Tura',
  Mizoram: 'Aizawl,Lunglei',
  Nagaland: 'Kohima,Dimapur',
  Odisha: 'Bhubaneswar,Cuttack,Rourkela,Puri,Sambalpur,Berhampur',
  Punjab: 'Ludhiana,Amritsar,Jalandhar,Bathinda,Patiala,Mohali,Pathankot,Hoshiarpur',
  Rajasthan: 'Jaipur,Jodhpur,Kota,Bikaner,Ajmer,Udaipur,Bhilwara,Alwar,Sikar,Jaisalmer,Pushkar,Bharatpur',
  Sikkim: 'Gangtok,Pelling',
  'Tamil Nadu': 'Chennai,Coimbatore,Madurai,Tiruchirappalli,Salem,Thiruvottiyur,Erode,Vellore,Thoothukudi,Tirunelveli,Tiruppur,Thanjavur,Kanchipuram,Ooty,Kodaikanal,Nagercoil,Kanyakumari,Dindigul,Karur,Hosur,Pollachi,Karaikudi,Cuddalore,Kumbakonam,Namakkal,Sivakasi,Rameswaram',
  Telangana: 'Hyderabad,Warangal,Nizamabad,Karimnagar,Ramagundam,Secunderabad,Khammam',
  Tripura: 'Agartala',
  'Uttar Pradesh': 'Lucknow,Kanpur,Ghaziabad,Agra,Meerut,Varanasi,Allahabad,Bareilly,Moradabad,Aligarh,Saharanpur,Noida,Firozabad,Loni,Jhansi,Muzaffarnagar,Gorakhpur,Ayodhya,Mathura,Vrindavan',
  Uttarakhand: 'Dehradun,Haridwar,Rishikesh,Nainital,Mussoorie,Haldwani,Roorkee',
  'West Bengal': 'Kolkata,Howrah,Durgapur,Asansol,Siliguri,Maheshtala,Darjeeling,Kharagpur',
  Delhi: 'Delhi',
  'Jammu and Kashmir': 'Srinagar,Jammu,Gulmarg,Pahalgam',
  Ladakh: 'Leh,Kargil',
  Chandigarh: 'Chandigarh',
  Puducherry: 'Puducherry,Karaikal,Auroville',
};

/** Other ways to write a town, on purpose only ones that mean nothing else. */
const ALSO: Record<string, string> = {
  bangalore: 'Bengaluru', blr: 'Bengaluru', bombay: 'Mumbai', madras: 'Chennai', calcutta: 'Kolkata', mysore: 'Mysuru', mangalore: 'Mangaluru',
  belgaum: 'Belagavi', gurgaon: 'Gurugram', 'new delhi': 'Delhi', 'delhi ncr': 'Delhi', trichy: 'Tiruchirappalli', tiruchi: 'Tiruchirappalli',
  tuticorin: 'Thoothukudi', cochin: 'Kochi', trivandrum: 'Thiruvananthapuram', calicut: 'Kozhikode', alleppey: 'Alappuzha', trichur: 'Thrissur',
  vizag: 'Visakhapatnam', baroda: 'Vadodara', amdavad: 'Ahmedabad', prayagraj: 'Allahabad', banaras: 'Varanasi', benares: 'Varanasi', kashi: 'Varanasi',
  nasik: 'Nashik', pondicherry: 'Puducherry', pondy: 'Puducherry', simla: 'Shimla', cbe: 'Coimbatore', kovai: 'Coimbatore', nellai: 'Tirunelveli', tirupur: 'Tiruppur',
  tanjore: 'Thanjavur', hubli: 'Hubballi', shimoga: 'Shivamogga', bellary: 'Ballari', tumkur: 'Tumakuru', kodagu: 'Coorg', kalaburagi: 'Gulbarga',
  'chhatrapati sambhajinagar': 'Aurangabad', hyd: 'Hyderabad', bhubaneshwar: 'Bhubaneswar', dharamsala: 'Dharamshala', panjim: 'Panaji', gauhati: 'Guwahati',
};
const STATE_ALSO: Record<string, StateName> = {
  tamilnadu: 'Tamil Nadu', orissa: 'Odisha', uttaranchal: 'Uttarakhand', kashmir: 'Jammu and Kashmir', 'jammu & kashmir': 'Jammu and Kashmir', bengal: 'West Bengal', 'andhra': 'Andhra Pradesh',
};
/** Also an ordinary English or Hindi word, a name or a place abroad: a town only when the bio points at it. */
const DOUBTFUL = new Set(['anand', 'salem', 'sagar', 'mandi', 'satara', 'hassan', 'kota', 'loni', 'puri', 'durg', 'tura', 'gaya', 'leh', 'karur', 'jammu', 'ziro', 'kullu', 'solan', 'hyd', 'kashi', 'andhra']);

/** Lower case, and anything that is not a letter becomes one space. Bold and script letters become plain ones. */
const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}&]+/gu, ' ').trim();

const TOWN: Map<string, Place> = new Map();
for (const [state, towns] of Object.entries(TOWNS)) for (const city of towns.split(',')) TOWN.set(plain(city), { city, state });
for (const [word, city] of Object.entries(ALSO)) TOWN.set(word, TOWN.get(plain(city))!);
const STATE: Map<string, StateName> = new Map([...INDIAN_STATES.map((s): [string, StateName] => [plain(s), s]), ...Object.entries(STATE_ALSO)]);
/** Longest first, so "Navi Mumbai" is not read as Mumbai. */
const WORDS = [...new Set([...TOWN.keys(), ...STATE.keys()])].sort((a, b) => b.length - a.length);

/** The town and its state for a name written in full, whatever its spelling. */
export function placeOf(text: string): Place | null {
  const key = plain(text);
  const town = TOWN.get(key);
  if (town) return town;
  const state = STATE.get(key);
  return state ? { city: '', state } : null;
}

export interface TypedPlace extends Place {
  /** Written in full. False while it is still a guess. */
  exact: boolean;
}
/** What someone is typing: the town it starts, best known first. Null under two letters. */
export function placeWhileTyping(text: string): TypedPlace | null {
  const key = plain(text);
  if (key.length < 2) return null;
  const full = placeOf(text);
  if (full) return { ...full, exact: true };
  const known = INDIAN_CITIES.find((c) => plain(c).startsWith(key));
  const hit = known ? TOWN.get(plain(known)) : TOWN.get([...TOWN.keys()].find((w) => w.startsWith(key)) ?? '');
  if (hit) return { ...hit, exact: false };
  const state = [...STATE.keys()].find((w) => w.startsWith(key));
  return state ? { city: '', state: STATE.get(state)!, exact: false } : null;
}

/** Said just before a place someone lives in, or was only visiting. */
const LIVES = /(?:^| )(?:based (?:in|out of|at)|living in|lives in|live in|located in|location|from|namma|apna|amchi|city|📍)$/;
const AWAY = /(?:^| )(?:born in|born and raised in|next stop|now in|currently in|visited|visiting|trip to|travelling to|traveling to|flight to|love for|loves)$/;

/**
 * Where a bio says they are. The best-supported town wins: one after a pin or "based
 * in" beats one only mentioned, and the first beats the later. Two towns mentioned with
 * nothing to choose between them is no answer, because a wrong guess is worse than none.
 */
export function guessPlace(bio: string | null | undefined): Place | null {
  // Handles, links and addresses carry town names that say nothing about the person.
  // The {1,64} limits keep a very long bio with no spaces from being slow to read.
  const text = (bio ?? '').normalize('NFKC').replace(/https?:\/\/\S+|[^\s@]{1,64}@\S+|@[\w.]+|\b[\w-]{1,64}\.(?:com|in|co|org|net|me)\b\S*/gi, ' ; ');
  const found: { place: Place; score: number }[] = [];
  for (const raw of text.split(/[\n|•·;,/]+|\s[-–—]\s/)) {
    const line = raw.toLowerCase();
    let left = ` ${raw.replace(/📍|📌/gu, ' qpin ').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}&]+/gu, ' ')} `;
    const alone = left.replace(' qpin ', ' ').trim();
    for (const word of WORDS) {
      const at = left.indexOf(` ${word} `);
      if (at < 0) continue;
      const before = left.slice(0, at).trim();
      const pin = /(?:^| )qpin$/.test(before) || (/📍|📌/u.test(line) && !/ /.test(alone.replace(word, '').trim()));
      const pointed = pin || LIVES.test(before);
      left = `${left.slice(0, at)} ~ ${left.slice(at + word.length + 2)}`;
      if (AWAY.test(before) || (DOUBTFUL.has(word) && !pointed && alone !== word)) continue;
      const town = TOWN.get(word);
      found.push({ place: town ?? { city: '', state: STATE.get(word)! }, score: (pointed ? 4 : alone === word ? 3 : 1) + (town ? 0.5 : 0) });
    }
  }
  if (!found.length) return null;
  const best = Math.max(...found.map((f) => f.score));
  const top = found.filter((f) => f.score === best).map((f) => f.place);
  if (new Set(top.map((p) => p.city || p.state)).size > 1 && best < 3) return null;
  return top[0];
}

/** A line for the card after saving, and what the picture shows. */
interface PlaceArt { key: string; shows: string; line: string }
const art = (key: string, shows: string, line: string): PlaceArt => ({ key, shows, line });
export const STATE_ART: Record<string, PlaceArt> = {
  'Andhra Pradesh': art('tirupati', 'Tirumala Temple', 'Where the day starts with spice and filter coffee.'),
  'Arunachal Pradesh': art('tawang', 'Tawang Monastery', 'India sees its first sunrise from here.'),
  Assam: art('kamakhya', 'Kamakhya Temple', 'Tea gardens, a mighty river, and stories to match.'),
  Bihar: art('mahabodhi', 'Mahabodhi Temple', 'One quiet tree here changed the world.'),
  Chhattisgarh: art('chitrakote', 'Chitrakote Falls', 'Loud waterfalls, and work that gets heard.'),
  Goa: art('bomjesus', 'Basilica of Bom Jesus', 'Slow down, look good, post later.'),
  Gujarat: art('somnath', 'Somnath Temple', 'Good business and great snacks run in the family.'),
  Haryana: art('kurukshetra', 'The Kurukshetra chariot', 'Big heart, straight talk, no filter needed.'),
  'Himachal Pradesh': art('shimla', 'Christ Church, Shimla', 'Every window here is already a good shot.'),
  Jharkhand: art('deoghar', 'Baidyanath Temple', 'Forests, waterfalls, and hidden gems like you.'),
  Karnataka: art('vidhanasoudha', 'Vidhana Soudha', 'Silk, sandalwood, and a big idea every minute.'),
  Kerala: art('backwaters', 'The backwaters', 'Even the traffic here floats.'),
  'Madhya Pradesh': art('sanchi', 'The Great Stupa, Sanchi', 'The heart of India beats here.'),
  Maharashtra: art('gateway', 'Gateway of India', 'Big dreams arrive here every day.'),
  Manipur: art('kangla', 'Kangla Gate', 'A land of jewels, dance and polo.'),
  Meghalaya: art('rootbridge', 'Living root bridge', 'Here even the bridges are alive.'),
  Mizoram: art('solomon', "Solomon's Temple", 'Hills that sing, and people who sing along.'),
  Nagaland: art('morung', 'Naga Morung', 'Every festival here is a front page.'),
  Odisha: art('konark', 'Konark Sun Temple', 'They carved time itself in stone here.'),
  Punjab: art('goldentemple', 'Golden Temple', 'Nobody leaves hungry, and nobody dances alone.'),
  Rajasthan: art('hawamahal', 'Hawa Mahal', 'Colour is a way of life here.'),
  Sikkim: art('rumtek', 'Rumtek Monastery', 'Small state, very tall views.'),
  'Tamil Nadu': art('chennaicentral', 'Chennai Central', 'Vanakkam. Every good story has a platform.'),
  Telangana: art('charminar', 'Charminar', 'Come for the biryani, stay for the stories.'),
  Tripura: art('neermahal', 'Neermahal', 'They put a palace on a lake here.'),
  'Uttar Pradesh': art('tajmahal', 'Taj Mahal', 'Home of the most photographed love story.'),
  Uttarakhand: art('kedarnath', 'Kedarnath Temple', 'Closer to the clouds, clearer in the head.'),
  'West Bengal': art('howrah', 'Howrah Bridge', 'Art, adda, and one more cup of tea.'),
  Delhi: art('indiagate', 'India Gate', 'Dilwalon ki Dilli. The heart goes first.'),
  'Jammu and Kashmir': art('dallake', 'Dal Lake houseboat', 'The view here needs no filter.'),
  Ladakh: art('thiksey', 'Thiksey Monastery', 'Thin air, big sky, bigger stories.'),
  Chandigarh: art('openhand', 'Open Hand Monument', 'Open hand, open roads, open mind.'),
  Puducherry: art('frenchhouse', 'The French Quarter', 'Give time a break. Then make a reel of it.'),
};
/** Towns with a picture or a line of their own; every other town takes its state's. */
const CITY_ART: Record<string, PlaceArt> = {
  Madurai: art('meenakshi', 'Meenakshi Temple', 'The city that never sleeps, and never stops cooking.'),
  Mysuru: art('mysorepalace', 'Mysore Palace', 'A palace full of lights, and now one more star.'),
  Kochi: art('fishingnets', 'Chinese fishing nets', 'Casting a wide net for centuries.'),
  Mumbai: art('gateway', 'Gateway of India', 'The city of dreams has room for yours.'),
  Bengaluru: art('vidhanasoudha', 'Vidhana Soudha', 'Stuck in traffic, full of ideas.'),
  Agra: art('tajmahal', 'Taj Mahal', 'You live next to a wonder. Act like it.'),
  Jaipur: art('hawamahal', 'Hawa Mahal', '953 windows, and brands are looking in.'),
};
export const placeArt = (p: { city?: string; state: string }): PlaceArt => CITY_ART[p.city ?? ''] ?? STATE_ART[p.state] ?? STATE_ART.Delhi;
/** Left to right on the moving strip: north to south, so neighbours sit together. */
export const PLACE_ORDER: StateName[] = [
  'Ladakh', 'Jammu and Kashmir', 'Himachal Pradesh', 'Punjab', 'Chandigarh', 'Haryana', 'Delhi', 'Uttarakhand', 'Uttar Pradesh', 'Rajasthan', 'Gujarat',
  'Madhya Pradesh', 'Chhattisgarh', 'Bihar', 'Jharkhand', 'West Bengal', 'Sikkim', 'Assam', 'Arunachal Pradesh', 'Nagaland', 'Manipur', 'Mizoram', 'Tripura', 'Meghalaya',
  'Odisha', 'Maharashtra', 'Goa', 'Telangana', 'Andhra Pradesh', 'Karnataka', 'Tamil Nadu', 'Puducherry', 'Kerala',
];
