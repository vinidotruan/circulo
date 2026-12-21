/**
 * O Salvar de verdade (FirestoreBackend) contra o emulador, com as regras atuais:  npm run test:rules
 * O que o app ainda não carregou não pode sumir quando a pessoa salva outra coisa.
 * O que já estava salvo está no formato antigo, aberto; o Salvar grava cifrado.
 */
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { disableNetwork, doc, enableNetwork, Firestore, getDoc, setDoc, Timestamp } from '../src/app/core/fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown, held: [] as string[] }));

// `held`: partes que o banco ainda não entregou.
vi.mock('firebase/firestore', async (original) => {
  const sdk = await original<typeof import('firebase/firestore')>();
  const onSnapshot = (ref: { path?: string }, ...args: unknown[]) =>
    h.held.some((p) => ref.path?.endsWith(p)) ? () => undefined : (sdk.onSnapshot as (...a: unknown[]) => unknown)(ref, ...args);
  return { ...sdk, onSnapshot };
});
vi.mock('../src/app/core/firebase', () => ({ firestore: async () => h.db, eraseLocalFirestore: async () => undefined }));

import { FirestoreBackend } from '../src/app/core/backend/firestore-backend';
import { account, between, publishKeys } from './contas';

const CONN = 'alice_bob';
const PARTS = ['wants', 'intimate', 'facts'] as const;
type Part = (typeof PARTS)[number];
const SAVED: Record<Part, Record<string, number | string>> = {
  wants: { carinho: 80, atencao: 20, comida: 60 },
  intimate: { sexo: 70, intensidade: 30 },
  facts: { cor: 'Azul', serie: 'Dark', doce: 'Brigadeiro' },
};

let env: RulesTestEnvironment;
let b: FirestoreBackend;
let db: Firestore;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-circulo', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());

const seed = (parts: Partial<typeof SAVED>, relation = 'namoro') =>
  env.withSecurityRulesDisabled(async (ctx) => {
    const admin = ctx.firestore() as unknown as Firestore;
    const at = Timestamp.now();
    await publishKeys(admin, ['alice', 'bob']);
    for (const uid of ['alice', 'bob']) {
      await setDoc(doc(admin, 'users', uid), { name: uid });
      await setDoc(doc(admin, 'usernames', uid), { uid, updatedAt: at });
    }
    await setDoc(doc(admin, 'connections', CONN), { members: ['alice', 'bob'], relation, confirmedBy: { alice: true, bob: true }, createdAt: at, updatedAt: at });
    for (const [part, values] of Object.entries(parts)) await setDoc(doc(admin, 'connections', CONN, part, 'alice'), { values, changed: [], updatedAt: at });
  });

/** O que ficou gravado de verdade no servidor, como o Bob abre. */
async function saved(part: Part): Promise<{ values: Record<string, unknown>; changed: string[] } | undefined> {
  let data: unknown;
  await env.withSecurityRulesDisabled(async (ctx) => {
    data = (await getDoc(doc(ctx.firestore() as unknown as Firestore, 'connections', CONN, part, 'alice'))).data();
  });
  const { sealed } = (data ?? {}) as { sealed?: string };
  if (!sealed) return data as never;
  expect(Object.keys(data as object).sort()).toEqual(['sealed', 'updatedAt']);
  return (await between('bob', 'alice')).open(part, { path: `connections/${CONN}/${part}/alice`, author: 'alice' }, sealed);
}

/** Abre o app como Alice, com estas partes dela ainda sem chegar. */
async function open(held: readonly Part[] = []): Promise<void> {
  h.held = held.map((p) => `${CONN}/${p}/alice`);
  db = env.authenticatedContext('alice', { email: 'alice@usuarios.moodometro.app' }).firestore() as unknown as Firestore;
  h.db = db;
  b = new FirestoreBackend();
  await b.start({ uid: 'alice', name: 'Alice', username: 'alice' }, await account('alice'));
  await vi.waitFor(() => expect(b.people()[0]?.ready.name && b.people()[0].security?.state).toBe('ok'), 5000);
  if (!held.length) await vi.waitFor(() => expect(b.people()[0].ready).toMatchObject({ wants: true, facts: true }), 5000);
}

const save = (wants: Record<string, number>, facts: Record<string, string> = {}) => b.saveChanges('bob', { wants, facts });

beforeEach(() => env.clearFirestore());
afterEach(() => {
  b.stop();
  vi.unstubAllGlobals();
});

