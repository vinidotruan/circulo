/** Mural da amizade: de onde vem cada recado, pra onde vai e o que some. Quem pode ler é testado em tests/firestore.rules.test.ts. */
type Fn = (s: unknown) => void;
const fake = vi.hoisted(() => {
  const listeners: { path: string; next: Fn; on: boolean }[] = [];
  const writes: [string, string, unknown?][] = [];
  const mine: Record<string, string[]> = {};
  const name = (x: unknown) => (typeof x === 'string' ? x : (x as { path?: string }).path);
  // `doc(collection)`: um id novo.
  const at = (...p: unknown[]) => ({ path: p.length === 1 ? `${name(p[0])}/novo` : p.map(name).filter(Boolean).join('/') });
  const sdk = {
    doc: at,
    collection: at,
    collectionGroup: (_: unknown, id: string) => ({ path: `**/${id}` }),
    query: (ref: { path: string }, ...by: string[]) => ({ path: [ref.path, ...by.filter(Boolean)].join('?') }),
    where: (field: string) => field,
    orderBy: () => '',
    limit: () => '',
    Timestamp: { fromMillis: (n: number) => n },
    onSnapshot: (ref: { path: string }, ...args: unknown[]) => {
      if (typeof args[0] !== 'function') args.shift();
      const l = { path: ref.path, next: args[0] as Fn, on: true };
      listeners.push(l);
      return () => void (l.on = false);
    },
    getDoc: vi.fn(async (_: { path: string }) => ({ exists: () => false, data: () => undefined })),
    getDocs: async (ref: { path: string }) => ({ docs: (mine[ref.path] ?? []).map((path) => ({ ref: { path } })) }),
    getDocsFromServer: async () => ({ docs: [] }),
    setDoc: async () => undefined,
    updateDoc: async (ref: { path: string }, data: unknown) => void writes.push(['update', ref.path, data]),
    deleteDoc: async (ref: { path: string }) => {
      writes.push(['delete', ref.path]);
      throw new Error('negado');
    },
    writeBatch: () => {
      const all: [string, string, unknown?][] = [];
      return {
        set: (r: { path: string }, data: unknown) => void all.push(['set', r.path, data]),
        update: () => undefined,
        delete: (r: { path: string }) => void all.push(['delete', r.path]),
        commit: async () => void writes.push(...all),
      };
    },
    arrayRemove: () => null,
    deleteField: () => null,
    serverTimestamp: () => 'AGORA',
    initializeFirestore: () => ({}),
    persistentLocalCache: () => ({}),
    persistentMultipleTabManager: () => ({}),
  };
  return { listeners, writes, mine, sdk };
});
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/firestore', () => ({ ...fake.sdk, connectFirestoreEmulator: () => undefined }));

import { FirestoreBackend, pairId } from './firestore-backend';
import { LocalBackend } from './local-backend';
import { exportPublicKey, type Identity, newIdentity, Pair, ready } from '../e2e/e2e';

const isSealed = (v: unknown) => typeof v === 'string' && /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);

const ID = pairId('eu', 'lu');
const COUPLE = `connections/${ID}/mural`;
const FRIENDS = `connections/${ID}/friendship/wall/mural`;
const WEEK = `${FRIENDS}?createdAt`;
const DAY = 86_400_000;
const settle = () => new Promise((r) => setTimeout(r));
const active = (path: string) => fake.listeners.filter((l) => l.on && l.path === path);
const conn = (relation: string, lu = true) => {
  const all = [{ id: ID, data: () => ({ members: ['eu', 'lu'], relation, confirmedBy: { eu: true, ...(lu ? { lu: true } : {}) } }), metadata: { hasPendingWrites: false } }];
  active('connections?members').at(-1)!.next({ metadata: { fromCache: false }, empty: false, docs: all, forEach: (f: Fn) => all.forEach(f) });
};

