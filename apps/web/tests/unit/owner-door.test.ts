import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openOptions, openWith, register, registerOptions } from '@/lib/owner-door';

/**
 * A Mac made of software: a real P-256 key, real signatures, checked by the real
 * library. What matters is who is refused: a key that syncs, another computer, an
 * answer used twice, an answer collected by another website.
 */
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest();
const b64 = (b: Buffer) => b.toString('base64url');
const bytes = (b: Buffer) => Buffer.concat([b.length < 24 ? Buffer.from([0x40 + b.length]) : b.length < 256 ? Buffer.from([0x58, b.length]) : Buffer.from([0x59, b.length >> 8, b.length & 255]), b]);
const text = (s: string) => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);

class Mac {
  id = randomBytes(32);
  key: { publicKey: KeyObject; privateKey: KeyObject } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  constructor(private flags = 0, private origin = 'https://dev.influnet.io') {}
  private data(type: string, challenge: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }
  // 0x01 present, 0x04 fingerprint checked, 0x08 can sync, 0x10 is synced, 0x40 carries a key
  private auth(flags: number) {
    return Buffer.concat([sha('influnet.io'), Buffer.from([flags | this.flags]), Buffer.alloc(4)]);
  }
  register(challenge: string, uv = 0x04) {
    const jwk = this.key.publicKey.export({ format: 'jwk' });
    const cose = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]), bytes(Buffer.from(jwk.x!, 'base64url')), Buffer.from([0x22]), bytes(Buffer.from(jwk.y!, 'base64url'))]);
    const authData = Buffer.concat([this.auth(0x41 | uv), Buffer.alloc(16), Buffer.from([0, 32]), this.id, cose]);
    const attestation = Buffer.concat([Buffer.from([0xa3]), text('fmt'), text('none'), text('attStmt'), Buffer.from([0xa0]), text('authData'), bytes(authData)]);
    return { id: b64(this.id), rawId: b64(this.id), type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
      response: { clientDataJSON: b64(this.data('webauthn.create', challenge)), attestationObject: b64(attestation), transports: ['internal'] } } as never;
  }
  open(challenge: string, uv = 0x04, id = this.id) {
    const client = this.data('webauthn.get', challenge);
    const authData = this.auth(0x01 | uv);
    return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: b64(client), authenticatorData: b64(authData), signature: b64(sign('sha256', Buffer.concat([authData, sha(client)]), this.key.privateKey)) } } as never;
  }
}

const KEYS: Record<string, string> = { owner_devices: 'user_id', owner_unlocks: 'session_id', owner_challenges: 'session_id' };
function database() {
  const tables: Record<string, any[]> = { owner_devices: [], owner_unlocks: [], owner_challenges: [] };
  const from = (t: string) => {
    const where: [string, unknown][] = [];
    let act: () => any = () => tables[t].filter(hit);
    const hit = (r: any) => where.every(([k, v]) => r[k] === v);
    const q: any = {
      select: () => q,
      eq: (k: string, v: unknown) => (where.push([k, v]), q),
      delete: () => ((act = () => { const gone = tables[t].filter(hit); tables[t] = tables[t].filter((r) => !hit(r)); return gone; }), q),
      update: (v: any) => ((act = () => tables[t].filter(hit).map((r) => Object.assign(r, v))), q),
      maybeSingle: async () => ({ data: act()[0] ?? null, error: null }),
      then: (ok: any, no: any) => Promise.resolve({ data: act(), error: null }).then(ok, no),
    };
    q.insert = async (v: any) => tables[t].some((r) => r[KEYS[t]] === v[KEYS[t]]) ? { error: { code: '23505' } } : (tables[t].push(v), { error: null });
    q.upsert = async (v: any) => { tables[t] = tables[t].filter((r) => r[KEYS[t]] !== v[KEYS[t]]); tables[t].push(v); return { error: null }; };
    return q;
  };
  return { from, tables };
}

