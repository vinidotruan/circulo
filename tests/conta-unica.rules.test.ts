/**
 * Conta única (20/12): o Círculo mora em apps/circulo, dentro do banco do Moodômetro (firestore.rules = Moodômetro + bloco).
 * Confere que os dois apps não se misturam: caminhos fora do bloco seguem fechados e a chave de um não cobre a do outro.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import * as raw from 'firebase/firestore';
import { doc, getDoc, setDoc, serverTimestamp, type Firestore } from '../src/app/core/fs';

let env: RulesTestEnvironment;
const as = (uid: string): Firestore =>
  env.authenticatedContext(uid, { email: `${uid}@usuarios.moodometro.app` }).firestore() as unknown as Firestore;
const KEY = 'A'.repeat(43);

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-circulo-conta-unica', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

describe('conta única: Círculo em apps/circulo', () => {
  it('a chave pública do Círculo e a do Moodômetro são documentos separados, cada um só do dono', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'publicKeys', 'alice'), { key: KEY, updatedAt: serverTimestamp() }));
    // A do Moodômetro (fora de apps/circulo) não existe por causa do Círculo.
    const mm = await getDoc(raw.doc(as('alice') as unknown as raw.Firestore, 'publicKeys', 'alice'));
    if (mm.exists()) throw new Error('a chave do Círculo apareceu no lugar da do Moodômetro');
    await assertFails(setDoc(doc(as('bob'), 'publicKeys', 'alice'), { key: KEY, updatedAt: serverTimestamp() }));
  });

  it('o @ do Círculo só pode ser de quem tem o mesmo usuário no login do Moodômetro', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'usernames', 'alice'), { uid: 'alice', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('bob'), 'usernames', 'carol'), { uid: 'bob', updatedAt: serverTimestamp() }));
    const old = env.authenticatedContext('dani', { email: 'dani@usuarios.circulo.app' }).firestore() as unknown as Firestore;
    await assertFails(setDoc(doc(old, 'usernames', 'dani'), { uid: 'dani', updatedAt: serverTimestamp() }));
  });

  it('nada fora das coleções do bloco: nem o doc apps/circulo, nem outro app, nem coleção nova', async () => {
    const db = as('alice') as unknown as raw.Firestore;
    await assertFails(raw.setDoc(raw.doc(db, 'apps', 'circulo'), { x: 1 }));
    await assertFails(raw.getDoc(raw.doc(db, 'apps', 'circulo')));
    await assertFails(raw.setDoc(raw.doc(db, 'apps', 'outro', 'users', 'alice'), { x: 1 }));
    await assertFails(raw.setDoc(raw.doc(db, 'apps', 'circulo', 'qualquer', 'alice'), { x: 1 }));
    await assertFails(raw.getDoc(raw.doc(db, 'apps', 'circulo', 'qualquer', 'alice')));
  });

  it('sem login, nada do Círculo abre', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await raw.setDoc(raw.doc(ctx.firestore() as unknown as raw.Firestore, 'apps/circulo/users/alice'), { updatedAt: raw.Timestamp.now() });
    });
    const anon = env.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(anon, 'users', 'alice')));
    await assertSucceeds(getDoc(doc(as('alice'), 'users', 'alice')));
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice')));
  });
});
