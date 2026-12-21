/**
 * Regras da aba Hábitos (Círculo) contra o emulador:  npm run test:rules
 * alice e bob são conexão (namoro); alice e carol (amizade); eve é estranha.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { collection, deleteDoc, doc, Firestore, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, writeBatch } from '../src/app/core/fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const AB = 'alice_bob';
const AC = 'alice_carol';
const WEEK = '2026-W51';
const HID = 'H'.repeat(22);
const S = `v1.AAAAAAAA.${'A'.repeat(200)}`;
const days = (n: number) => Timestamp.fromMillis(Date.now() + n * 24 * 3600 * 1000);
const habit = () => ({ sealed: S, v: 1, updatedAt: serverTimestamp() });
const weekDoc = (expire = 35) => ({ ...habit(), expireAt: days(expire) });

let env: RulesTestEnvironment;
const as = (uid: string): Firestore =>
  env.authenticatedContext(uid, { email: `${uid}@usuarios.moodometro.app` }).firestore() as unknown as Firestore;
const admin = (fn: (db: Firestore) => Promise<unknown>) =>
  env.withSecurityRulesDisabled(async (ctx) => void (await fn(ctx.firestore() as unknown as Firestore)));

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-circulo-habitos-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await admin(async (db) => {
    const now = Timestamp.now();
    await setDoc(doc(db, 'connections', AB), {
      members: ['alice', 'bob'], relation: 'namoro', confirmedBy: { alice: true, bob: true }, inviteCode: 'x', createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'connections', AC), {
      members: ['alice', 'carol'], relation: 'amizade', confirmedBy: { alice: true, carol: true }, inviteCode: 'y', createdAt: now, updatedAt: now,
    });
  });
});

describe('hábitos e semanas (só meus)', () => {
  it('só o dono grava, lê e lista', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'users', 'alice', 'habits', HID), habit()));
    await assertSucceeds(setDoc(doc(as('alice'), 'users', 'alice', 'habitWeeks', WEEK), habit()));
    await assertSucceeds(getDocs(collection(as('alice'), 'users', 'alice', 'habits')));
    for (const who of ['bob', 'carol', 'eve']) {
      await assertFails(getDoc(doc(as(who), 'users', 'alice', 'habits', HID)));
      await assertFails(getDocs(collection(as(who), 'users', 'alice', 'habits')));
      await assertFails(getDoc(doc(as(who), 'users', 'alice', 'habitWeeks', WEEK)));
      await assertFails(getDocs(collection(as(who), 'users', 'alice', 'habitWeeks')));
      await assertFails(setDoc(doc(as(who), 'users', 'alice', 'habits', HID), habit()));
    }
  });
  it('recusa campo em claro, hora falsa, versão errada, id ruim e cifra grande', async () => {
    const ref = doc(as('alice'), 'users', 'alice', 'habits', HID);
    for (const extra of [{ name: 'Ler' }, { count: 3 }, { date: '2026-12-19' }, { points: 1 }, { habitId: 'x' }])
      await assertFails(setDoc(ref, { ...habit(), ...extra }));
    await assertFails(setDoc(ref, { ...habit(), updatedAt: Timestamp.fromMillis(0) }));
    await assertFails(setDoc(ref, { ...habit(), v: 2 }));
    await assertFails(setDoc(ref, { sealed: 'Ler antes de dormir', v: 1, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('alice'), 'users', 'alice', 'habits', 'ler-antes-de-dormir'), habit()));
    await assertFails(setDoc(ref, { ...habit(), sealed: `v1.A.${'A'.repeat(900)}` }));
    await assertFails(setDoc(doc(as('alice'), 'users', 'alice', 'habitWeeks', '19-12-2026'), habit()));
  });
});

describe('dupla: habitAsk e habitDays', () => {
  const ask = (who: string, conn = AB, uid = who) => doc(as(who), 'connections', conn, 'habitAsk', uid);
  const day = (who: string, conn = AB, owner = who, week = WEEK) => doc(as(who), 'connections', conn, 'habitDays', `${owner}_${week}`);

  it('membro grava o seu e o outro membro lê; estranho não', async () => {
    await assertSucceeds(setDoc(ask('alice'), habit()));
    await assertSucceeds(setDoc(day('alice'), weekDoc()));
    await assertSucceeds(getDoc(ask('bob', AB, 'alice')));
    await assertSucceeds(getDoc(day('bob', AB, 'alice')));
    for (const who of ['carol', 'eve']) {
      await assertFails(getDoc(ask(who, AB, 'alice')));
      await assertFails(getDoc(day(who, AB, 'alice')));
    }
  });
  it('ninguém lista os dias do par (sem varrer semanas)', async () => {
    await assertSucceeds(setDoc(day('alice'), weekDoc()));
    await assertFails(getDocs(collection(as('bob'), 'connections', AB, 'habitDays')));
  });
  it('membro não grava com o uid do outro nem em conexão que não é dele', async () => {
    await assertFails(setDoc(ask('bob', AB, 'alice'), habit()));
    await assertFails(setDoc(day('bob', AB, 'alice'), weekDoc()));
    await assertFails(setDoc(day('eve', AB, 'eve'), weekDoc()));
    await assertFails(setDoc(day('bob', AC, 'bob'), weekDoc()));
  });
  it('habitDays exige prazo de 35 dias, semana válida e nada em claro', async () => {
    await assertFails(setDoc(day('alice'), habit()));
    await assertFails(setDoc(day('alice'), weekDoc(400)));
    await assertFails(setDoc(day('alice', AB, 'alice', '2026-12-19'), weekDoc()));
    await assertFails(setDoc(day('alice'), { ...weekDoc(), bits: [1, 0, 1] }));
    await assertFails(setDoc(day('alice'), { ...weekDoc(), updatedAt: Timestamp.fromMillis(0) }));
  });
  it('sair da dupla: o dono apaga os seus; o outro não apaga os dele', async () => {
    await assertSucceeds(setDoc(day('alice'), weekDoc()));
    await assertSucceeds(setDoc(ask('alice'), habit()));
    await assertFails(deleteDoc(day('bob', AB, 'alice')));
    await assertFails(deleteDoc(ask('bob', AB, 'alice')));
    await assertSucceeds(deleteDoc(day('alice')));
    await assertSucceeds(deleteDoc(ask('alice')));
  });
  it('desfazer a conexão leva a dupla dos dois no mesmo lote (como o leave do app), existam ou não', async () => {
    await assertSucceeds(setDoc(ask('bob'), habit()));
    await assertSucceeds(setDoc(day('bob'), weekDoc()));
    const db = as('alice');
    const paths = ['alice', 'bob'].flatMap((u) => [`habitAsk/${u}`, `habitDays/${u}_${WEEK}`, `points/${u}_${WEEK}`, `habitDays/${u}_2026-W46`]);
    const loose = writeBatch(db);
    paths.forEach((p) => loose.delete(doc(db, `connections/${AB}/${p}`)));
    await assertFails(loose.commit());
    const batch = writeBatch(db);
    paths.forEach((p) => batch.delete(doc(db, `connections/${AB}/${p}`)));
    batch.delete(doc(db, 'connections', AB));
    await assertSucceeds(batch.commit());
    await admin(async (adb) => {
      for (const p of paths) if ((await getDoc(doc(adb, `connections/${AB}/${p}`))).exists()) throw new Error(`sobrou ${p}`);
    });
  });
});

describe('ranking opcional: points', () => {
  const pts = (who: string, owner = who, conn = AB) => doc(as(who), 'connections', conn, 'points', `${owner}_${WEEK}`);

  it('só vê os pontos do outro quem publicou os seus nesta semana', async () => {
    await assertSucceeds(setDoc(pts('alice'), weekDoc()));
    await assertFails(getDoc(pts('bob', 'alice')));
    await assertSucceeds(setDoc(pts('bob'), weekDoc()));
    await assertSucceeds(getDoc(pts('bob', 'alice')));
    await assertSucceeds(getDoc(pts('alice', 'bob')));
    await assertFails(getDoc(pts('eve', 'alice')));
  });
  it('reescrever só 1 vez por dia', async () => {
    await assertSucceeds(setDoc(pts('alice'), weekDoc()));
    await assertFails(setDoc(pts('alice'), weekDoc()));
    await admin((db) => setDoc(doc(db, 'connections', AB, 'points', `alice_${WEEK}`),
      { sealed: S, v: 1, updatedAt: Timestamp.fromMillis(Date.now() - 21 * 3600 * 1000), expireAt: days(35) }));
    await assertSucceeds(setDoc(pts('alice'), weekDoc()));
  });
  it('não grava com o uid do outro nem pontos em claro', async () => {
    await assertFails(setDoc(pts('bob', 'alice'), weekDoc()));
    await assertFails(setDoc(pts('alice'), { ...weekDoc(), points: 23 }));
  });
});

describe('hábito com quantidade (21/12): nada de quantidade, unidade ou meta em claro', () => {
  const CLEAR = [{ unit: 'ml' }, { goal: { n: 2000, per: 'dia' } }, { steps: [250, 500] }, { value: 1250 }, { amount: 1.5 }, { u: 'copos' }, { done: 1250, goalN: 2000 }];
  it('habits, habitWeeks, habitAsk e habitDays recusam esses campos ao lado da cifra', async () => {
    const refs = [
      doc(as('alice'), 'users', 'alice', 'habits', HID),
      doc(as('alice'), 'users', 'alice', 'habitWeeks', WEEK),
      doc(as('alice'), 'connections', AB, 'habitAsk', 'alice'),
    ];
    for (const ref of refs) {
      await assertSucceeds(setDoc(ref, habit()));
      for (const extra of CLEAR) await assertFails(setDoc(ref, { ...habit(), ...extra }));
    }
    const dayRef = doc(as('alice'), 'connections', AB, 'habitDays', `alice_${WEEK}`);
    for (const extra of CLEAR) await assertFails(setDoc(dayRef, { ...weekDoc(), ...extra }));
  });
  it('a cifra do hábito com meta e 3 botões cabe no limite de sempre (não precisou afrouxar)', async () => {
    // Degrau habit de 512 B cifrado = 24 nonce + 528 = 552 B → 736 letras base64 + prefixo; o limite da regra continua o mesmo.
    await assertSucceeds(setDoc(doc(as('alice'), 'users', 'alice', 'habits', HID), { ...habit(), sealed: `v1.AAAAAAAA.${'A'.repeat(736)}` }));
  });
});
