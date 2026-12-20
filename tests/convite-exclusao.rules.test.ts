/**
 * Segurança, testes 6 e 7 (regras): convite com proposta de dupla e limpeza da dupla.
 * O convite carrega a proposta dentro de `sealed`; a dupla só existe depois que a conexão existe.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { deleteDoc, doc, Firestore, getDoc, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const S = `v1.AAAAAAAA.${'A'.repeat(200)}`;
const W = '2026-W51';
const CODE = 'C'.repeat(24);
const days = (n: number) => Timestamp.fromMillis(Date.now() + n * 864e5);
const base = () => ({ sealed: S, v: 1, updatedAt: serverTimestamp() });
const wk = () => ({ ...base(), expireAt: days(35) });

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
beforeEach(() => env.clearFirestore());

const putInvite = (expiresAt: Timestamp, usedBy: string | null = null) =>
  admin((db) => setDoc(doc(db, 'invites', CODE), {
    from: 'alice', sealed: S, mine: S, relation: 'amizade', createdAt: Timestamp.now(), expiresAt, usedBy,
  }));

async function accept(who: string) {
  const db = as(who);
  const b = writeBatch(db);
  const now = serverTimestamp();
  b.set(doc(db, 'connections', `alice_${who}`), {
    members: ['alice', who], relation: 'amizade', confirmedBy: { alice: true, [who]: true }, inviteCode: CODE, createdAt: now, updatedAt: now,
  });
  b.update(doc(db, 'invites', CODE), { usedBy: who });
  return b.commit();
}

describe('6. convite com proposta de dupla', () => {
  it('válido: aceita, e só depois a dupla pode gravar', async () => {
    await putInvite(days(7));
    await assertFails(setDoc(doc(as('bob'), 'connections', 'alice_bob', 'habitAsk', 'bob'), base())); // antes da conexão
    await assertSucceeds(accept('bob'));
    await assertSucceeds(setDoc(doc(as('bob'), 'connections', 'alice_bob', 'habitAsk', 'bob'), base()));
  });
  it('vencido: recusa, e nada da dupla grava', async () => {
    await putInvite(Timestamp.fromMillis(Date.now() - 60_000));
    await assertFails(accept('bob'));
    await assertFails(setDoc(doc(as('bob'), 'connections', 'alice_bob', 'habitAsk', 'bob'), base()));
  });
  it('já usado: o segundo não entra', async () => {
    await putInvite(days(7));
    await assertSucceeds(accept('bob'));
    await assertFails(accept('carol'));
    await assertFails(setDoc(doc(as('carol'), 'connections', 'alice_carol', 'habitDays', `carol_${W}`), wk()));
  });
  it('prazo maior que 8 dias é recusado na criação', async () => {
    const mk = (e: Timestamp) => setDoc(doc(as('alice'), 'invites', CODE), {
      from: 'alice', sealed: S, mine: S, relation: 'amizade', createdAt: serverTimestamp(), expiresAt: e, usedBy: null,
    });
    await assertFails(mk(days(30)));
    await assertSucceeds(mk(days(7)));
  });
});

describe('7. excluir: o dono apaga tudo dele; fechar a conexão apaga o dos dois', () => {
  beforeEach(() => admin(async (db) => {
    const now = Timestamp.now();
    await setDoc(doc(db, 'connections', 'alice_bob'), { members: ['alice', 'bob'], relation: 'amizade', confirmedBy: {}, inviteCode: 'x', createdAt: now, updatedAt: now });
    for (const u of ['alice', 'bob']) {
      await setDoc(doc(db, 'connections', 'alice_bob', 'habitAsk', u), { sealed: S, v: 1, updatedAt: now });
      await setDoc(doc(db, 'connections', 'alice_bob', 'habitDays', `${u}_${W}`), { sealed: S, v: 1, updatedAt: now, expireAt: days(35) });
      await setDoc(doc(db, 'connections', 'alice_bob', 'points', `${u}_${W}`), { sealed: S, v: 1, updatedAt: now, expireAt: days(35) });
    }
    await setDoc(doc(db, 'users', 'alice', 'habits', 'H'.repeat(22)), { sealed: S, v: 1, updatedAt: now });
    await setDoc(doc(db, 'users', 'alice', 'habitWeeks', W), { sealed: S, v: 1, updatedAt: now });
  }));
  it('alice apaga os próprios docs de hábito', async () => {
    const a = as('alice');
    for (const p of [['users', 'alice', 'habits', 'H'.repeat(22)], ['users', 'alice', 'habitWeeks', W],
      ['connections', 'alice_bob', 'habitAsk', 'alice'], ['connections', 'alice_bob', 'habitDays', `alice_${W}`], ['connections', 'alice_bob', 'points', `alice_${W}`]])
      await assertSucceeds(deleteDoc(doc(a, p[0], ...p.slice(1))));
  });
  it('fechar a conexão: alice apaga também os do bob no mesmo lote', async () => {
    const a = as('alice');
    const b = writeBatch(a);
    b.delete(doc(a, 'connections', 'alice_bob'));
    for (const u of ['alice', 'bob']) {
      b.delete(doc(a, 'connections', 'alice_bob', 'habitAsk', u));
      b.delete(doc(a, 'connections', 'alice_bob', 'habitDays', `${u}_${W}`));
      b.delete(doc(a, 'connections', 'alice_bob', 'points', `${u}_${W}`));
    }
    await assertSucceeds(b.commit());
  });
  it('sem fechar a conexão, alice não apaga os do bob', async () => {
    await assertFails(deleteDoc(doc(as('alice'), 'connections', 'alice_bob', 'habitDays', `bob_${W}`)));
    await assertFails(deleteDoc(doc(as('alice'), 'connections', 'alice_bob', 'habitAsk', 'bob')));
  });
  it('depois de apagado, o bob não lê nada da alice', async () => {
    await admin(async (db) => {
      await deleteDoc(doc(db, 'connections', 'alice_bob', 'habitDays', `alice_${W}`));
    });
    const s = await getDoc(doc(as('bob'), 'connections', 'alice_bob', 'habitDays', `alice_${W}`));
    if (s.exists()) throw new Error('ainda existe');
  });
});
