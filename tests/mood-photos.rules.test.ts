/**
 * Fotos de humor de ponta a ponta (FirestoreBackend) contra o emulador, com as regras atuais:  npm run test:rules
 * Alice namora o Bob e é amiga da Carol. Só o Bob vê o humor dela.
 */
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { collection, doc, Firestore, getDoc, getDocs, setDoc, Timestamp } from '../src/app/core/fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown, held: [] as string[], config: {} as { moderationKey?: string } }));

// `held`: o que o banco ainda não entregou.
vi.mock('firebase/firestore', async (original) => {
  const sdk = await original<typeof import('firebase/firestore')>();
  const onSnapshot = (ref: { path?: string }, ...args: unknown[]) =>
    h.held.some((p) => ref.path?.endsWith(p)) ? () => undefined : (sdk.onSnapshot as (...a: unknown[]) => unknown)(ref, ...args);
  return { ...sdk, onSnapshot };
});
vi.mock('../src/app/core/firebase', () => ({ firestore: async () => h.db, eraseLocalFirestore: async () => undefined }));
vi.mock('../src/app/core/config', () => ({ APP_CONFIG: h.config, isFirebaseMode: true }));

import { FirestoreBackend } from '../src/app/core/backend/firestore-backend';
import { photoHash } from '../src/app/core/e2e/e2e';
import { account, between, MemoryShelf, moderationKey, publishKeys, readReport } from './contas';

const PIC = 'data:image/jpeg;base64,AAAA';
const OTHER = 'data:image/jpeg;base64,BBBB';

let env: RulesTestEnvironment;
let opened: FirestoreBackend[] = [];
/** As fotos do aparelho de cada pessoa. */
let shelves: Record<string, MemoryShelf> = {};

const admin = async <T>(fn: (db: Firestore) => Promise<T>): Promise<T> => {
  let out: T;
  await env.withSecurityRulesDisabled(async (ctx) => void (out = await fn(ctx.firestore() as unknown as Firestore)));
  return out!;
};
const get = (...path: [string, ...string[]]) => admin(async (db) => (await getDoc(doc(db, ...path))).data());
/** A cópia do humor que a Alice mandou pra esta pessoa, aberta por ela. undefined: não mandou. */
async function copyFor(reader: string): Promise<{ mood: string; pic?: string } | undefined> {
  const path = `connections/alice_${reader}/mood/alice`;
  const d = await get('connections', `alice_${reader}`, 'mood', 'alice');
  return d && (await between(reader, 'alice')).openReportable<{ mood: string; pic?: string }>('mood', { path, author: 'alice' }, d as never).value;
}
const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 50 });

async function open(uid: string, held: string[] = []): Promise<FirestoreBackend> {
  h.held = held;
  h.db = env.authenticatedContext(uid, { email: `${uid}@usuarios.moodometro.app` }).firestore();
  const b = new FirestoreBackend((shelves[uid] ??= new MemoryShelf()));
  opened.push(b);
  await b.start({ uid, name: uid, username: uid }, await account(uid));
  // Tudo que o app ouve de cada pessoa, pra comparar telas já completas.
  await until(() => expect(b.people().length && b.people().every((p) => Object.values(p.ready).every(Boolean) && p.security?.state === 'ok')).toBe(true));
  if (!held.length) await until(() => expect(b.meReady() && b.moodPhotosReady()).toBe(true));
  return b;
}
const ofAlice = (b: FirestoreBackend) => b.people().find((p) => p.id === 'alice')!;
const share = (b: FirestoreBackend, mood: string) => {
  b.updateDraft({ mood, viewers: ['bob'] });
  return b.shareMood();
};

