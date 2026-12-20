interface Listener { path: string; opts: unknown; next: (s: unknown) => void; error: (e: unknown) => void; on: boolean }

const fake = vi.hoisted(() => {
  const listeners: Listener[] = [];
  const at = (...p: unknown[]) => ({ path: p.slice(1).join('/') });
  const sdk = {
    doc: at,
    collection: at,
    query: (ref: { path: string }, ...by: string[]) => ({ path: [ref.path, ...by.filter(Boolean)].join('?') }),
    where: (field: string) => field,
    orderBy: () => '',
    limit: () => '',
    Timestamp: { fromMillis: (n: number) => n },
    deleteDoc: async () => undefined,
    onSnapshot: (ref: { path: string }, ...args: unknown[]) => {
      const opts = typeof args[0] === 'function' ? undefined : args.shift();
      const l = { path: ref.path, opts, next: args[0], error: args[1], on: true } as Listener;
      listeners.push(l);
      return () => void (l.on = false);
    },
    // Conferir o perfil depende da rede: aqui ela nunca responde, e os dados do cache têm que aparecer assim mesmo.
    getDoc: vi.fn(() => new Promise(() => undefined)),
    getDocFromServer: vi.fn(async () => ({})),
    getDocsFromServer: vi.fn(async () => ({ docs: [] })),
    setDoc: vi.fn(async () => undefined),
    updateDoc: vi.fn(async () => undefined),
    runTransaction: vi.fn(),
    serverTimestamp: () => null,
    initializeFirestore: () => ({}),
    persistentLocalCache: () => ({}),
    persistentMultipleTabManager: () => ({}),
  };
  return { listeners, sdk };
});

vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/firestore', () => ({ ...fake.sdk, connectFirestoreEmulator: () => undefined }));

import { FirestoreBackend, pairId } from './firestore-backend';
import { LocalBackend } from './local-backend';
import type { Identity } from '../e2e/e2e';

const ME = { uid: 'eu', name: 'Eu', username: 'eu' };
const ID = pairId('eu', 'lu');
/** Aqui nada chega cifrado (isso é no emulador: tests/seguranca), então a chave não precisa abrir nada. */
const KEY = { uid: 'eu', publicKey: new Uint8Array(32) } as Identity;

const active = (path: string) => fake.listeners.filter((l) => l.on && l.path === path);
const last = (path: string) => {
  const l = active(path).at(-1);
  if (!l) throw new Error(`ninguém escuta ${path}`);
  return l;
};
/** Documento: data null é "não existe". */
const doc = (path: string, data: object | null, fromCache = false) =>
  last(path).next({ metadata: { fromCache }, exists: () => !!data, data: () => data ?? undefined });
const list = (path: string, docs: Record<string, object>, fromCache = false) => {
  const all = Object.entries(docs).map(([id, data]) => ({ id, ref: { path: `${path}/${id}` }, data: () => data, metadata: { hasPendingWrites: false } }));
  last(path).next({ metadata: { fromCache }, empty: !all.length, docs: all, forEach: (f: (d: unknown) => void) => all.forEach(f) });
};
const deny = (path: string) => last(path).error({ code: 'permission-denied' });
const NAME = `connections/${ID}/names/lu`;
const MOOD = `connections/${ID}/mood/lu`;
/** Lu ainda não abriu a versão nova do app: sem chave, sem nome e sem humor pra mim. */
const luWithoutKey = () => {
  doc('publicKeys/lu', null);
  doc(NAME, null);
  doc(MOOD, null);
};

const CONNS = 'connections?members';
const FRIEND_WALL = `connections/${ID}/friendship/wall/mural?createdAt`;
const conn = (relation: string) => ({ [ID]: { members: ['eu', 'lu'], relation, confirmedBy: { eu: true, lu: true } } });

