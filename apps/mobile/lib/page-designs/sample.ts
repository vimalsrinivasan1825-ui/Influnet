/** The two made-up creators the designs were drawn with. `im` keys are pictures in docs/design/mobile-v3/img. */
import type { DesignPerson } from '@influnet/core/page-designs';

const ARJUN_JOBS: DesignPerson['jobs'] = [
  ['cv2', 'Brewlane Coffee', 'Seven mornings, one cold brew', [['41L', 'views'], ['38K', 'saves'], ['9,200', 'link taps']], 'done'],
  ['cv4', 'Tonewave Audio', 'Earbuds on a noisy mountain bus', [['26L', 'views'], ['21K', 'saves']], 'done'],
  ['cv3', 'Strideon Shoes', 'Dehradun on foot in 24 hours', [['19L', 'views'], ['12K', 'saves']], 'yes'],
  ['cv5', 'Chaatwala Co.', 'Rating every pani puri on one street', [['33L', 'views'], ['44K', 'shares']], 'self'],
];

export const SAMPLE: { arjun: DesignPerson; meera: DesignPerson } = {
  arjun: {
    first: 'Arjun', last: 'Nair', at: 'arjunnair', dp: 'arjun-dp', line: 'I film family travel and everyday stories from the hills of Dehradun.', city: 'Dehradun', reply: 'within 5 hours',
    hot: '#E8351A', dk: '#170504', glow: '#FFC866', level: 10, key: 'goat', name: 'GOAT', cap: 'The highest level on Influnet', range: '50L followers and more',
    badges: ['verified', 'top_rated', 'fast_replier', 'everywhere', 'portfolio_pro', 'first_collab'],
    score: '4.9', ratings: 23, bars: [['5 stars', 21], ['4 stars', 2], ['3 or fewer', 0]],
    said: [['cv4', 'Tonewave Audio', 5, 'Clear about dates from the first message. The bus idea was his.'], ['cv3', 'Strideon Shoes', 5, 'Sent us three cuts and told us which one he would pick.'], ['cv5', 'Chaatwala Co.', 4, 'One day late, but he told us before we had to ask.'], ['cv1', 'Petalwork', 5, 'His audience asked real questions, and he answered them.']],
    quote: 'He sent the first cut two days early, and it was the one we used.', by: ['cv2', 'Brewlane Coffee', 'Rated 5 out of 5', 5],
    short: '1.2Cr', total: '1,20,00,000', totalSay: 'people follow Arjun', lines: [['instagram', 'Instagram', '84L'], ['youtube', 'YouTube', '36L'], ['', 'Engagement', '4.8%']], asof: '28 Dec 2026',
    ages: [['18 to 24', 46], ['25 to 34', 33], ['35 and up', 21]], places: 'Delhi, Dehradun and Lucknow',
    jobs: ARJUN_JOBS, reels: [['cv6', '14L views'], ['cv1', '8.6L views'], ['rl2', '11L views'], ['cv5', '33L views'], ['cv3', '19L views']],
    socials: ['instagram', 'youtube', 'facebook', 'x'],
    links: [['rl2', 'The hill café guide', '31 places I go back to, with a map', 1], ['cv4', 'My earbuds', 'tonewave.example'], ['cv3', 'Walking shoes', 'strideon.example'], ['cv2', 'Cold brew, 15% off', 'Use ARJUN15 at checkout', 2], ['', 'Join the Sunday letter', 'One story from the hills each week. Free, and easy to leave.', 2], ['', 'Print shop', 'Twelve paintings of Dehradun, posted from home.', 2]],
    rates: [['Story', '₹25,000'], ['Reel', '₹90,000'], ['YouTube video', '₹2,40,000']],
  },
  meera: {
    first: 'Meera', last: 'Iyer', at: 'meeraiyer', dp: 'meera-dp', line: 'I try skincare for a month before I say a word about it.', city: 'Chennai', reply: 'within 1 hour',
    hot: '#0F7F75', dk: '#03110F', glow: '#9FF5E6', level: 2, key: 'on_the_radar', name: 'On the Radar', cap: 'Brands are starting to notice', range: '10K to 25K followers',
    badges: ['verified', 'fast_replier', 'first_collab'], score: '5.0', ratings: 1, bars: [], said: [],
    quote: 'She told us what she did not like first. Then she sold more than anyone.', by: ['cv1', 'Petalwork', 'Rated 5 out of 5', 5],
    short: '14.2K', total: '14,280', totalSay: 'people follow Meera', lines: [['instagram', 'Instagram', '14.2K'], ['', 'Engagement', '7.9%']], asof: '28 Dec 2026', ages: [], places: '',
    jobs: [['cv1', 'Petalwork', 'Thirty days with one serum', [['62K', 'views'], ['3,100', 'saves']], 'done'], ['cv6', 'Aarna Jewels', 'My mother picks my earrings', [['48K', 'views'], ['1,900', 'saves']], 'self']],
    reels: [['cv6', '48K views'], ['cv1', '62K views'], ['rl2', '21K views']], socials: ['instagram'],
    links: [['cv1', 'The serum I finished', 'petalwork.example', 1], ['cv6', 'Earrings from this week', 'aarnajewels.example', 2], ['', 'Ask me about your skin', 'I answer ten questions every Friday.', 2]],
    rates: [['Story', '₹2,500'], ['Reel', '₹9,000']],
  },
};

/** The same person with real picture addresses. `at` turns 'cv2' or 'arjun-dp' into one. */
export function samplePerson(who: keyof typeof SAMPLE, at: (key: string) => string): DesignPerson {
  const p = SAMPLE[who];
  const im = (k: string) => (k ? at(k) : '');
  return {
    ...p, dp: im(p.dp), said: p.said.map(([i, ...r]) => [im(i), ...r]), by: p.by && [im(p.by[0]), p.by[1], p.by[2], p.by[3]],
    jobs: p.jobs.map(([i, ...r]) => [im(i), ...r]), reels: p.reels.map(([i, v]) => [im(i), v]), links: p.links.map(([i, ...r]) => [im(i), ...r] as DesignPerson['links'][number]),
  };
}
