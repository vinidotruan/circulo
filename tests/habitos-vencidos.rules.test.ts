/**
 * Limpeza dos vencidos da aba Hábitos sem o plano pago (sem TTL): o app de um dos dois apaga.
 * alice_bob conexão; carol conexão só da alice; eve estranha.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { collection, deleteDoc, doc, Firestore, getDocs, limit, query, serverTimestamp, setDoc, Timestamp, where } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const AB = 'alice_bob';
const AC = 'alice_carol';
const OLD = '2026-W40';
const NOW = '2026-W51';
const S = `v1.AAAAAAAA.${'A'.repeat(200)}`;
const days = (n: number) => Timestamp.fromMillis(Date.now() + n * 864e5);

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const admin = (fn: (db: Firestore) => Promise<unknown>) =>
  env.withSecurityRulesDisabled(async (c) => void (await fn(c.firestore() as unknown as Firestore)));
const expired = (db: Firestore, col: string, conn = AB) =>
  query(collection(db, 'connections', conn, col), where('expireAt', '<', Timestamp.fromMillis(Date.now() - 60_000)), limit(200));

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-habitos-vencidos',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await admin(async (db) => {
    const now = Timestamp.now();
    for (const [id, m] of [[AB, ['alice', 'bob']], [AC, ['alice', 'carol']]] as const)
      await setDoc(doc(db, 'connections', id), { members: m, relation: 'amizade', confirmedBy: {}, inviteCode: 'x', createdAt: now, updatedAt: now });
    for (const col of ['habitDays', 'points']) {
      for (const u of ['alice', 'bob']) {
        await setDoc(doc(db, 'connections', AB, col, `${u}_${OLD}`), { sealed: S, v: 1, updatedAt: days(-80), expireAt: days(-45) });
        await setDoc(doc(db, 'connections', AB, col, `${u}_${NOW}`), { sealed: S, v: 1, updatedAt: now, expireAt: days(35) });
      }
    }
    await setDoc(doc(db, 'connections', AB, 'habitAsk', 'alice'), { sealed: S, v: 1, updatedAt: now });
  });
});

describe('achar os vencidos', () => {
  it('bob lista só os vencidos da dupla, dos dois', async () => {
    const snap = await assertSucceeds(getDocs(expired(as('bob'), 'habitDays')));
    expect(snap.docs.map((d) => d.id).sort()).toEqual([`alice_${OLD}`, `bob_${OLD}`]);
  });
  it('listar sem o filtro de vencido, ou com prazo no futuro, é recusado', async () => {
    await assertFails(getDocs(collection(as('bob'), 'connections', AB, 'habitDays')));
    await assertFails(getDocs(query(collection(as('bob'), 'connections', AB, 'habitDays'), where('expireAt', '<', days(2)))));
    await assertFails(getDocs(query(collection(as('bob'), 'connections', AB, 'habitDays'), where('expireAt', '>', days(-100)))));
  });
  it('pontos não se listam, nem os vencidos', async () => {
    await assertFails(getDocs(expired(as('bob'), 'points')));
    await assertFails(getDocs(expired(as('alice'), 'points')));
  });
  it('quem não é da conexão não lista', async () => {
    await assertFails(getDocs(expired(as('carol'), 'habitDays')));
    await assertFails(getDocs(expired(as('eve'), 'habitDays')));
  });
});

describe('apagar os vencidos', () => {
  it('bob apaga o vencido da alice (dias e pontos), mas não o da semana', async () => {
    for (const col of ['habitDays', 'points']) {
      await assertSucceeds(deleteDoc(doc(as('bob'), 'connections', AB, col, `alice_${OLD}`)));
      await assertFails(deleteDoc(doc(as('bob'), 'connections', AB, col, `alice_${NOW}`)));
    }
  });
  it('carol e eve não apagam o vencido de alice_bob', async () => {
    for (const who of ['carol', 'eve']) {
      await assertFails(deleteDoc(doc(as(who), 'connections', AB, 'habitDays', `alice_${OLD}`)));
      await assertFails(deleteDoc(doc(as(who), 'connections', AB, 'points', `bob_${OLD}`)));
    }
  });
  it('o dono continua apagando o que é dele a qualquer hora (sair da dupla, excluir a conta)', async () => {
    for (const col of ['habitDays', 'points']) await assertSucceeds(deleteDoc(doc(as('alice'), 'connections', AB, col, `alice_${NOW}`)));
  });
  it('habitAsk não vence: bob não apaga o da alice', async () => {
    await assertFails(deleteDoc(doc(as('bob'), 'connections', AB, 'habitAsk', 'alice')));
  });
  it('ninguém grava um doc já vencido pra outro apagar', async () => {
    await assertFails(setDoc(doc(as('alice'), 'connections', AB, 'habitDays', `alice_2026-W52`), { sealed: S, v: 1, updatedAt: serverTimestamp(), expireAt: days(-1) }));
  });
});