describe('o que já chegou (Firestore)', () => {
  let b: FirestoreBackend;
  const ready = () => b.people()[0].ready;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.clear();
    fake.listeners.length = 0;
    b = new FirestoreBackend();
    void b.start(ME, KEY);
    await vi.waitFor(() => last('users/eu/blocks'));
    list('users/eu/keys', {});
  });
  afterEach(() => {
    b.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('eu: só fica pronto com o meu humor e as minhas conexões', () => {
    expect([b.loading(), b.meReady()]).toEqual([true, false]);
    list(CONNS, {});
    expect([b.loading(), b.meReady()]).toEqual([false, false]);
    doc('statuses/eu', null);
    expect(b.meReady()).toBe(true);
  });

  it('pedidos: espera os recebidos e os enviados', () => {
    list('requests?to', {});
    expect(b.requestsReady()).toBe(false);
    list('requests?from', {});
    expect(b.requestsReady()).toBe(true);
  });

  it('minhas fotos de humor chegam por conta própria e não seguram o resto', () => {
    expect([b.moodPhotosReady(), b.moodPrefs().photos]).toEqual([false, {}]);
    list('users/eu/moodPhotos', {}, true);
    expect(b.moodPhotosReady()).toBe(false);
    list(CONNS, {});
    doc('statuses/eu', null);
    expect(b.meReady()).toBe(true);
    list('users/eu/moodPhotos', { carente: { photo: 'foto' } });
    expect([b.moodPhotosReady(), b.moodPrefs().photos]).toEqual([true, { carente: 'foto' }]);
    // Sem internet, tirar a última foto chega como vazio do cache: agora é resposta.
    list('users/eu/moodPhotos', {}, true);
    expect(b.moodPrefs().photos).toEqual({});
  });

  it('quem ainda usa a versão antiga aparece sem nome e sem humor, e ninguém tenta ler o que está aberto', () => {
    list(CONNS, conn('namoro'));
    luWithoutKey();
    expect(b.people()[0]).toMatchObject({ name: 'Alguém sem a versão nova', mood: null, moodPhoto: null, topic: null, security: { state: 'waiting' } });
    for (const p of ['users/lu', 'statuses/lu']) expect(active(p)).toEqual([]);
  });

  it('cada parte de uma pessoa chega por conta própria', () => {
    list(CONNS, conn('namoro'));
    doc('publicKeys/lu', null);
    expect(b.people()[0].name).toBe('…');
    expect(ready()).toEqual({ name: false, status: false, wants: false, facts: false, mural: false, bell: true });

    doc(NAME, null);
    expect(b.people()[0].name).toBe('Alguém sem a versão nova');
    expect(ready()).toEqual({ name: true, status: false, wants: false, facts: false, mural: false, bell: true });

    doc(MOOD, null);
    expect(ready().status).toBe(true);

    for (const part of ['wants', 'intimate']) for (const who of ['eu', 'lu']) {
      expect(ready().wants).toBe(false);
      doc(`connections/${ID}/${part}/${who}`, null);
    }
    expect(ready().wants).toBe(true);

    doc(`connections/${ID}/facts/eu`, null);
    expect(ready().facts).toBe(false);
    doc(`connections/${ID}/facts/lu`, { values: { cor: 'Azul' } });
    expect(ready().facts).toBe(true);

    list(`connections/${ID}/mural`, {});
    expect(ready().mural).toBe(false);
    list(FRIEND_WALL, {});
    expect(ready()).toEqual({ name: true, status: true, wants: true, facts: true, mural: true, bell: true });
  });

  it('amizade não espera o que só existe no namoro', () => {
    list(CONNS, conn('amizade'));
    doc('publicKeys/lu', null);
    expect(ready()).toEqual({ name: false, status: false, wants: false, facts: true, mural: false, bell: true });
    list(FRIEND_WALL, {});
    expect(ready().mural).toBe(true);
  });

  it('sem acesso ao humor fica idêntico a quem não marcou', () => {
    list(CONNS, conn('amizade'));
    luWithoutKey();
    const notShared = b.people()[0];

    b.stop();
    void b.start(ME, KEY);
    return vi.waitFor(() => last('users/eu/blocks')).then(() => {
      list('users/eu/keys', {});
      list(CONNS, conn('amizade'));
      doc('publicKeys/lu', null);
      doc(NAME, null);
      deny(MOOD);
      // As outras partes ainda esperam nos dois casos.
      expect(b.people()[0]).toEqual(notShared);
      expect(ready().status).toBe(true);
    });
  });

  it('erro conta como resposta em todas as partes', () => {
    deny('statuses/eu');
    deny(CONNS);
    deny('requests?to');
    deny('requests?from');
    expect([b.loading(), b.meReady(), b.requestsReady()]).toEqual([false, true, true]);

    list(CONNS, conn('namoro'));
    doc('publicKeys/lu', null);
    for (const p of ['names', 'mood']) deny(`connections/${ID}/${p}/lu`);
    deny(`connections/${ID}/mural`);
    deny(FRIEND_WALL);
    for (const part of ['wants', 'intimate', 'facts']) for (const who of ['eu', 'lu']) deny(`connections/${ID}/${part}/${who}`);
    expect(ready()).toEqual({ name: true, status: true, wants: true, facts: true, mural: true, bell: true });
    expect(b.people()[0].name).toBe('Alguém sem a versão nova');
  });

  it('dado do cache já vale, mesmo sem o servidor', () => {
    list(CONNS, conn('amizade'), true);
    doc('publicKeys/lu', { key: 'k' }, true);
    doc(NAME, { sealed: 'v1.k.A' }, true);
    doc('statuses/eu', { mood: 'alegre', note: '', topics: [], viewers: [], sharedAt: null }, true);
    expect(b.meReady()).toBe(true);
    expect(ready().name).toBe(true);
  });

  it('vazio só do cache não vale; o servidor confirmar o mesmo vazio vale', () => {
    list(CONNS, {}, true);
    doc('statuses/eu', null, true);
    list('requests?to', {}, true);
    expect([b.loading(), b.meReady(), b.requestsReady()]).toEqual([true, false, false]);
    // Sem isto o Firestore não avisaria que só a origem mudou.
    for (const p of [CONNS, 'statuses/eu', 'requests?to', 'requests?from']) expect(last(p).opts).toEqual({ includeMetadataChanges: true });

    list(CONNS, conn('namoro'));
    for (const l of fake.listeners.filter((x) => /lu|eu_lu/.test(x.path))) expect(l.opts, l.path).toEqual({ includeMetadataChanges: true });
    doc('publicKeys/lu', null);
    doc(MOOD, null, true);
    expect(ready().status).toBe(false);
    doc(MOOD, null);
    expect(ready().status).toBe(true);
  });

  it('sem resposta nenhuma, desiste no limite de tempo', () => {
    list(CONNS, conn('namoro'), true);
    // Folga de 500 ms: abrir o banco de mentira já andou um pouco o relógio dos dois primeiros.
    vi.advanceTimersByTime(5500);
    expect(ready().name).toBe(false);
    expect(b.requestsReady()).toBe(false);
    vi.advanceTimersByTime(500);
    expect(ready()).toEqual({ name: true, status: true, wants: true, facts: true, mural: true, bell: true });
    expect([b.meReady(), b.requestsReady()]).toEqual([true, true]);
    expect(b.people()[0].name).toBe('Contato');
  });

  it('sem internet, o limite é mais curto', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    list(CONNS, conn('amizade'), true);
    vi.advanceTimersByTime(1500);
    expect(ready().status).toBe(true);
  });

  it('virar namoro espera só o que abriu agora; desfazer e voltar recomeça do zero', () => {
    list(CONNS, conn('amizade'));
    luWithoutKey();
    list(CONNS, conn('namoro'));
    expect(ready()).toMatchObject({ name: true, facts: false, mural: false, bell: true });
    list(CONNS, {});
    expect(b.people()).toEqual([]);
    list(CONNS, conn('amizade'));
    expect(ready().name).toBe(false);
  });

  it('sair da conta volta tudo a esperar', () => {
    list(CONNS, {});
    doc('statuses/eu', null);
    b.stop();
    expect([b.loading(), b.meReady(), b.requestsReady()]).toEqual([true, false, false]);
    vi.advanceTimersByTime(10_000);
    expect(b.meReady()).toBe(false);
  });
});

