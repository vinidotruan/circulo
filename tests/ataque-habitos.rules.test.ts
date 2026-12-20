/**
 * Segurança: testes de ataque às regras da aba Hábitos (emulador, projeto demo). Não é a suíte do Dev.
 * alice_bob conexão; alice_carol conexão; eve estranha.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { collection, deleteDoc, doc, Firestore, getDoc, getDocs, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const AB = 'alice_bob';
const AC = 'alice_carol';
const W = '2026-W51';
const S = `v1.AAAAAAAA.${'A'.repeat(200)}`;
const days = (n: number) => Timestamp.fromMillis(Date.now() + n * 864e5);
const base = () => ({ sealed: S, v: 1, updatedAt: serverTimestamp() });
const wk = (e = 35) => ({ ...base(), expireAt: days(e) });

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const admin = (fn: (db: Firestore) => Promise<unknown>) =>
  env.withSecurityRulesDisabled(async (c) => void (await fn(c.firestore() as unknown as Firestore)));

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-seguranca-habitos',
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
  });
});

describe('quem não é da conexão', () => {
  it('eve e carol não leem nada da dupla alice_bob', async () => {
    await admin(async (db) => {
      await setDoc(doc(db, 'connections', AB, 'habitAsk', 'alice'), { sealed: S, v: 1, updatedAt: Timestamp.now() });
      await setDoc(doc(db, 'connections', AB, 'habitDays', `alice_${W}`), { sealed: S, v: 1, updatedAt: Timestamp.now(), expireAt: days(35) });
      await setDoc(doc(db, 'connections', AB, 'points', `alice_${W}`), { sealed: S, v: 1, updatedAt: Timestamp.now(), expireAt: days(35) });
    });
    for (const who of ['eve', 'carol']) {
      await assertFails(getDoc(doc(as(who), 'connections', AB, 'habitAsk', 'alice')));
      await assertFails(getDoc(doc(as(who), 'connections', AB, 'habitDays', `alice_${W}`)));
      await assertFails(getDoc(doc(as(who), 'connections', AB, 'points', `alice_${W}`)));
      await assertFails(setDoc(doc(as(who), 'connections', AB, 'habitDays', `${who}_${W}`), wk()));
    }
  });
  it('conexão que não existe: eve não cria nada', async () => {
    await assertFails(setDoc(doc(as('eve'), 'connections', 'eve_zed', 'habitDays', `eve_${W}`), wk()));
    await assertFails(setDoc(doc(as('eve'), 'connections', 'eve_zed', 'habitAsk', 'eve'), base()));
  });
});

describe('membro tentando abusar', () => {
  it('bob não escreve nem apaga em nome da alice', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'connections', AB, 'habitDays', `alice_${W}`), wk()));
    await assertSucceeds(setDoc(doc(as('alice'), 'connections', AB, 'habitAsk', 'alice'), base()));
    await assertFails(setDoc(doc(as('bob'), 'connections', AB, 'habitDays', `alice_${W}`), wk()));
    await assertFails(setDoc(doc(as('bob'), 'connections', AB, 'habitAsk', 'alice'), base()));
    await assertFails(deleteDoc(doc(as('bob'), 'connections', AB, 'habitDays', `alice_${W}`)));
    await assertFails(deleteDoc(doc(as('bob'), 'connections', AB, 'habitAsk', 'alice')));
  });
  it('ninguém lista os docs do par', async () => {
    for (const c of ['habitAsk', 'habitDays', 'points'])
      await assertFails(getDocs(collection(as('alice'), 'connections', AB, c)));
  });
  it('id torto e TTL fora do prazo são recusados', async () => {
    const ref = (id: string) => doc(as('bob'), 'connections', AB, 'habitDays', id);
    for (const id of [`bob_${W}_x`, `bob_alice_${W}`, `bob_2026-51`, 'bob', `bob_${W}x`]) await assertFails(setDoc(ref(id), wk()));
    await assertFails(setDoc(ref(`bob_${W}`), base())); // sem expireAt
    await assertFails(setDoc(ref(`bob_${W}`), wk(100)));
    await assertFails(setDoc(ref(`bob_${W}`), wk(5)));
    await assertFails(setDoc(ref(`bob_${W}`), { ...wk(), dias: 4 }));
    await assertFails(setDoc(ref(`bob_${W}`), { ...wk(), sealed: `v1.AAAAAAAA.${'A'.repeat(900)}` }));
    await assertFails(setDoc(ref(`bob_${W}`), { ...wk(), sealed: 'texto em claro' }));
  });
  it('hábito e semana só com id certo', async () => {
    await assertFails(setDoc(doc(as('alice'), 'users', 'alice', 'habitWeeks', 'semana-1'), base()));
    await assertFails(setDoc(doc(as('alice'), 'users', 'alice', 'habits', 'ler'), base()));
  });
});

describe('ranking', () => {
  it('bob só lê os pontos da alice depois de publicar os dele', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'connections', AB, 'points', `alice_${W}`), wk()));
    await assertFails(getDoc(doc(as('bob'), 'connections', AB, 'points', `alice_${W}`)));
    await assertSucceeds(setDoc(doc(as('bob'), 'connections', AB, 'points', `bob_${W}`), wk()));
    await assertSucceeds(getDoc(doc(as('bob'), 'connections', AB, 'points', `alice_${W}`)));
    // semana diferente não abre
    await assertFails(getDoc(doc(as('bob'), 'connections', AB, 'points', `alice_2026-W50`)));
  });
  it('reescrita antes de 20 h é recusada', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'connections', AB, 'points', `bob_${W}`), wk()));
    await assertFails(setDoc(doc(as('bob'), 'connections', AB, 'points', `bob_${W}`), wk()));
  });
  it('ACHADO: apagar e criar de novo pula o limite de 20 h', async () => {
    const ref = doc(as('bob'), 'connections', AB, 'points', `bob_${W}`);
    await assertSucceeds(setDoc(ref, wk()));
    await assertSucceeds(deleteDoc(ref));
    const r = await setDoc(ref, wk()).then(() => 'passou', () => 'barrado');
    expect(r).toBe('passou'); // documenta o comportamento atual
  });
});
