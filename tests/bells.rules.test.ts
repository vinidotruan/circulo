/** Regras do sininho do widget (firestore.rules): `bells/{endereço}` e `connections/{a_b}/bell/{uid}`. */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { collection, deleteDoc, doc, Firestore, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from '../src/app/core/fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const AB = 'alice_bob';
const ADDRESS = '0123456789abcdef0123456789abcdef';
const OTHER = 'f'.repeat(32);

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const anon = () => env.unauthenticatedContext().firestore() as unknown as Firestore;
const admin = (fn: (db: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (c) => void (await fn(c.firestore() as unknown as Firestore)));
const ring = (db: Firestore, address = ADDRESS, data: object = { at: serverTimestamp() }) => setDoc(doc(db, 'bells', address), data);
const myBell = (db: Firestore, uid: string) => doc(db, 'connections', AB, 'bell', uid);

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-circulo-bells-test', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await admin(async (db) => {
    await setDoc(doc(db, 'connections', AB), {
      members: ['alice', 'bob'], relation: 'namoro', confirmedBy: { alice: true, bob: true }, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'connections', AB, 'bell', 'bob'), { address: ADDRESS });
    await setDoc(doc(db, 'bells', ADDRESS), { at: Timestamp.now() });
  });
});

describe('sininho: a hora', () => {
  it('lê sem login só quem sabe o endereço, e ninguém lista', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'bells', ADDRESS)));
    await assertFails(getDoc(doc(anon(), 'bells', 'curto')));
    await assertFails(getDocs(collection(anon(), 'bells')));
    await assertFails(getDocs(collection(as('alice'), 'bells')));
  });

  it('toca só com login e só com a hora do servidor', async () => {
    await assertSucceeds(ring(as('alice')));
    await assertSucceeds(ring(as('alice'), OTHER));
    await assertFails(ring(anon()));
    await assertFails(ring(as('alice'), ADDRESS, { at: Timestamp.fromMillis(0) }));
    await assertFails(ring(as('alice'), ADDRESS, {}));
    await assertFails(ring(as('alice'), 'curto'));
  });

  it('não guarda conteúdo nem quem mandou', async () => {
    await assertFails(ring(as('alice'), ADDRESS, { at: serverTimestamp(), texto: 'oi' }));
    await assertFails(ring(as('alice'), ADDRESS, { at: serverTimestamp(), from: 'alice' }));
  });

  it('sem login não apaga', async () => {
    await assertFails(deleteDoc(doc(anon(), 'bells', ADDRESS)));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'bells', ADDRESS)));
  });
});

describe('sininho: o endereço', () => {
  it('só os dois leem; criar, só com o namoro confirmado', async () => {
    await assertSucceeds(getDoc(myBell(as('alice'), 'bob')));
    await assertSucceeds(getDoc(myBell(as('bob'), 'bob')));
    await assertFails(getDoc(myBell(as('eve'), 'bob')));
    await assertFails(getDoc(myBell(anon(), 'bob')));
    await admin((db) => updateDoc(doc(db, 'connections', AB), { confirmedBy: { alice: true } }));
    await assertFails(setDoc(myBell(as('bob'), 'bob'), { address: OTHER }));
  });

  it('cada um cria só o seu, no formato certo', async () => {
    await assertSucceeds(setDoc(myBell(as('alice'), 'alice'), { address: OTHER }));
    await assertFails(setDoc(myBell(as('alice'), 'bob'), { address: OTHER }));
    await assertFails(setDoc(myBell(as('eve'), 'eve'), { address: OTHER }));
    await assertFails(setDoc(myBell(as('alice'), 'alice'), { address: 'curto' }));
    await assertFails(setDoc(myBell(as('alice'), 'alice'), { address: OTHER, nome: 'Alice' }));
  });

  it('qualquer um dos dois apaga, e mais ninguém', async () => {
    await assertFails(deleteDoc(myBell(as('eve'), 'bob')));
    await assertFails(deleteDoc(myBell(anon(), 'bob')));
    await assertSucceeds(deleteDoc(myBell(as('alice'), 'bob')));
  });

  it('desfazer leva os endereços dos dois junto com a conexão, existam ou não', async () => {
    const db = as('alice');
    const batch = writeBatch(db);
    for (const part of ['wants', 'intimate', 'facts', 'bell']) for (const uid of ['alice', 'bob']) batch.delete(doc(db, 'connections', AB, part, uid));
    batch.delete(doc(db, 'connections', AB));
    await assertSucceeds(batch.commit());
    await assertSucceeds(deleteDoc(doc(db, 'bells', ADDRESS)));
  });
});