describe('o que já chegou (demo)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('nasce tudo pronto', () => {
    const b = new LocalBackend();
    void b.start(ME);
    expect([b.loading(), b.meReady(), b.requestsReady()]).toEqual([false, true, true]);
    expect(b.people().every((p) => Object.values(p.ready).every(Boolean))).toBe(true);
  });

  it('com atraso, cada parte chega na sua hora', () => {
    localStorage.setItem('mm.dev.atrasos', '{"me":100,"name":200,"status":300,"requests":400,"mural":500}');
    const b = new LocalBackend();
    void b.start(ME);
    expect([b.meReady(), b.people().length]).toEqual([false, 0]);
    vi.advanceTimersByTime(100);
    const dany = () => b.people().find((p) => p.id === 'dany')!;
    expect(dany()).toMatchObject({ name: '…', mood: null, ready: { name: false, status: false, wants: true, facts: true, mural: false, bell: true } });
    vi.advanceTimersByTime(100);
    expect(dany()).toMatchObject({ name: 'Dany', mood: null });
    vi.advanceTimersByTime(100);
    expect(dany().mood).toBe('carente');
    expect(b.requestsReady()).toBe(false);
    vi.advanceTimersByTime(200);
    expect([b.requestsReady(), dany().ready.mural, b.murals()['dany'].length]).toEqual([true, true, 3]);
  });

  it('fotos: as da outra pessoa atrasam com o humor; as minhas, com `photos`', () => {
    const b = new LocalBackend({ status: 100, photos: 200 });
    void b.setMoodPhoto('alegre', 'foto');
    void b.start(ME);
    const dany = () => b.people().find((p) => p.id === 'dany')!;
    expect([dany().moodPhoto, b.moodPhotosReady(), b.moodPrefs().photos]).toEqual([null, false, {}]);
    vi.advanceTimersByTime(100);
    expect(dany().moodPhoto).toMatch(/^data:image\/jpeg;base64,/);
    vi.advanceTimersByTime(100);
    expect([b.moodPhotosReady(), b.moodPrefs().photos]).toEqual([true, { alegre: 'foto' }]);
  });

  it('estado salvo por uma versão antiga da demo abre sem foto', () => {
    localStorage.setItem('mm.data.v2', JSON.stringify({ me: {}, people: [{ id: 'dany', name: 'Dany', mood: 'carente', relation: 'namoro' }] }));
    expect(new LocalBackend().people()[0].moodPhoto).toBeNull();
  });

  it('o atraso nunca vai pro que fica salvo', () => {
    const b = new LocalBackend({ name: 1000, status: 1000 });
    void b.start(ME);
    b.updateDraft({ note: 'oi' });
    const saved = JSON.parse(localStorage.getItem('mm.data.v2')!) as { people: object[] };
    expect(saved.people[0]).toMatchObject({ name: 'Dany', mood: 'carente' });
    expect(saved.people[0]).not.toHaveProperty('ready');
  });
});