describe('Salvar', () => {
  it('antes de carregar, mantém o que já estava salvo nas três partes', async () => {
    await seed(SAVED);
    await open(PARTS);
    expect(b.people()[0].ready).toMatchObject({ wants: false, facts: false });
    expect(await save({ carinho: 10, sexo: 5 }, { cor: 'Verde' })).toBe('saved');
    expect(await saved('wants')).toMatchObject({ values: { ...SAVED.wants, carinho: 10 }, changed: ['carinho'] });
    expect(await saved('intimate')).toMatchObject({ values: { ...SAVED.intimate, sexo: 5 }, changed: ['sexo'] });
    expect(await saved('facts')).toMatchObject({ values: { ...SAVED.facts, cor: 'Verde' }, changed: ['cor'] });
  });

  it('com o tempo de espera esgotado e nenhum dado, também mantém', async () => {
    await seed(SAVED);
    vi.stubGlobal('navigator', { onLine: false });
    await open(PARTS);
    await vi.waitFor(() => expect(b.people()[0].ready).toMatchObject({ wants: true, facts: true }), 3000);
    expect(b.people()[0]).toMatchObject({ myWants: {}, myFacts: {} });
    vi.unstubAllGlobals();
    await save({ atencao: 99, intensidade: 1 }, { serie: 'Lost' });
    expect((await saved('wants'))?.values).toEqual({ ...SAVED.wants, atencao: 99 });
    expect((await saved('intimate'))?.values).toEqual({ ...SAVED.intimate, intensidade: 1 });
    expect((await saved('facts'))?.values).toEqual({ ...SAVED.facts, serie: 'Lost' });
  });

  it('a primeira vez, sem nada salvo, cria o documento', async () => {
    await seed({});
    await open(PARTS);
    await save({ carinho: 10, sexo: 5 }, { cor: 'Verde' });
    expect((await saved('wants'))?.values).toEqual({ carinho: 10 });
    expect((await saved('intimate'))?.values).toEqual({ sexo: 5 });
    expect((await saved('facts'))?.values).toEqual({ cor: 'Verde' });
  });

  it('apagar coisinha apaga só ela, sem virar novidade; dá pra apagar a última', async () => {
    await seed({ facts: { cor: 'Azul', serie: 'Dark' } });
    await open();
    await save({}, { cor: ' ', serie: 'Lost' });
    expect(await saved('facts')).toMatchObject({ values: { serie: 'Lost' }, changed: ['serie'] });
    expect((await saved('facts'))?.values).not.toHaveProperty('cor');
    await save({}, { serie: '' });
    expect(await saved('facts')).toMatchObject({ values: {}, changed: [] });
    expect((await saved('facts'))?.values).toEqual({});
  });

  it('apagar coisinha que não existe no servidor não trava o resto do Salvar', async () => {
    await seed({});
    await open();
    expect(await save({ carinho: 10 }, { cor: '' })).toBe('saved');
    expect((await saved('wants'))?.values).toEqual({ carinho: 10 });
  });

  it('barrinha que só vale na outra relação continua saindo', async () => {
    await seed({ wants: { carinho: 80, atencao: 20, presente: 40, role: 90 } });
    await open();
    await save({ comida: 30 });
    expect((await saved('wants'))?.values).toEqual({ carinho: 80, atencao: 20, comida: 30 });
  });

  it('sem internet vai pra fila e, quando volta, não apaga nada', async () => {
    await seed(SAVED);
    await open();
    await vi.waitFor(() => expect(b.people()[0].myWants).toEqual({ ...SAVED.wants, ...SAVED.intimate }), 5000);
    await disableNetwork(db);
    vi.stubGlobal('navigator', { onLine: false });
    expect(await save({ carinho: 10, sexo: 5 }, { cor: 'Verde' })).toBe('queued');
    expect((await saved('wants'))?.values).toEqual(SAVED.wants);
    await enableNetwork(db);
    await vi.waitFor(async () => expect((await saved('wants'))?.values).toEqual({ ...SAVED.wants, carinho: 10 }), { timeout: 8000, interval: 200 });
    expect((await saved('intimate'))?.values).toEqual({ ...SAVED.intimate, sexo: 5 });
    expect((await saved('facts'))?.values).toEqual({ ...SAVED.facts, cor: 'Verde' });
  });

  it('sem internet e sem ter carregado o que já estava salvo, avisa em vez de apagar', async () => {
    await seed(SAVED);
    await open(PARTS);
    await disableNetwork(db);
    vi.stubGlobal('navigator', { onLine: false });
    await expect(save({ carinho: 10 })).rejects.toThrow('Ainda não carregou o que você já tinha salvo');
    await enableNetwork(db);
    expect((await saved('wants'))?.values).toEqual(SAVED.wants);
  });
});
