/**
 * Cria (ou volta ao estado inicial) as contas demo do Círculo. Só nos emuladores locais (npm run emulators):
 *
 *   npm run seed:emulators
 *
 * Entra como cada conta demo e grava pelas mesmas regras do app, sem chave de administrador.
 * Tudo vai cifrado, com a mesma biblioteca do app. O código de recuperação das contas demo é fixo.
 * Precisa do Node 22.18 ou mais novo (roda TypeScript direto).
 */
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, query, serverTimestamp, setDoc,
  terminate, where, writeBatch, type DocumentReference, type Firestore,
} from 'firebase/firestore';
import { exportPublicKey, lockIdentity, newIdentity, Pair, ready, sealMine, unlockIdentity, type Identity, type PairKind } from '../src/app/core/e2e/e2e.ts';
import { DEMO_ACCOUNTS, environment } from '../src/environments/environment.emulators.ts';

if (process.argv[2] !== 'emulators') throw new Error('Use: seed-demo.mts emulators');
const config = { apiKey: 'demo', projectId: environment.firebase!.projectId };
if (!config.projectId.startsWith('demo-')) throw new Error(`"${config.projectId}" não é projeto demo-. Parei sem gravar nada.`);
const local = true;

interface Demo { uid: string; name: string; username: string; db: Firestore; id: Identity }
type Relation = 'namoro' | 'amizade';

const pairId = (a: Demo, b: Demo) => (a.uid < b.uid ? `${a.uid}_${b.uid}` : `${b.uid}_${a.uid}`);
const now = serverTimestamp;

async function enter(a: (typeof DEMO_ACCOUNTS)[number]): Promise<Demo> {
  const app = initializeApp(config!, a.username);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (local) {
    connectAuthEmulator(auth, 'http://localhost:9199', { disableWarnings: true });
    connectFirestoreEmulator(db, 'localhost', 8181);
  }
  const email = `${a.username}@usuarios.circulo.app`;
  // Tenta criar primeiro: se já existe, entra.
  const cred = await createUserWithEmailAndPassword(auth, email, a.password).catch((e) => {
    if (e.code === 'auth/email-already-in-use') return signInWithEmailAndPassword(auth, email, a.password);
    throw e;
  });
  const { uid } = cred.user;
  const locked = (await getDoc(doc(db, 'lockedKeys', uid))).data()?.['locked'] as string | undefined;
  let id = newIdentity(uid);
  try {
    // A mesma chave de antes: quem já entrou nesta conta em algum aparelho continua entrando.
    if (locked) id = unlockIdentity(uid, locked, a.code);
  } catch {
    console.warn(`@${a.username}: alguém trocou o código. Criei outra chave.`);
  }
  await setDoc(doc(db, 'lockedKeys', uid), { locked: lockIdentity(id, a.code), updatedAt: now() });
  await setDoc(doc(db, 'publicKeys', uid), { key: exportPublicKey(id), updatedAt: now() });
  return { uid, name: a.name, username: a.username, db, id };
}

/** Apaga tudo que é da conta, inclusive conexões e hábitos que alguém criou com ela durante os testes. */
async function clean(me: Demo): Promise<void> {
  const { db, uid } = me;
  const found = await Promise.all([
    getDocs(query(collection(db, 'requests'), where('from', '==', uid))),
    getDocs(query(collection(db, 'requests'), where('to', '==', uid))),
    getDocs(query(collection(db, 'invites'), where('from', '==', uid))),
    getDocs(collection(db, 'users', uid, 'blocks')),
    getDocs(collection(db, 'users', uid, 'keys')),
    getDocs(collection(db, 'users', uid, 'habits')),
    getDocs(collection(db, 'users', uid, 'habitWeeks')),
  ]);
  for (const ref of found.flatMap((s) => s.docs.map((d) => d.ref as DocumentReference))) await deleteDoc(ref);
  for (const c of (await getDocs(query(collection(db, 'connections'), where('members', 'array-contains', uid)))).docs) {
    const batch = writeBatch(db);
    for (const m of c.data()['members'] as string[]) for (const sub of ['names', 'habitAsk']) batch.delete(doc(c.ref, sub, m));
    batch.delete(c.ref);
    await batch.commit();
  }
  await setDoc(doc(db, 'users', uid), { sealed: sealMine(me.id, 'profile', `users/${uid}`, { name: me.name, labels: {} }), updatedAt: now() });
  await setDoc(doc(db, 'usernames', me.username), { uid, updatedAt: now() });
}

/** Cifra como o app faz: só `me` e `other` abrem. */
const between = (me: Demo, other: Demo) => new Pair(me.id, other.uid, other.id.publicKey);
const sealFor = (me: Demo, other: Demo, kind: PairKind, path: string, value: unknown) => between(me, other).seal(kind, path, value);

async function ask(from: Demo, to: Demo, relation: Relation): Promise<void> {
  const path = `requests/${pairId(from, to)}`;
  await setDoc(doc(from.db, path), {
    from: from.uid, to: to.uid, fromName: `@${from.username}`, sealed: sealFor(from, to, 'name', path, from.name), fromUsername: from.username, toUsername: to.username, relation, createdAt: now(),
  });
}

async function connect(from: Demo, to: Demo, relation: Relation): Promise<void> {
  await ask(from, to, relation);
  const batch = writeBatch(to.db);
  batch.set(doc(to.db, 'connections', pairId(from, to)), {
    members: [from.uid, to.uid], relation, confirmedBy: { [from.uid]: true, [to.uid]: true }, createdAt: now(), updatedAt: now(),
  });
  batch.delete(doc(to.db, 'requests', pairId(from, to)));
  await batch.commit();
  for (const [me, other] of [[from, to], [to, from]]) {
    const path = `connections/${pairId(from, to)}/names/${me.uid}`;
    await setDoc(doc(me.db, path), { sealed: sealFor(me, other, 'name', path, me.name), updatedAt: now() });
  }
}

await ready();
const all: Demo[] = [];
for (const a of DEMO_ACCOUNTS) all.push(await enter(a));
for (const d of all) await clean(d);
const who = (u: string) => all.find((d) => d.username === u)!;
const [mari, ana, pedro, caio] = ['mari.demo', 'ana.demo', 'pedro.demo', 'caio.demo'].map(who);

await connect(ana, mari, 'amizade');
await connect(pedro, mari, 'amizade');
await ask(caio, mari, 'amizade');

await Promise.all(all.map((d) => terminate(d.db)));
console.log(`Pronto em ${config.projectId}: ${all.map((d) => `@${d.username}`).join(', ')}`);
process.exit(0);