describe('puxar para recarregar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.clear();
    fake.listeners.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const started = async () => {
    const b = new FirestoreBackend();
    void b.start(ME, KEY);
    await vi.waitFor(() => last('users/eu/blocks'));
    return b;
  };

  it('pergunta ao servidor e não religa nada quando está tudo certo', async () => {
    const b = await started();
    const before = active('statuses/eu').length;
    await b.refresh();
    expect(fake.sdk.getDocFromServer).toHaveBeenCalled();
    expect(fake.sdk.getDocsFromServer).toHaveBeenCalled();
    expect(active('statuses/eu').length).toBe(before);
    b.stop();
  });

  it('sem internet, rejeita', async () => {
    const b = await started();
    fake.sdk.getDocFromServer.mockRejectedValueOnce(new Error('offline'));
    await expect(b.refresh()).rejects.toThrow('offline');
    b.stop();
  });

  it('escuta que caiu com erro volta a escutar', async () => {
    const b = await started();
    deny('users/eu/blocks');
    expect(b.error()).not.toBeNull();
    const old = last('statuses/eu');
    await b.refresh();
    await vi.waitFor(() => last('users/eu/blocks'));
    expect(old.on).toBe(false);
    expect(last('statuses/eu')).not.toBe(old);
    expect(b.error()).toBeNull();
    b.stop();
  });

  it('modo demonstração: resolve em ~600 ms', async () => {
    const b = new LocalBackend();
    void b.start(ME as never);
    let done = false;
    void b.refresh().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(true);
  });
});