beforeAll(async () => {
  h.config.moderationKey = await moderationKey();
  env = await initializeTestEnvironment({
    projectId: 'demo-circulo-fotos-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await env.clearFirestore();
  await admin(async (db) => {
    await publishKeys(db, ['alice', 'bob', 'carol']);
    for (const u of ['alice', 'bob', 'carol']) await setDoc(doc(db, 'users', u), { name: u });
    for (const [other, relation] of [['bob', 'namoro'], ['carol', 'amizade']]) {
      await setDoc(doc(db, 'connections', `alice_${other}`), {
        members: ['alice', other], relation, confirmedBy: { alice: true, [other]: true }, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
    }
  });
});
afterEach(() => {
  opened.forEach((b) => b.stop());
  opened = [];
  shelves = {};
  vi.restoreAllMocks();
});

describe('fotos de humor', () => {
  it('quem vê o humor recebe a foto dele; quem não vê fica igual a quem nunca recebeu nada', async () => {
    const alice = await open('alice');
    const asCarol = async () => {
      const carol = await open('carol');
      await until(() => expect(ofAlice(carol).name).toBe('alice'));
      return ofAlice(carol);
    };
    const carolBefore = await asCarol();
    await alice.setMoodPhoto('carente', PIC);
    await alice.setMoodPhoto('alegre', OTHER);
    await share(alice, 'carente');
    const bob = await open('bob');
    await until(() => expect(ofAlice(bob)).toMatchObject({ mood: 'carente', moodPhoto: PIC }));
    expect(await asCarol()).toEqual(carolBefore);
    // A foto dos outros humores não sai daqui.
    expect(await copyFor('bob')).toMatchObject({ mood: 'carente', pic: photoHash(PIC) });
    expect(await copyFor('carol')).toBeUndefined();
  });

  it('trocar, tirar e mudar de humor chegam na hora, sem virar novidade', async () => {
    const alice = await open('alice');
    await share(alice, 'carente');
    const bob = await open('bob');
    expect(ofAlice(bob)).toMatchObject({ mood: 'carente', moodPhoto: null });
    const when = ofAlice(bob).when;
    await alice.setMoodPhoto('carente', PIC);
    await until(() => expect(ofAlice(bob).moodPhoto).toBe(PIC));
    await alice.setMoodPhoto('alegre', OTHER); // não é o humor compartilhado
    await alice.setMoodPhoto('carente', null);
    await until(() => expect(ofAlice(bob).moodPhoto).toBeNull());
    expect(ofAlice(bob).when).toBe(when);
    await until(() => expect(alice.moodPrefs().photos).toEqual({ alegre: OTHER }));
    await share(alice, 'alegre');
    await until(() => expect(ofAlice(bob)).toMatchObject({ mood: 'alegre', moodPhoto: OTHER }));
    await share(alice, 'cansado');
    await until(() => expect(ofAlice(bob)).toMatchObject({ mood: 'cansado', moodPhoto: null }));
  });

  it('antes de carregar: compartilhar leva a foto, e tirar a foto tira também a cópia que os outros veem', async () => {
    const first = await open('alice');
    await first.setMoodPhoto('carente', PIC);
    first.stop();
    const alice = await open('alice', ['alice/moodPhotos', 'statuses/alice']);
    await share(alice, 'carente');
    expect((await copyFor('bob'))?.pic).toBe(photoHash(PIC));
    await alice.setMoodPhoto('carente', null);
    expect(await copyFor('bob')).not.toHaveProperty('pic');
  });

  it('recusa o que não é JPEG pequeno antes de mandar', async () => {
    const alice = await open('alice');
    await expect(alice.setMoodPhoto('carente', 'data:image/png;base64,AAAA')).rejects.toThrow('Não deu pra usar essa foto');
  });

  it('bloquear corta a foto junto com o humor', async () => {
    const alice = await open('alice');
    await alice.setMoodPhoto('carente', PIC);
    await share(alice, 'carente');
    await alice.blockPerson('bob', 'Bob');
    const db = env.authenticatedContext('bob').firestore() as unknown as Firestore;
    await expect(getDoc(doc(db, 'connections', 'alice_bob', 'mood', 'alice'))).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await copyFor('bob')).toBeUndefined();
    expect(alice.me().viewers).toEqual([]);
  });

  it('denunciar a pessoa leva a foto que ela está mostrando; sem acesso, a denúncia vai sem foto', async () => {
    const alice = await open('alice');
    await alice.setMoodPhoto('carente', PIC);
    await share(alice, 'carente');
    const input = { personId: 'alice', personName: 'Alice', reason: 'conteudo-sexual' as const, details: '' };
    const bob = await open('bob');
    await until(() => expect(ofAlice(bob).moodPhoto).toBe(PIC));
    await bob.report(input);
    await (await open('carol')).report(input);
    const all = await admin(async (db) => (await getDocs(collection(db, 'reports'))).docs.map((d) => d.data()));
    const photos = await Promise.all(all.map(async (r) => {
      expect(JSON.stringify(r)).not.toContain(PIC);
      const content = await readReport(r['sealed'], r['commit']);
      return [r['from'], content.authentic && content.photoMatches ? content.photo : undefined];
    }));
    expect(Object.fromEntries(photos)).toEqual({ bob: PIC, carol: undefined });
  });

  it('excluir a conta apaga as fotos e a cópia no humor', async () => {
    const alice = await open('alice');
    await alice.setMoodPhoto('carente', PIC);
    await alice.setMoodPhoto('alegre', OTHER);
    await share(alice, 'carente');
    await alice.deleteMyData({ uid: 'alice', name: 'alice', username: 'alice' });
    expect(await get('statuses', 'alice')).toBeUndefined();
    expect(await copyFor('bob')).toBeUndefined();
    expect(await admin(async (db) => (await getDocs(collection(db, 'users', 'alice', 'moodPhotos'))).size)).toBe(0);
  });
});
