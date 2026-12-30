import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guessPlace, INDIAN_CITIES, INDIAN_STATES, PLACE_ORDER, placeArt, placeOf, placeWhileTyping, STATE_ART } from '@influnet/core';

const city = (bio: string) => { const p = guessPlace(bio); return p ? p.city || p.state : null; };

describe('places', () => {
  it('knows the state of every city we suggest, and has a picture for every state', () => {
    expect(INDIAN_CITIES.filter((c) => !placeOf(c)?.city)).toEqual([]);
    expect(INDIAN_STATES.filter((s) => !STATE_ART[s])).toEqual([]);
    expect([...PLACE_ORDER].sort()).toEqual([...INDIAN_STATES].sort());
  });

  it.each([
    ['📍 Chennai | Food & travel', 'Chennai'],
    ['Fashion • Lifestyle\n📍Bangalore', 'Bengaluru'],
    ['Based in Mumbai. Love for Goa', 'Mumbai'],
    ['Food blogger from Trichy', 'Tiruchirappalli'],
    ['𝗛𝘆𝗱𝗲𝗿𝗮𝗯𝗮𝗱 | dancer', 'Hyderabad'],
    ['Navi Mumbai 🌊', 'Navi Mumbai'],
    ['Kerala | Reels', 'Kerala'],
    ['Tamilnadu 💛', 'Tamil Nadu'],
    ['Chennai to the world. Actor', 'Chennai'],
    ['Delhi NCR | Model', 'Delhi'],
    ['📍Salem', 'Salem'],
    ['Madurai, Tamil Nadu', 'Madurai'],
  ])('%s', (bio, want) => expect(city(bio)).toBe(want));

  it.each([
    [''], ['Just a guy who loves dogs'], ['Mail: hello@chennai.com'], ['Work with @delhi.foodie'], ['www.mumbaieats.in'],
    ['Anand Kumar. Actor'], ['Dil ka sagar'], ['Trips to Delhi and Mumbai and Kochi'], ['Visited Goa'], ['Punekar at heart'],
  ])('says nothing for: %s', (bio) => expect(guessPlace(bio)).toBeNull());

  it('follows what is being typed', () => {
    expect(placeWhileTyping('c')).toBeNull();
    expect(placeWhileTyping('chen')).toMatchObject({ city: 'Chennai', state: 'Tamil Nadu', exact: false });
    expect(placeWhileTyping('Chennai ')).toMatchObject({ city: 'Chennai', exact: true });
    expect(placeWhileTyping('bangalore')).toMatchObject({ city: 'Bengaluru', exact: true });
    expect(placeWhileTyping('qwerty')).toBeNull();
    expect(placeArt({ city: 'Madurai', state: 'Tamil Nadu' }).key).toBe('meenakshi');
    expect(placeArt({ city: 'Erode', state: 'Tamil Nadu' }).key).toBe('chennaicentral');
  });
});

it('has a picture in the app for every place, and no spare ones', () => {
  const file = readFileSync(join(__dirname, '../../../mobile/lib/place-art.ts'), 'utf8');
  const have = new Set([...file.matchAll(/^ {2}(\w+): require/gm)].map((m) => m[1]));
  const used = new Set([
    ...Object.entries(STATE_ART).map(([state]) => placeArt({ city: '', state }).key),
    ...INDIAN_CITIES.map((city) => placeOf(city)).filter((p) => p != null).map((p) => placeArt(p).key),
  ]);
  expect([...used].filter((k) => !have.has(k))).toEqual([]);
  expect([...have].filter((k) => !used.has(k))).toEqual([]);
});