const h = new Headers({ host: 'dev.influnet.io', 'x-forwarded-proto': 'https' });
const user = { id: 'owner', email: 'o@x.test' };
let db: ReturnType<typeof database>;
let mac: Mac;
const enrol = async (m: Mac, session = 's1', replacing = false) =>
  register(db, 'owner', session, h, m.register((await registerOptions(db, user, session, h)).challenge), 'Chrome on Mac', replacing);
const opened = () => db.tables.owner_unlocks.map((u) => u.session_id);

beforeEach(async () => { db = database(); mac = new Mac(); });

describe('the developer login opens on one Mac', () => {
  it('registers a Mac, then opens another sign-in with its fingerprint', async () => {
    await enrol(mac);
    expect(opened()).toEqual(['s1']);
    const q = await openOptions(db, 'owner', 's2', h);
    expect(q).toMatchObject({ userVerification: 'required', rpId: 'influnet.io', allowCredentials: [{ transports: ['internal'] }] });
    await openWith(db, 'owner', 's2', h, mac.open(q.challenge));
    expect(opened()).toEqual(['s1', 's2']);
  });
  it('refuses a key that syncs to other devices', async () => {
    await expect(enrol(new Mac(0x08))).rejects.toThrow(/copied to your other devices/);
    await expect(enrol(new Mac(0x18))).rejects.toThrow(/copied to your other devices/);
    expect(db.tables.owner_devices).toEqual([]);
    expect(opened()).toEqual([]);
  });
  it('refuses another computer, even one that names the registered key', async () => {
    await enrol(mac);
    const other = new Mac();
    for (const id of [other.id, mac.id]) {
      const q = await openOptions(db, 'owner', 's2', h);
      await expect(openWith(db, 'owner', 's2', h, other.open(q.challenge, 0x04, id))).rejects.toThrow(/not the Mac/);
    }
    expect(opened()).toEqual(['s1']);
  });
  it('refuses without the fingerprint itself', async () => {
    const q = await registerOptions(db, user, 's1', h);
    await expect(register(db, 'owner', 's1', h, mac.register(q.challenge, 0), 'Mac', false)).rejects.toThrow();
    await enrol(mac);
    const o = await openOptions(db, 'owner', 's2', h);
    await expect(openWith(db, 'owner', 's2', h, mac.open(o.challenge, 0))).rejects.toThrow(/did not match/);
  });
  it('takes an answer once, only for the sign-in that was asked, and not late', async () => {
    await enrol(mac);
    const answer = mac.open((await openOptions(db, 'owner', 's2', h)).challenge);
    await expect(openWith(db, 'owner', 's3', h, answer)).rejects.toThrow(/too long/);
    await openWith(db, 'owner', 's2', h, answer);
    await expect(openWith(db, 'owner', 's2', h, answer)).rejects.toThrow(/too long/);
    const late = await openOptions(db, 'owner', 's4', h);
    db.tables.owner_challenges[0].expires_at = new Date(Date.now() - 1).toISOString();
    await expect(openWith(db, 'owner', 's4', h, mac.open(late.challenge))).rejects.toThrow(/too long/);
  });
  it('refuses an answer collected by another website', async () => {
    const fake = new Mac(0, 'https://influnet-login.example');
    await expect(enrol(fake)).rejects.toThrow();
    expect(db.tables.owner_devices).toEqual([]);
  });
  it('keeps one Mac: a second is refused, and replacing closes what the first opened', async () => {
    await enrol(mac);
    await expect(enrol(new Mac(), 's2')).rejects.toThrow(/already registered/);
    const next = new Mac();
    await enrol(next, 's1', true);
    expect(db.tables.owner_devices).toHaveLength(1);
    expect(opened()).toEqual(['s1']);
    const q = await openOptions(db, 'owner', 's5', h);
    await expect(openWith(db, 'owner', 's5', h, mac.open(q.challenge))).rejects.toThrow(/not the Mac/);
  });
});