describe('mural da amizade (Firestore)', () => {
  let b: FirestoreBackend;
  let me: Identity, lu: Identity;
  const ids = () => b.murals()['lu']?.map((n) => n.id);
  /** Recados cifrados de verdade: quem escreveu cifra pra outra pessoa. */
  const notes = (path: string, all: Record<string, { author?: string; days?: number; drawing?: string }>) => {
    const base = path.split('?')[0];
    const docs = Object.entries(all).map(([id, n]) => {
      const author = n.author ?? 'lu';
      const pair = author === 'lu' ? new Pair(lu, 'eu', me.publicKey) : new Pair(me, 'lu', lu.publicKey);
      const value = n.drawing ? { text: '', drawing: n.drawing } : { text: id };
      return {
        id, ref: { path: `${base}/${id}` }, metadata: { hasPendingWrites: false },
        data: () => ({ author, ...pair.sealReportable('mural', `${base}/${id}`, value), createdAt: { toDate: () => new Date(Date.now() - (n.days ?? 0) * DAY) } }),
      };
    });
    active(path).at(-1)!.next({ metadata: { fromCache: false }, empty: !docs.length, docs });
  };

  beforeAll(async () => {
    // O TextEncoder do jsdom devolve um Uint8Array de outro mundo, que a libsodium recusa.
    vi.stubGlobal('TextEncoder', class { encode = (s: string) => Uint8Array.from(unescape(encodeURIComponent(s)), (c) => c.charCodeAt(0)); });
    await ready();
    [me, lu] = [newIdentity('eu'), newIdentity('lu')];
  });

  beforeEach(async () => {
    localStorage.clear();
    fake.listeners.length = fake.writes.length = 0;
    for (const k of Object.keys(fake.mine)) delete fake.mine[k];
    // Já conheço a chave dela: sem isso nada sai daqui.
    localStorage.setItem('mm.pins.eu', JSON.stringify({ lu: exportPublicKey(lu) }));
    b = new FirestoreBackend();
    await b.start({ uid: 'eu', name: 'Eu', username: 'eu' } as never, me);
    await vi.waitFor(() => expect(active('users/eu/keys')).toHaveLength(1));
    for (const p of ['keys', 'moodPhotos']) active(`users/eu/${p}`).at(-1)!.next({ metadata: { fromCache: false }, docs: [] });
  });
  afterEach(() => b.stop());

  const known = async (relation: string) => {
    conn(relation);
    active('publicKeys/lu').at(-1)!.next({ metadata: { fromCache: false }, exists: () => true, data: () => ({ key: exportPublicKey(lu) }) });
    await settle();
    fake.writes.length = 0;
  };

  it('um listener por amizade: a última semana, e tudo quando a tela dela abre', () => {
    conn('amizade');
    expect([active(COUPLE).length, active(WEEK).length, active(FRIENDS).length]).toEqual([0, 1, 0]);
    b.openMural('lu');
    b.openMural('lu');
    expect([active(WEEK).length, active(FRIENDS).length]).toEqual([0, 1]);
    conn('amizade');
    expect(fake.listeners.filter((l) => l.path === FRIENDS)).toHaveLength(1);
  });

  it('a tela que abre antes da conexão chegar já pede tudo', () => {
    b.openMural('lu');
    conn('amizade');
    expect([active(WEEK).length, active(FRIENDS).length]).toEqual([0, 1]);
  });

  it('sem os dois confirmarem, nenhum mural', () => {
    conn('amizade', false);
    expect([active(COUPLE), active(WEEK), b.murals()]).toEqual([[], [], {}]);
  });

  it('rebaixar fecha na hora, e os recados do namoro não passam pra amizade', async () => {
    await known('namoro');
    notes(COUPLE, { segredo: {} });
    notes(WEEK, { antigo: { days: 2 } });
    expect(ids()).toEqual(['segredo', 'antigo']);
    expect(b.murals()['lu'].map((n) => !!n.friend)).toEqual([false, true]);
    conn('amizade', false);
    expect([active(COUPLE), active(WEEK), b.murals()]).toEqual([[], [], {}]);
    conn('amizade');
    notes(WEEK, { antigo: { days: 2 } });
    expect([active(COUPLE), ids()]).toEqual([[], ['antigo']]);
  });

  it('recado novo vai cifrado pro mural da relação de agora, e só o do casal toca o sininho', async () => {
    await known('amizade');
    await b.postToMural('lu', '', null, null, '1;10,500,330');
    const [[action, path, data]] = fake.writes as [string, string, Record<string, unknown>][];
    expect([action, path, Object.keys(data).sort()]).toEqual(['set', `${FRIENDS}/novo`, ['author', 'commit', 'createdAt', 'expireAt', 'sealed']]);
    // Desenho vence em 30 dias: o Google apaga sozinho, com 12 h de folga.
    expect(data['expireAt'] as number).toBeGreaterThan(Date.now() + 30 * 86_400_000);
    expect(isSealed(data['sealed'])).toBe(true);
    expect(JSON.stringify(data)).not.toContain('1;10,500,330');
    // Ela abre o que eu mandei.
    expect(new Pair(lu, 'eu', me.publicKey).openReportable('mural', { path, author: 'eu' }, data as never).value).toEqual({ text: '', drawing: '1;10,500,330' });
    expect(fake.sdk.getDoc.mock.calls.some(([r]) => r.path.includes('/bell/'))).toBe(false);
    conn('namoro');
    await settle();
    await b.postToMural('lu', 'amor');
    expect(fake.writes.at(-1)!.slice(0, 2)).toEqual(['set', `${COUPLE}/novo`]);
    // Texto não vence.
    expect(fake.writes.at(-1)![2]).not.toHaveProperty('expireAt');
    expect(fake.sdk.getDoc.mock.calls.some(([r]) => r.path.includes('/bell/'))).toBe(true);
  });

  it('reagir e apagar acham o recado onde ele mora, e a reação vai cifrada', async () => {
    await known('namoro');
    notes(COUPLE, { c: {} });
    notes(WEEK, { f: { days: 1 } });
    await b.reactToMuralPost('lu', 'f', '💜');
    await b.reactToMuralPost('lu', 'c', '💜');
    await b.deleteMuralPost('lu', 'f').catch(() => undefined);
    const mural = fake.writes.filter(([, p]) => p.includes('/mural/'));
    expect(mural.map(([a, p]) => [a, p])).toEqual([['update', `${FRIENDS}/f`], ['update', `${COUPLE}/c`], ['delete', `${FRIENDS}/f`]]);
    for (const [, , data] of mural.slice(0, 2)) expect(isSealed((data as { reaction: unknown }).reaction)).toBe(true);
  });

  it('desenho com mais de 30 dias some da tela', async () => {
    await known('amizade');
    b.openMural('lu');
    notes(FRIENDS, { novo: { days: 29, drawing: '1;10,500,330' }, velho: { days: 31, drawing: '1;10,500,330' }, texto: { days: 40 } });
    expect(ids()).toEqual(['novo', 'texto']);
  });

  it('encerrar a conexão apaga os meus recados dos dois murais', async () => {
    await known('amizade');
    fake.mine[`${COUPLE}?author`] = [`${COUPLE}/1`];
    fake.mine[`${FRIENDS}?author`] = [`${FRIENDS}/2`];
    await b.disconnect('lu');
    expect(fake.writes.map(([, p]) => p)).toEqual(expect.arrayContaining([`${COUPLE}/1`, `${FRIENDS}/2`]));
  });
});

describe('mural da amizade (demo)', () => {
  beforeEach(() => localStorage.clear());

  it('mesmo caminho do banco: posta, rebaixa, confirma e volta', async () => {
    const b = new LocalBackend();
    const texts = () => (b.murals()['dany'] ?? []).map((n) => n.text);
    await b.postToMural('ana', 'oi, Ana');
    expect(b.murals()['ana'][0]).toMatchObject({ text: 'oi, Ana', friend: true });
    expect(texts()).toHaveLength(3);
    const state = JSON.parse(localStorage.getItem('mm.data.v2')!);
    state.people.find((p: { id: string }) => p.id === 'dany').relation = 'amizade';
    localStorage.setItem('mm.data.v2', JSON.stringify(state));
    const after = new LocalBackend();
    expect(after.murals()['dany']).toEqual([]);
  });
});
