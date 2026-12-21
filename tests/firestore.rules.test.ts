/**
 * Testes das regras do Firestore (firestore.rules).
 * Rodam contra o emulador:  npm run test:rules
 *
 * Personagens: alice e bob namoram; carol é amiga da alice; eve é estranha.
 */
// Consulta de grupo: o app do Círculo não faz mais (core/fs.ts recusa); aqui ela prova que a do Moodômetro não acha o Círculo.
import { collectionGroup } from 'firebase/firestore';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  deleteDoc,
  deleteField,
  doc,
  Firestore,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  collection,
  query,
  where,
  getDocs,
  addDoc,
  orderBy,
  limit,
} from '../src/app/core/fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const AB = pairId('alice', 'bob');
const AC = pairId('alice', 'carol');
const CODE = 'abcdefghijkmnpqrstuvw'; // 21 chars
const inAWeek = () => Timestamp.fromMillis(Date.now() + 6 * 24 * 3600 * 1000);

/** Conteúdo cifrado, de mentira: as regras só conferem o formato. */
const S = `v1.AAAAAAAA.${'A'.repeat(200)}`;
const COMMIT = 'A'.repeat(43);
const sealed = () => ({ sealed: S, updatedAt: serverTimestamp() });
const jpeg = (chars: number) => 'data:image/jpeg;base64,' + 'A'.repeat(chars - 23);

let env: RulesTestEnvironment;
const as = (uid: string): Firestore =>
  env.authenticatedContext(uid, { email: `${uid}@usuarios.moodometro.app` }).firestore() as unknown as Firestore;
const anon = (): Firestore => env.unauthenticatedContext().firestore() as unknown as Firestore;

/** Estado base, gravado sem regras. */
async function seed(extra?: (db: Firestore) => Promise<void>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    for (const [uid, name] of [['alice', 'Alice'], ['bob', 'Bob'], ['carol', 'Carol'], ['eve', 'Eve']]) {
      await setDoc(doc(db, 'users', uid), { name });
      await setDoc(doc(db, 'usernames', uid), { uid, updatedAt: Timestamp.now() });
    }
    await setDoc(doc(db, 'connections', AB), {
      members: ['alice', 'bob'], relation: 'namoro', confirmedBy: { alice: true, bob: true },
      inviteCode: 'x', createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'connections', AC), {
      members: ['alice', 'carol'], relation: 'amizade', confirmedBy: { alice: true, carol: true },
      inviteCode: 'y', createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'statuses', 'alice'), {
      mood: 'alegre', note: 'oi', topics: [], viewers: ['bob'], sharedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'connections', AB, 'intimate', 'bob'), { values: { sexo: 70 }, updatedAt: Timestamp.now() });
    await setDoc(doc(db, 'connections', AB, 'wants', 'bob'), { values: { carinho: 80 }, updatedAt: Timestamp.now() });
    if (extra) await extra(db);
  });
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-circulo-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

// ------------------------------------------------------------------
describe('users', () => {
  it('só o dono lê o próprio perfil, mesmo o que ainda está aberto', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users', 'alice')));
    for (const who of ['bob', 'carol', 'eve']) await assertFails(getDoc(doc(as(who), 'users', 'alice')));
    await assertFails(getDoc(doc(anon(), 'users', 'alice')));
  });
  it('só escreve o próprio, cifrado e sem nada ao lado', async () => {
    const ref = doc(as('alice'), 'users', 'alice');
    await assertSucceeds(setDoc(ref, sealed()));
    await assertFails(setDoc(doc(as('eve'), 'users', 'alice'), sealed()));
    await assertFails(setDoc(ref, { ...sealed(), admin: true }));
    await assertFails(setDoc(ref, { ...sealed(), name: 'Alice' }));
    await assertFails(setDoc(ref, { ...sealed(), updatedAt: Timestamp.fromMillis(0) }));
    await assertFails(setDoc(ref, { ...sealed(), sealed: `v1.A.${'A'.repeat(6000)}` }));
  });
});

// ------------------------------------------------------------------
describe('fotos de humor', () => {
  const ref = (who: string, owner: string, mood = 'M'.repeat(22)) => doc(as(who), 'users', owner, 'moodPhotos', mood);

  it('só o dono lê, lista, grava e apaga; nem quem vê o humor lê daqui', async () => {
    await assertSucceeds(setDoc(ref('alice', 'alice'), sealed()));
    await assertSucceeds(getDoc(ref('alice', 'alice')));
    await assertSucceeds(getDocs(collection(as('alice'), 'users', 'alice', 'moodPhotos')));
    for (const who of ['bob', 'carol', 'eve']) {
      await assertFails(getDoc(ref(who, 'alice')));
      await assertFails(getDoc(ref(who, 'alice', 'N'.repeat(22)))); // nem descobre que não existe
      await assertFails(getDocs(collection(as(who), 'users', 'alice', 'moodPhotos')));
      await assertFails(setDoc(ref(who, 'alice'), sealed()));
      await assertFails(deleteDoc(ref(who, 'alice')));
    }
    await assertSucceeds(deleteDoc(ref('alice', 'alice')));
  });
  it('o nome do documento não diz o humor, e foto mesmo não entra', async () => {
    for (const id of ['carente', 'c-novo', 'M'.repeat(23)]) await assertFails(setDoc(ref('alice', 'alice', id), sealed()));
    for (const p of [jpeg(2000), 'https://exemplo.com/foto.jpg', 123, '', `v1.A.${'A'.repeat(800)}`]) await assertFails(setDoc(ref('alice', 'alice'), { ...sealed(), sealed: p }));
    await assertFails(setDoc(ref('alice', 'alice'), { ...sealed(), photo: jpeg(2000) }));
    await assertFails(setDoc(ref('alice', 'alice'), { sealed: S }));
    await assertFails(setDoc(ref('alice', 'alice'), { ...sealed(), updatedAt: Timestamp.fromMillis(0) }));
  });
});

// ------------------------------------------------------------------
describe('statuses', () => {
  const status = () => ({ sealed: S, sharedAt: serverTimestamp() });

  it('só o dono lê, mesmo o que ainda está aberto e com a pessoa em viewers', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'statuses', 'alice')));
    for (const who of ['bob', 'carol', 'eve']) await assertFails(getDoc(doc(as(who), 'statuses', 'alice')));
    await assertFails(getDoc(doc(as('alice'), 'statuses', 'carol'))); // nem descobre que não existe
  });
  it('listar status é proibido', async () => {
    await assertFails(getDocs(query(collection(as('bob'), 'statuses'), where('viewers', 'array-contains', 'bob'))));
  });
  it('só escreve o próprio, cifrado, e a hora não passa da de agora', async () => {
    const ref = doc(as('bob'), 'statuses', 'bob');
    await assertSucceeds(setDoc(ref, status()));
    // Cifrar de novo pra mais alguém mantém a hora em que foi marcado.
    await assertSucceeds(setDoc(ref, { ...status(), sharedAt: Timestamp.fromMillis(1_700_000_000_000) }));
    await assertFails(setDoc(ref, { ...status(), sharedAt: Timestamp.fromMillis(Date.now() + 3_600_000) }));
    await assertFails(setDoc(ref, { ...status(), viewers: ['alice'] }));
    await assertFails(setDoc(doc(as('eve'), 'statuses', 'bob'), status()));
  });
});

// ------------------------------------------------------------------
describe('foto de perfil', () => {
  // Cifrada pra cada conexão, em connections/{a_b}/faces/{uid}. A antiga, aberta, em users/{uid}/moodPhotos/perfil.
  const face = (who: string, owner = 'alice', conn = AC) => doc(as(who), 'connections', conn, 'faces', owner);
  const sealedFace = (extra: object = {}) => ({ sealed: S, commit: COMMIT, updatedAt: serverTimestamp(), ...extra });
  const old = (who: string, owner = 'alice') => doc(as(who), 'users', owner, 'moodPhotos', 'perfil');

  it('cifrada pra cada conexão: os dois leem, estranho não; só o dono grava e tira a sua', async () => {
    await assertSucceeds(setDoc(face('alice'), sealedFace()));
    for (const who of ['alice', 'carol']) await assertSucceeds(getDoc(face(who)));
    for (const who of ['bob', 'eve']) await assertFails(getDoc(face(who)));
    await assertFails(getDoc(doc(anon(), 'connections', AC, 'faces', 'alice')));
    await assertFails(setDoc(face('carol'), sealedFace()));
    await assertFails(deleteDoc(face('carol')));
    await assertFails(setDoc(face('eve', 'eve'), sealedFace()));
    await assertSucceeds(setDoc(face('alice'), sealedFace({ sealed: `${S}B` })));
    await assertSucceeds(deleteDoc(face('alice')));
  });

  it('foto aberta, sem compromisso, grande demais, campo a mais ou hora inventada: recusa', async () => {
    await assertFails(setDoc(face('alice'), { photo: jpeg(2000), updatedAt: serverTimestamp() }));
    await assertFails(setDoc(face('alice'), { sealed: S, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(face('alice'), sealedFace({ commit: 'curto' })));
    await assertFails(setDoc(face('alice'), sealedFace({ sealed: `v1.A.${'A'.repeat(50_000)}` })));
    await assertFails(setDoc(face('alice'), sealedFace({ photo: jpeg(2000) })));
    await assertFails(setDoc(face('alice'), sealedFace({ updatedAt: Timestamp.fromMillis(0) })));
  });

  it('desfazer a conexão (ou bloquear) apaga a dos dois no mesmo batch e fecha na hora', async () => {
    await assertSucceeds(setDoc(face('alice'), sealedFace()));
    await assertSucceeds(setDoc(face('carol', 'carol'), sealedFace()));
    await assertFails(deleteDoc(face('alice', 'carol')));
    const db = as('alice');
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', 'alice', 'blocks', 'carol'), { sealed: S, createdAt: serverTimestamp() });
    for (const part of ['wants', 'intimate', 'facts', 'bell', 'faces']) for (const uid of ['alice', 'carol']) batch.delete(doc(db, 'connections', AC, part, uid));
    batch.delete(doc(db, 'connections', AC));
    await assertSucceeds(batch.commit());
    await assertFails(getDoc(face('carol')));
  });

  it('a antiga, aberta: ninguém mais lê, só o dono, que cifra e apaga; e não se grava de novo', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'users', 'alice', 'moodPhotos', 'perfil'), { photo: jpeg(2000), updatedAt: Timestamp.now() });
    });
    for (const who of ['bob', 'carol', 'eve']) await assertFails(getDoc(old(who)));
    await assertSucceeds(getDoc(old('alice')));
    await assertFails(setDoc(old('alice'), { photo: jpeg(2000), updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(old('carol')));
    await assertSucceeds(deleteDoc(old('alice')));
  });
});

// ------------------------------------------------------------------
describe('convites', () => {
  const invite = (from = 'alice', relation = 'amizade') => ({
    from, sealed: S, mine: S, relation,
    createdAt: serverTimestamp(), expiresAt: inAWeek(), usedBy: null,
  });

  it('cria convite próprio; código curto, outra pessoa ou validade longa falham', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'invites', CODE), invite()));
    await assertFails(setDoc(doc(as('alice'), 'invites', 'curto'), invite()));
    await assertFails(setDoc(doc(as('alice'), 'invites', CODE + 'b'), invite('bob')));
    await assertFails(setDoc(doc(as('alice'), 'invites', CODE + 'c'), {
      ...invite(), expiresAt: Timestamp.fromMillis(Date.now() + 30 * 24 * 3600 * 1000),
    }));
  });

  it('quem tem o código lê; listar só os próprios', async () => {
    await setDoc(doc(as('alice'), 'invites', CODE), invite());
    await assertSucceeds(getDoc(doc(as('eve'), 'invites', CODE)));
    await assertSucceeds(getDocs(query(collection(as('alice'), 'invites'), where('from', '==', 'alice'))));
    await assertFails(getDocs(query(collection(as('eve'), 'invites'), where('from', '==', 'alice'))));
  });

  async function accept(db: Firestore, uid: string, from: string, relation: string, code = CODE) {
    const b = writeBatch(db);
    b.set(doc(db, 'connections', pairId(uid, from)), {
      members: [uid, from], relation, confirmedBy: { [uid]: true, [from]: true },
      inviteCode: code, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    b.update(doc(db, 'invites', code), { usedBy: uid });
    return b.commit();
  }

  it('aceitar cria a conexão e marca o convite no mesmo batch', async () => {
    await setDoc(doc(as('alice'), 'invites', CODE), invite());
    await assertSucceeds(accept(as('eve'), 'eve', 'alice', 'amizade'));
  });

  it('não dá pra aceitar trocando a relação (amizade → namoro)', async () => {
    await setDoc(doc(as('alice'), 'invites', CODE), invite());
    await assertFails(accept(as('eve'), 'eve', 'alice', 'namoro'));
  });

  it('não dá pra criar conexão sem marcar o convite, nem reusar', async () => {
    await setDoc(doc(as('alice'), 'invites', CODE), invite());
    const db = as('eve');
    await assertFails(setDoc(doc(db, 'connections', pairId('eve', 'alice')), {
      members: ['eve', 'alice'], relation: 'amizade', confirmedBy: { eve: true, alice: true },
      inviteCode: CODE, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(accept(db, 'eve', 'alice', 'amizade'));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'users', 'zoe'), { name: 'Zoe' });
    });
    await assertFails(accept(as('zoe'), 'zoe', 'alice', 'amizade')); // já usado
  });

  it('convite expirado não pode ser aceito', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', CODE), {
        from: 'alice', sealed: S, mine: S, relation: 'amizade',
        createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() - 1000), usedBy: null,
      });
    });
    await assertFails(accept(as('eve'), 'eve', 'alice', 'amizade'));
  });

  it('não aceita o próprio convite', async () => {
    await setDoc(doc(as('alice'), 'invites', CODE), invite());
    await assertFails(accept(as('alice'), 'alice', 'alice', 'amizade'));
  });
});

// ------------------------------------------------------------------
describe('usernames (@)', () => {
  it('logado lê o mapa pelo @; anônimo não; listar é proibido', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'usernames', 'bob')));
    await assertFails(getDoc(doc(anon(), 'usernames', 'bob')));
    await assertFails(getDocs(collection(as('alice'), 'usernames')));
  });

  it('cada um só cria o próprio @, com e-mail de login batendo e campos válidos', async () => {
    await assertSucceeds(setDoc(doc(as('dave'), 'usernames', 'dave'), { uid: 'dave', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('eve'), 'usernames', 'outro'), { uid: 'eve', updatedAt: serverTimestamp() })); // e-mail não bate
    await assertFails(setDoc(doc(as('eve'), 'usernames', 'eve'), { uid: 'alice', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('eve'), 'usernames', 'eve'), { uid: 'eve', updatedAt: serverTimestamp(), admin: true }));
    await assertSucceeds(setDoc(doc(as('eve'), 'usernames', 'eve'), { uid: 'eve', updatedAt: serverTimestamp() }));
  });

  it('não dá pra reservar o @ de outra pessoa nem mudar o dono', async () => {
    await assertFails(setDoc(doc(as('eve'), 'usernames', 'bob'), { uid: 'eve', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('eve'), 'usernames', 'bob'), { uid: 'bob', updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(as('bob'), 'usernames', 'bob'), { uid: 'bob', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('bob'), 'usernames', 'bob'), { uid: 'eve', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(as('eve'), 'usernames', 'bob')));
    await assertSucceeds(deleteDoc(doc(as('bob'), 'usernames', 'bob')));
  });
});

describe('pedidos de conexão pelo @', () => {
  const request = (from = 'eve', to = 'carol', relation = 'amizade') => ({
    from,
    to,
    fromName: `@${from}`,
    sealed: S,
    fromUsername: from,
    toUsername: to,
    relation,
    createdAt: serverTimestamp(),
  });
  const RID = pairId('eve', 'carol');
  const reqRef = (db: Firestore, id = RID) => doc(db, 'requests', id);
  const connectFromRequest = (db: Firestore, uid: string, from: string, relation: string, id = pairId(uid, from)) => {
    const b = writeBatch(db);
    b.set(doc(db, 'connections', id), {
      members: [uid, from],
      relation,
      confirmedBy: { [uid]: true, [from]: true },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    b.delete(doc(db, 'requests', id));
    return b.commit();
  };

  it('cria pedido pelo id do par; listar só os recebidos/enviados', async () => {
    await assertSucceeds(setDoc(reqRef(as('eve')), request()));
    await assertSucceeds(getDoc(reqRef(as('carol'))));
    await assertSucceeds(getDocs(query(collection(as('carol'), 'requests'), where('to', '==', 'carol'))));
    await assertSucceeds(getDocs(query(collection(as('eve'), 'requests'), where('from', '==', 'eve'))));
    await assertFails(getDoc(reqRef(as('alice'))));
    await assertFails(getDocs(query(collection(as('alice'), 'requests'), where('to', '==', 'carol'))));
    await assertFails(getDocs(query(collection(as('alice'), 'requests'), where('from', '==', 'eve'))));
    await assertFails(getDocs(collection(as('alice'), 'requests')));
  });

  it('recusa pedido inválido: sem login, em nome de outro, pra si, id errado, @ desconhecido, relação inválida, campo extra', async () => {
    await assertFails(setDoc(reqRef(anon()), request()));
    await assertFails(setDoc(reqRef(as('eve')), request('alice', 'bob'))); // em nome de outro / id errado
    await assertFails(setDoc(doc(as('eve'), 'requests', pairId('eve', 'eve')), request('eve', 'eve')));
    await assertFails(setDoc(doc(as('eve'), 'requests', 'qualquer'), request()));
    await assertFails(setDoc(doc(as('eve'), 'requests', pairId('eve', 'zoe')), request('eve', 'zoe'))); // @ desconhecido
    await assertFails(setDoc(reqRef(as('eve')), { ...request(), relation: 'inimizade' }));
    await assertFails(setDoc(reqRef(as('eve')), { ...request(), extra: true }));
    await assertFails(setDoc(reqRef(as('eve')), { ...request(), createdAt: Timestamp.now() }));
    await assertFails(setDoc(reqRef(as('eve')), { ...request(), fromName: '' }));
    await assertFails(setDoc(reqRef(as('eve')), { ...request(), fromName: 'Eve' })); // nome aberto
  });

  it('não cria pedido pra quem já está conectado nem deixa alterar pedido existente', async () => {
    await assertFails(setDoc(doc(as('alice'), 'requests', pairId('alice', 'bob')), request('alice', 'bob'))); // já namoram
    await assertSucceeds(setDoc(reqRef(as('eve')), request()));
    await assertFails(updateDoc(reqRef(as('eve')), { relation: 'namoro' }));
    await assertFails(setDoc(reqRef(as('eve')), { ...request(), relation: 'namoro' }));
  });

  it('destinatário aceita: cria a conexão com a relação pedida e apaga o pedido no mesmo batch', async () => {
    await assertSucceeds(setDoc(reqRef(as('eve')), request('eve', 'carol')));
    await assertSucceeds(connectFromRequest(as('carol'), 'carol', 'eve', 'amizade'));
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const conn = await getDoc(doc(db, 'connections', pairId('carol', 'eve')));
      if (!conn.exists()) throw new Error('conexão não foi criada');
      const req = await getDoc(doc(db, 'requests', pairId('carol', 'eve')));
      if (req.exists()) throw new Error('pedido não foi apagado');
    });
  });

  it('só o destinatário aceita; remetente não aceita o próprio pedido', async () => {
    await assertSucceeds(setDoc(reqRef(as('eve')), request('eve', 'carol')));
    await assertFails(connectFromRequest(as('eve'), 'eve', 'carol', 'amizade'));
  });

  it('não aceita mudando a relação nem sem apagar o pedido', async () => {
    await assertSucceeds(setDoc(reqRef(as('eve')), request('eve', 'carol')));
    await assertFails(connectFromRequest(as('carol'), 'carol', 'eve', 'namoro'));
    const db = as('carol');
    await assertFails(setDoc(doc(db, 'connections', pairId('carol', 'eve')), {
      members: ['carol', 'eve'], relation: 'amizade', confirmedBy: { carol: true, eve: true },
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  it('destinatário recusa e remetente cancela; estranho não apaga', async () => {
    await assertSucceeds(setDoc(reqRef(as('eve')), request('eve', 'carol')));
    await assertFails(deleteDoc(doc(as('alice'), 'requests', pairId('eve', 'carol'))));
    await assertSucceeds(deleteDoc(doc(as('carol'), 'requests', pairId('eve', 'carol')))); // recusa
    await assertSucceeds(setDoc(reqRef(as('eve')), request('eve', 'carol')));
    await assertSucceeds(deleteDoc(doc(as('eve'), 'requests', pairId('eve', 'carol')))); // cancela
  });
});

// ------------------------------------------------------------------
describe('conexões e confirmação', () => {
  it('só membros leem', async () => {
    await assertSucceeds(getDoc(doc(as('bob'), 'connections', AB)));
    await assertFails(getDoc(doc(as('eve'), 'connections', AB)));
  });

  it('propor outra relação zera as confirmações e deixa só a minha', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'connections', AB), {
      relation: 'amizade', confirmedBy: { alice: true }, updatedAt: serverTimestamp(),
    }));
  });

  it('não dá pra propor confirmando pelo outro', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'connections', AB), {
      relation: 'amizade', confirmedBy: { alice: true, bob: true }, updatedAt: serverTimestamp(),
    }));
  });

  it('cada um confirma ou retira só a própria confirmação', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'connections', AB), {
      'confirmedBy.alice': deleteField(), updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(as('alice'), 'connections', AB), {
      'confirmedBy.bob': deleteField(), updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'connections', AB), {
      'confirmedBy.alice': true, updatedAt: serverTimestamp(),
    }));
  });

  it('não dá pra trocar os membros', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'connections', AB), {
      members: ['alice', 'eve'], updatedAt: serverTimestamp(),
    }));
  });

  it('estranho não mexe', async () => {
    await assertFails(updateDoc(doc(as('eve'), 'connections', AB), {
      'confirmedBy.eve': true, updatedAt: serverTimestamp(),
    }));
    await assertFails(deleteDoc(doc(as('eve'), 'connections', AB)));
  });
});

// ------------------------------------------------------------------
describe('foguinho: pausar e retomar', () => {
  const H = 3600 * 1000;
  const conn = (uid: string) => doc(as(uid), 'connections', AB);
  const pause = (_who: string, ms: number) => ({ streakPause: { from: serverTimestamp(), until: Timestamp.fromMillis(Date.now() + ms) }, updatedAt: serverTimestamp() });

  it('membro pausa por até 7 dias', async () => {
    await assertSucceeds(updateDoc(conn('alice'), pause('alice', 7 * 24 * H)));
    await assertSucceeds(updateDoc(conn('bob'), pause('bob', 24 * H)));
  });

  it('não pausa por mais de 7 dias', async () => {
    await assertFails(updateDoc(conn('alice'), pause('alice', 8 * 24 * H)));
  });

  it('não grava quem pausou, nem começo inventado', async () => {
    for (const by of ['alice', 'bob']) {
      await assertFails(updateDoc(conn('alice'), { streakPause: { ...pause('alice', 24 * H).streakPause, by }, updatedAt: serverTimestamp() }));
    }
    await assertFails(updateDoc(conn('alice'), {
      streakPause: { from: Timestamp.fromMillis(Date.now() - 24 * H), until: Timestamp.fromMillis(Date.now() + 24 * H) },
      updatedAt: serverTimestamp(),
    }));
  });

  it('não carrega nada além das datas', async () => {
    await assertFails(updateDoc(conn('alice'), {
      streakPause: { from: serverTimestamp(), until: Timestamp.fromMillis(Date.now() + H), texto: 'oi' },
      updatedAt: serverTimestamp(),
    }));
  });

  it('retomar encerra a pausa agora', async () => {
    await assertSucceeds(updateDoc(conn('alice'), pause('alice', 3 * 24 * H)));
    const from = (await getDoc(conn('alice'))).data()!['streakPause'].from;
    await assertSucceeds(updateDoc(conn('bob'), { streakPause: { from, until: serverTimestamp() }, updatedAt: serverTimestamp() }));
  });

  it('pausa antiga, com quem pausou: continua legível, e retomar grava só as datas', async () => {
    const from = Timestamp.fromMillis(Date.now() - 24 * H);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'connections', AB), { streakPause: { from, until: Timestamp.fromMillis(Date.now() + 24 * H), by: 'alice' } });
    });
    expect((await assertSucceeds(getDoc(conn('bob')))).data()!['streakPause'].by).toBe('alice');
    await assertFails(updateDoc(conn('bob'), { streakPause: { from, until: serverTimestamp(), by: 'bob' }, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(conn('bob'), { streakPause: { from, until: serverTimestamp() }, updatedAt: serverTimestamp() }));
    expect((await getDoc(conn('alice'))).data()!['streakPause']).not.toHaveProperty('by');
  });

  it('pausar não mexe na relação junto, e estranho não pausa', async () => {
    await assertFails(updateDoc(conn('alice'), { ...pause('alice', H), relation: 'amizade', confirmedBy: { alice: true } }));
    await assertFails(updateDoc(conn('eve'), pause('eve', H)));
  });
});

describe('wants (o que eu quero)', () => {
  it('membros leem; estranho não', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'connections', AB, 'wants', 'bob')));
    await assertFails(getDoc(doc(as('eve'), 'connections', AB, 'wants', 'bob')));
  });
  it('cada um escreve só o seu, cifrado', async () => {
    const ref = doc(as('alice'), 'connections', AB, 'wants', 'alice');
    await assertSucceeds(setDoc(ref, sealed()));
    await assertFails(setDoc(doc(as('alice'), 'connections', AB, 'wants', 'bob'), sealed()));
    await assertFails(setDoc(doc(as('eve'), 'connections', AB, 'wants', 'eve'), sealed()));
    await assertFails(setDoc(ref, { ...sealed(), changed: ['carinho'] })); // nem o que mudou fica aberto
    await assertFails(setDoc(ref, { ...sealed(), updatedAt: Timestamp.fromMillis(0) }));
  });
});

// ------------------------------------------------------------------
describe('intimate (parte íntima)', () => {
  const ref = (db: Firestore, uid: string, conn = AB) => doc(db, 'connections', conn, 'intimate', uid);

  it('aberto em namoro com os dois confirmados', async () => {
    await assertSucceeds(getDoc(ref(as('alice'), 'bob')));
    await assertSucceeds(setDoc(ref(as('alice'), 'alice'), sealed()));
  });

  it('nunca aberto pra estranho', async () => {
    await assertFails(getDoc(ref(as('eve'), 'bob')));
  });

  it('fechado em amizade', async () => {
    await assertFails(getDoc(ref(as('alice'), 'carol', AC)));
    await assertFails(setDoc(ref(as('alice'), 'alice', AC), sealed()));
  });

  it('fecha na hora quando alguém propõe rebaixar pra amizade', async () => {
    await updateDoc(doc(as('bob'), 'connections', AB), {
      relation: 'amizade', confirmedBy: { bob: true }, updatedAt: serverTimestamp(),
    });
    await assertFails(getDoc(ref(as('alice'), 'bob')));
    // O dono ainda lê o que é dele: o aparelho precisa disso pra lacrar o texto antigo.
    await assertSucceeds(getDoc(ref(as('bob'), 'bob')));
    await assertFails(setDoc(ref(as('bob'), 'bob'), sealed()));
  });

  it('fecha quando qualquer um retira a confirmação', async () => {
    await updateDoc(doc(as('bob'), 'connections', AB), {
      'confirmedBy.bob': deleteField(), updatedAt: serverTimestamp(),
    });
    await assertFails(getDoc(ref(as('alice'), 'bob')));
    await assertFails(setDoc(ref(as('alice'), 'alice'), sealed()));
  });

  it('fecha quando proposto namoro mas o outro ainda não confirmou', async () => {
    await updateDoc(doc(as('alice'), 'connections', AC), {
      relation: 'namoro', confirmedBy: { alice: true }, updatedAt: serverTimestamp(),
    });
    await assertFails(setDoc(ref(as('alice'), 'alice', AC), sealed()));
  });

  it('apagar o próprio dado íntimo é sempre permitido', async () => {
    await updateDoc(doc(as('bob'), 'connections', AB), {
      'confirmedBy.bob': deleteField(), updatedAt: serverTimestamp(),
    });
    await assertSucceeds(deleteDoc(ref(as('bob'), 'bob')));
  });
});

describe('coisinhas do casal (facts)', () => {
  const facts = (db: Firestore, uid: string, conn = AB) => doc(db, 'connections', conn, 'facts', uid);

  it('os dois leem e cada um escreve só as suas', async () => {
    await assertSucceeds(setDoc(facts(as('alice'), 'alice'), sealed()));
    await assertSucceeds(getDoc(facts(as('bob'), 'alice')));
    await assertFails(setDoc(facts(as('bob'), 'alice'), sealed()));
    await assertFails(getDoc(facts(as('carol'), 'alice')));
    await assertFails(getDoc(facts(as('eve'), 'alice')));
    await assertFails(getDoc(facts(anon(), 'alice')));
  });

  it('amizade não tem', async () => {
    await assertFails(setDoc(facts(as('alice'), 'alice', AC), sealed()));
    await assertFails(getDoc(facts(as('alice'), 'carol', AC)));
  });

  it('só cifrado, sem nada ao lado e com a hora do servidor', async () => {
    const ref = facts(as('alice'), 'alice');
    await assertSucceeds(setDoc(ref, sealed()));
    await assertFails(setDoc(ref, { ...sealed(), extra: 1 }));
    await assertFails(setDoc(ref, { ...sealed(), sealed: 'Lilás' }));
    await assertFails(setDoc(ref, { ...sealed(), updatedAt: Timestamp.fromMillis(0) }));
  });

  it('fecha quando alguém retira a confirmação; apagar as próprias continua podendo', async () => {
    await assertSucceeds(setDoc(facts(as('alice'), 'alice'), sealed()));
    await assertSucceeds(updateDoc(doc(as('bob'), 'connections', AB), { 'confirmedBy.bob': deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(getDoc(facts(as('bob'), 'alice')));
    await assertFails(setDoc(facts(as('alice'), 'alice'), sealed()));
    await assertFails(deleteDoc(facts(as('bob'), 'alice')));
    await assertSucceeds(deleteDoc(facts(as('alice'), 'alice')));
  });

  it('quem desfaz a conexão limpa as dos dois no mesmo batch, existindo ou não', async () => {
    await assertSucceeds(setDoc(facts(as('alice'), 'alice'), sealed()));
    const db = as('bob');
    const b = writeBatch(db);
    for (const uid of ['alice', 'bob']) b.delete(facts(db, uid));
    b.delete(doc(db, 'connections', AB));
    await assertSucceeds(b.commit());
  });
});

describe('mural (recados do casal)', () => {
  const note = (author: string) => ({ author, sealed: S, commit: COMMIT, createdAt: serverTimestamp() });
  const col = (db: Firestore, conn = AB) => collection(db, 'connections', conn, 'mural');
  const ref = (db: Firestore, id: string, conn = AB) => doc(db, 'connections', conn, 'mural', id);
  const latest = (db: Firestore, conn = AB) => getDocs(query(col(db, conn), orderBy('createdAt', 'desc'), limit(30)));
  const closeAB = () => updateDoc(doc(as('bob'), 'connections', AB), { 'confirmedBy.bob': deleteField(), updatedAt: serverTimestamp() });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(ref(db, 'de-bob'), { ...note('bob'), createdAt: Timestamp.now() });
      await setDoc(ref(db, 'de-alice'), { ...note('alice'), createdAt: Timestamp.now() });
      await setDoc(ref(db, 'aberto-alice'), { author: 'alice', text: 'também', photo: jpeg(2000), emoji: '💜', createdAt: Timestamp.now() });
    });
  });

  it('os dois do namoro confirmado leem e postam', async () => {
    await assertSucceeds(latest(as('alice')));
    await assertSucceeds(getDoc(ref(as('bob'), 'de-alice')));
    await assertSucceeds(addDoc(col(as('alice')), note('alice')));
    await assertSucceeds(addDoc(col(as('bob')), note('bob')));
  });

  it('recado que já estava aberto: o autor só pode cifrar, sem deixar nada ao lado', async () => {
    const old = ref(as('alice'), 'aberto-alice');
    const closed = { sealed: S, commit: COMMIT };
    const clear = { text: deleteField(), photo: deleteField(), emoji: deleteField() };
    for (const change of [{ text: 'mudei' }, { photo: deleteField() }, { drawing: '1;01,500,330' }, closed, { ...closed, ...clear, text: 'resto' }, { ...closed, ...clear, drawing: '1;01,500,330' }]) {
      await assertFails(updateDoc(old, change));
    }
    await assertFails(updateDoc(ref(as('bob'), 'aberto-alice'), { ...closed, ...clear }));
    await assertSucceeds(updateDoc(old, { ...closed, ...clear }));
  });

  it('terceiro não lê nem escreve', async () => {
    await assertFails(latest(as('eve')));
    await assertFails(getDoc(ref(as('eve'), 'de-bob')));
    await assertFails(addDoc(col(as('eve')), note('eve')));
    await assertFails(deleteDoc(ref(as('eve'), 'de-bob')));
    await assertFails(latest(anon()));
    // carol é amiga da alice, mas não faz parte do namoro
    await assertFails(latest(as('carol')));
    await assertFails(addDoc(col(as('carol')), note('carol')));
  });

  it('amizade não abre o mural do casal', async () => {
    await assertFails(latest(as('alice'), AC));
    await assertFails(addDoc(col(as('alice'), AC), note('alice')));
    await assertFails(addDoc(col(as('carol'), AC), note('carol')));
  });

  it('namoro confirmado só de um lado não abre', async () => {
    await updateDoc(doc(as('alice'), 'connections', AC), {
      relation: 'namoro', confirmedBy: { alice: true }, updatedAt: serverTimestamp(),
    });
    await assertFails(latest(as('alice'), AC));
    await assertFails(addDoc(col(as('alice'), AC), note('alice')));
    await assertFails(addDoc(col(as('carol'), AC), note('carol')));
  });

  it('fecha na hora quando alguém retira a confirmação ou rebaixa pra amizade', async () => {
    await closeAB();
    await assertFails(latest(as('alice')));
    await assertFails(getDoc(ref(as('alice'), 'de-bob')));
    await assertFails(addDoc(col(as('alice')), note('alice')));
  });

  it('não dá pra postar em nome do outro, com campo aberto ao lado, sem compromisso nem com outra hora', async () => {
    await assertFails(addDoc(col(as('alice')), note('bob')));
    for (const open of [{ text: 'oi' }, { emoji: '💜' }, { photo: jpeg(2000) }, { drawing: '1;01,500,330' }, { fixado: true }, { reaction: S }]) {
      await assertFails(addDoc(col(as('alice')), { ...note('alice'), ...open }));
    }
    await assertFails(addDoc(col(as('alice')), { author: 'alice', sealed: S, createdAt: serverTimestamp() }));
    await assertFails(addDoc(col(as('alice')), { author: 'alice', sealed: S, commit: COMMIT }));
    await assertFails(addDoc(col(as('alice')), { ...note('alice'), createdAt: Timestamp.fromMillis(0) }));
  });

  it('só quem recebeu o recado reage, troca e tira a reação', async () => {
    await assertSucceeds(updateDoc(ref(as('alice'), 'de-bob'), { reaction: S }));
    await assertSucceeds(updateDoc(ref(as('alice'), 'de-bob'), { reaction: `${S}B` }));
    await assertSucceeds(updateDoc(ref(as('alice'), 'de-bob'), { reaction: deleteField() }));
    // não reage ao próprio recado, nem quem está de fora
    await assertFails(updateDoc(ref(as('alice'), 'de-alice'), { reaction: S }));
    await assertFails(updateDoc(ref(as('eve'), 'de-bob'), { reaction: S }));
    await assertFails(updateDoc(ref(as('carol'), 'de-bob'), { reaction: S }));
    await assertFails(updateDoc(ref(anon(), 'de-bob'), { reaction: S }));
  });

  it('a reação não serve pra mexer em outro campo nem aceita valor longo ou aberto', async () => {
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: S, text: 'mudei' }));
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: S, author: 'alice' }));
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { sealed: `${S}B` }));
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: `v1.A.${'A'.repeat(300)}` }));
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: '' }));
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: '💜' }));
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: 1 }));
  });

  it('com o mural fechado ninguém reage', async () => {
    await closeAB();
    await assertFails(updateDoc(ref(as('alice'), 'de-bob'), { reaction: S }));
  });

  it('recado não se edita', async () => {
    await assertFails(updateDoc(ref(as('alice'), 'de-alice'), { text: 'mudei' }));
    await assertFails(updateDoc(ref(as('bob'), 'de-alice'), { text: 'mudei' }));
  });

  it('só o autor apaga, e consegue mesmo com o mural fechado', async () => {
    await assertFails(deleteDoc(ref(as('alice'), 'de-bob')));
    await assertSucceeds(deleteDoc(ref(as('alice'), 'de-alice')));
    await closeAB();
    await assertSucceeds(getDocs(query(col(as('bob')), where('author', '==', 'bob'))));
    await assertSucceeds(deleteDoc(ref(as('bob'), 'de-bob')));
  });

  it('cifrado com mais de 30 dias: o par também apaga, só com o mural aberto, e ninguém de fora', async () => {
    const closed = { sealed: `v1.AAAAAAAA.${'A'.repeat(200)}`, commit: 'A'.repeat(43) };
    const ago = (days: number) => Timestamp.fromMillis(Date.now() - days * 86_400_000);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      for (const id of ['velho', 'velho2']) await setDoc(ref(db, id), { author: 'bob', ...closed, createdAt: ago(31) });
      await setDoc(ref(db, 'quase'), { author: 'bob', ...closed, createdAt: ago(29.9) });
      await setDoc(ref(db, 'aberto'), { author: 'bob', text: 'oi', createdAt: ago(31) });
      await setDoc(ref(db, 'desenho'), { author: 'bob', text: '', drawing: '1;01,500,330', createdAt: ago(31) });
      await setDoc(ref(db, 'desenhoNovo'), { author: 'bob', text: '', drawing: '1;01,500,330', createdAt: ago(29) });
    });
    for (const who of ['eve', 'carol']) await assertFails(deleteDoc(ref(as(who), 'velho')));
    await assertFails(deleteDoc(ref(anon(), 'velho')));
    await assertFails(deleteDoc(ref(as('alice'), 'quase')));
    await assertFails(deleteDoc(ref(as('alice'), 'aberto')));
    await assertFails(deleteDoc(ref(as('alice'), 'desenhoNovo')));
    await assertSucceeds(deleteDoc(ref(as('alice'), 'desenho')));
    // E quem desenhou cifra o próprio, sem deixar a cópia aberta.
    await assertFails(updateDoc(ref(as('bob'), 'desenhoNovo'), closed));
    await assertSucceeds(updateDoc(ref(as('bob'), 'desenhoNovo'), { ...closed, text: deleteField(), drawing: deleteField() }));
    await assertSucceeds(deleteDoc(ref(as('alice'), 'velho')));
    await closeAB();
    await assertFails(deleteDoc(ref(as('alice'), 'velho2')));
    await assertSucceeds(deleteDoc(ref(as('bob'), 'velho2')));
  });

  it('com o mural fechado ninguém lista os recados do outro', async () => {
    await closeAB();
    await assertFails(getDocs(query(col(as('alice')), where('author', '==', 'bob'))));
  });

  it('desenho novo leva a data em que o Google apaga sozinho: 30 dias, com folga, e ninguém muda depois', async () => {
    const at = (days: number) => Timestamp.fromMillis(Date.now() + days * 86_400_000);
    for (const bad of [at(28.5), at(38), at(-1), 'amanhã', 0]) await assertFails(addDoc(col(as('alice')), { ...note('alice'), expireAt: bad }));
    for (const ok of [at(29.5), at(30.5), at(36.5)]) await assertSucceeds(addDoc(col(as('alice')), { ...note('alice'), expireAt: ok }));
    const r = doc(col(as('alice')));
    await assertSucceeds(setDoc(r, { ...note('alice'), expireAt: at(30.5) }));
    // Cifrar de novo não mexe no prazo, nem tira; reagir também não.
    await assertFails(updateDoc(r, { sealed: S, commit: COMMIT, expireAt: at(36) }));
    await assertFails(updateDoc(r, { sealed: S, commit: COMMIT, expireAt: deleteField() }));
    await assertSucceeds(updateDoc(r, { sealed: S, commit: COMMIT }));
    await assertFails(updateDoc(ref(as('bob'), r.id), { reaction: S, expireAt: at(31) }));
    await assertSucceeds(updateDoc(ref(as('bob'), r.id), { reaction: S }));
  });
});

describe('foto a caminho (passing)', () => {
  const at = (days: number) => Timestamp.fromMillis(Date.now() + days * 86_400_000);
  const pic = (id = 'A'.repeat(22)) => doc(as('alice'), 'connections', AB, 'passing', id);
  const photo = { author: 'alice', sealed: S, createdAt: serverTimestamp() };

  it('leva ou não a data em que o Google apaga sozinho: 7 dias, com folga', async () => {
    await assertSucceeds(setDoc(pic('B'.repeat(22)), photo));
    for (const bad of [at(5.5), at(15), 'logo']) await assertFails(setDoc(pic(), { ...photo, expireAt: bad }));
    await assertSucceeds(setDoc(pic(), { ...photo, expireAt: at(7.5) }));
    // Mandar de novo renova o prazo.
    await assertSucceeds(setDoc(pic(), { ...photo, expireAt: at(7.4) }));
    await assertFails(setDoc(doc(as('eve'), 'connections', AB, 'passing', 'C'.repeat(22)), { ...photo, author: 'eve', expireAt: at(7.5) }));
  });
});

// ------------------------------------------------------------------
describe('mural da amizade', () => {
  const note = (author: string, extra: object = {}) => ({ author, sealed: S, commit: COMMIT, createdAt: serverTimestamp(), ...extra });
  const col = (db: Firestore, conn = AC) => collection(db, 'connections', conn, 'friendship', 'wall', 'mural');
  const ref = (db: Firestore, id: string, conn = AC) => doc(db, 'connections', conn, 'friendship', 'wall', 'mural', id);
  const couple = (db: Firestore, conn: string) => collection(db, 'connections', conn, 'mural');
  const latest = (c: ReturnType<typeof col>) => getDocs(query(c, orderBy('createdAt', 'desc'), limit(30)));
  const lastWeek = (db: Firestore) => getDocs(query(col(db), where('createdAt', '>=', Timestamp.fromMillis(Date.now() - 7 * 24 * 3600 * 1000)), orderBy('createdAt', 'desc'), limit(30)));
  const propose = (uid: string, conn: string, relation: string) => updateDoc(doc(as(uid), 'connections', conn), { relation, confirmedBy: { [uid]: true }, updatedAt: serverTimestamp() });
  const confirm = (uid: string, conn: string) => updateDoc(doc(as(uid), 'connections', conn), { [`confirmedBy.${uid}`]: true, updatedAt: serverTimestamp() });
  const old = (days: number) => Timestamp.fromMillis(Date.now() - days * 24 * 3600 * 1000);
  const stored = (author: string) => ({ author, sealed: S, commit: COMMIT, createdAt: Timestamp.now() });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(ref(db, 'de-carol'), stored('carol'));
      await setDoc(ref(db, 'de-alice'), stored('alice'));
      await setDoc(ref(db, 'aberto-carol'), { author: 'carol', text: 'do alpha5', createdAt: Timestamp.now() });
      await setDoc(doc(db, 'connections', AB, 'mural', 'de-bob'), stored('bob'));
    });
  });

  it('amizade confirmada pelos dois: cada um lê, posta cifrado, reage cifrado e apaga o seu', async () => {
    await assertSucceeds(latest(col(as('alice'))));
    await assertSucceeds(lastWeek(as('carol')));
    await assertSucceeds(addDoc(col(as('alice')), note('alice')));
    await assertSucceeds(updateDoc(ref(as('alice'), 'de-carol'), { reaction: S }));
    await assertFails(updateDoc(ref(as('alice'), 'de-carol'), { reaction: '💜' }));
    await assertFails(updateDoc(ref(as('alice'), 'de-alice'), { reaction: S }));
    await assertFails(updateDoc(ref(as('carol'), 'de-alice'), { sealed: `${S}B` }));
    await assertFails(deleteDoc(ref(as('alice'), 'de-carol')));
    await assertSucceeds(deleteDoc(ref(as('alice'), 'de-alice')));
  });

  it('nada aberto entra: texto, foto, emoji ou desenho ao lado, sem compromisso, em nome do outro ou com outra hora', async () => {
    await assertFails(addDoc(col(as('alice')), { author: 'alice', text: 'oi', createdAt: serverTimestamp() }));
    for (const extra of [{ text: 'oi' }, { photo: jpeg(2000) }, { emoji: '💜' }, { drawing: '1;10,500,330' }]) await assertFails(addDoc(col(as('alice')), note('alice', extra)));
    await assertFails(addDoc(col(as('alice')), { author: 'alice', sealed: S, createdAt: serverTimestamp() }));
    await assertFails(addDoc(col(as('alice')), note('carol')));
    await assertFails(addDoc(col(as('alice')), note('alice', { sealed: `v1.A.${'A'.repeat(50_000)}` })));
    await assertFails(addDoc(col(as('alice')), note('alice', { createdAt: old(1) })));
    await assertFails(setDoc(doc(as('alice'), 'connections', AC, 'friendship', 'outro'), { x: 1 }));
    await assertFails(addDoc(collection(as('alice'), 'connections', AC, 'friendship', 'outro', 'mural'), note('alice')));
  });

  it('recado aberto do alpha5: o autor só pode cifrar, sem deixar nada ao lado; a outra pessoa não mexe', async () => {
    await assertFails(updateDoc(ref(as('carol'), 'aberto-carol'), { sealed: S, commit: COMMIT }));
    await assertFails(updateDoc(ref(as('alice'), 'aberto-carol'), { sealed: S, commit: COMMIT, text: deleteField() }));
    await assertSucceeds(updateDoc(ref(as('carol'), 'aberto-carol'), { sealed: S, commit: COMMIT, text: deleteField() }));
  });

  it('estranho, sem login e o namorado de um deles ficam de fora', async () => {
    for (const db of [as('eve'), as('bob'), anon()]) {
      await assertFails(latest(col(db)));
      await assertFails(getDoc(ref(db, 'de-carol')));
      await assertFails(addDoc(col(db), note('eve')));
      await assertFails(updateDoc(ref(db, 'de-carol'), { reaction: S }));
      await assertFails(deleteDoc(ref(db, 'de-carol')));
    }
  });

  it('amizade não confirmada pelos dois fica fechada', async () => {
    await updateDoc(doc(as('carol'), 'connections', AC), { 'confirmedBy.carol': deleteField(), updatedAt: serverTimestamp() });
    for (const [me, theirs] of [['alice', 'de-carol'], ['carol', 'de-alice']]) {
      await assertFails(latest(col(as(me))));
      await assertFails(getDoc(ref(as(me), theirs)));
      await assertFails(addDoc(col(as(me)), note(me)));
      await assertFails(updateDoc(ref(as(me), theirs), { reaction: S }));
    }
    // Apagar o que é seu continua valendo.
    await assertSucceeds(getDocs(query(col(as('carol')), where('author', '==', 'carol'))));
    await assertSucceeds(deleteDoc(ref(as('carol'), 'de-carol')));
  });

  it('namoro rebaixado pra amizade: os recados do namoro ficam fechados, e só o namoro confirmado de novo os traz de volta', async () => {
    await propose('bob', AB, 'amizade');
    await confirm('alice', AB);
    await assertSucceeds(latest(col(as('alice'), AB)));
    await assertFails(latest(couple(as('alice'), AB)));
    await assertFails(getDoc(doc(as('alice'), 'connections', AB, 'mural', 'de-bob')));
    await assertFails(addDoc(couple(as('alice'), AB), note('alice')));
    await assertSucceeds(addDoc(col(as('alice'), AB), note('alice')));
    await propose('alice', AB, 'namoro');
    await assertFails(latest(couple(as('alice'), AB)));
    await confirm('bob', AB);
    await assertSucceeds(latest(couple(as('alice'), AB)));
  });

  it('amizade que vira namoro: o que já estava continua à vista, e recado novo vai pro mural do casal', async () => {
    await propose('alice', AC, 'namoro');
    await assertFails(latest(col(as('carol'))));
    await confirm('carol', AC);
    await assertSucceeds(latest(col(as('carol'))));
    await assertSucceeds(updateDoc(ref(as('carol'), 'de-alice'), { reaction: S }));
    await assertFails(addDoc(col(as('carol')), note('carol')));
    await assertSucceeds(addDoc(couple(as('carol'), AC), note('carol')));
  });

  it('cifrado ou desenho com mais de 30 dias: qualquer um dos dois apaga, nos dois murais; novo ou texto aberto, só o autor', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const art = (author: string, days: number) => ({ author, text: '', drawing: '1;10,500,330', createdAt: old(days) });
      await setDoc(ref(db, 'velho'), art('carol', 31));
      await setDoc(ref(db, 'cifrado-velho'), { ...stored('carol'), createdAt: old(31) });
      await setDoc(ref(db, 'novo'), { ...stored('carol'), createdAt: old(29) });
      await setDoc(ref(db, 'texto-velho'), { author: 'carol', text: 'oi', createdAt: old(31) });
      await setDoc(doc(db, 'connections', AB, 'mural', 'velho'), art('bob', 31));
    });
    await assertFails(deleteDoc(ref(as('eve'), 'velho')));
    await assertFails(deleteDoc(ref(as('alice'), 'novo')));
    await assertFails(deleteDoc(ref(as('alice'), 'texto-velho')));
    await assertSucceeds(deleteDoc(ref(as('alice'), 'velho')));
    await assertSucceeds(deleteDoc(ref(as('alice'), 'cifrado-velho')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'connections', AB, 'mural', 'velho')));
  });

  it('denúncia de recado da amizade leva o compromisso do original', async () => {
    const send = (data: object) => addDoc(collection(as('alice'), 'reports'), { from: 'alice', against: 'carol', sealed: 'A'.repeat(400), createdAt: serverTimestamp(), ...data });
    await assertSucceeds(send({ postId: 'de-carol', commit: COMMIT }));
    await assertFails(send({ postId: 'de-carol', commit: 'B'.repeat(43) }));
    await assertFails(send({ postId: 'de-alice', commit: COMMIT }));
    await assertFails(send({ postId: 'nao-existe', commit: COMMIT }));
  });

  it('consulta de grupo do Moodômetro (mural/passing/asks) não acha nada do Círculo; por recados é negada', async () => {
    for (const name of ['mural', 'passing', 'asks']) {
      const found = await assertSucceeds(getDocs(query(collectionGroup(as('carol'), name), where('author', '==', 'carol'))));
      if (found.size !== 0) throw new Error(`${name}: esperava 0, veio ${found.size}`);
    }
    await assertFails(getDocs(query(collectionGroup(as('carol'), 'recados'), where('author', '==', 'carol'))));
  });
});

// ------------------------------------------------------------------
describe('bloqueios', () => {
  const block = () => ({ sealed: S, createdAt: serverTimestamp() });
  const ref = (db: Firestore, owner: string, other: string) => doc(db, 'users', owner, 'blocks', other);
  const request = (from: string, to: string) => setDoc(doc(as(from), 'requests', pairId(from, to)), {
    from, to, fromName: `@${from}`, fromUsername: from, toUsername: to, relation: 'amizade', createdAt: serverTimestamp(),
  });

  it('só o dono cria, lê, lista e apaga; a pessoa bloqueada não descobre', async () => {
    await assertSucceeds(setDoc(ref(as('carol'), 'carol', 'eve'), block()));
    await assertSucceeds(getDocs(collection(as('carol'), 'users', 'carol', 'blocks')));
    await assertFails(getDoc(ref(as('eve'), 'carol', 'eve')));
    await assertFails(getDocs(collection(as('eve'), 'users', 'carol', 'blocks')));
    await assertFails(deleteDoc(ref(as('eve'), 'carol', 'eve')));
    await assertFails(getDoc(ref(as('alice'), 'carol', 'eve'))); // nem quem está conectado
    await assertFails(setDoc(ref(as('eve'), 'carol', 'alice'), block()));
    await assertFails(setDoc(ref(as('carol'), 'carol', 'carol'), block()));
    await assertFails(setDoc(ref(as('carol'), 'carol', 'bob'), { ...block(), extra: 1 }));
    await assertFails(setDoc(ref(as('carol'), 'carol', 'bob'), { name: 'Bob', createdAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(ref(as('carol'), 'carol', 'eve')));
  });

  it('quem bloqueou não envia pedido; o da pessoa bloqueada entra, pra ela não descobrir, mas não vira conexão', async () => {
    await assertSucceeds(setDoc(ref(as('carol'), 'carol', 'eve'), block()));
    await assertFails(request('carol', 'eve'));
    await assertSucceeds(request('eve', 'carol'));
    const c = as('carol');
    const id = pairId('eve', 'carol');
    const accept = writeBatch(c);
    accept.set(doc(c, 'connections', id), { members: ['eve', 'carol'], relation: 'amizade', confirmedBy: { eve: true, carol: true }, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    accept.delete(doc(c, 'requests', id));
    await assertFails(accept.commit());
    await assertSucceeds(deleteDoc(doc(c, 'requests', id)));
    await assertSucceeds(deleteDoc(ref(c, 'carol', 'eve')));
    await assertSucceeds(request('carol', 'eve')); // desbloqueou, volta
  });

  it('bloquear desfaz a conexão e limpa as barrinhas dos dois no mesmo batch', async () => {
    const db = as('alice');
    const b = writeBatch(db);
    b.set(ref(db, 'alice', 'bob'), block());
    for (const sub of ['wants', 'intimate']) for (const u of ['alice', 'bob']) b.delete(doc(db, 'connections', AB, sub, u));
    b.delete(doc(db, 'connections', AB));
    await assertSucceeds(b.commit());
    await assertFails(getDoc(doc(as('bob'), 'connections', AB, 'wants', 'alice')));
    await assertFails(request('alice', 'bob'));
  });

  it('limpa as barrinhas dos dois também com a parte íntima fechada', async () => {
    await updateDoc(doc(as('bob'), 'connections', AB), { 'confirmedBy.bob': deleteField(), updatedAt: serverTimestamp() });
    const db = as('alice');
    const b = writeBatch(db);
    for (const sub of ['wants', 'intimate']) for (const u of ['alice', 'bob']) b.delete(doc(db, 'connections', AB, sub, u));
    b.delete(doc(db, 'connections', AB));
    await assertSucceeds(b.commit());
  });

  it('não apaga a barrinha do outro sem desfazer a conexão, e estranho não apaga nada', async () => {
    await assertFails(deleteDoc(doc(as('alice'), 'connections', AB, 'wants', 'bob')));
    await assertFails(deleteDoc(doc(as('alice'), 'connections', AB, 'intimate', 'bob')));
    const db = as('eve');
    const b = writeBatch(db);
    b.delete(doc(db, 'connections', AB, 'wants', 'bob'));
    b.delete(doc(db, 'connections', AB));
    await assertFails(b.commit());
  });

  it('pedido e convite antigos não furam o bloqueio', async () => {
    await assertSucceeds(request('eve', 'carol'));
    await setDoc(doc(as('carol'), 'invites', CODE), {
      from: 'carol', sealed: S, mine: S, relation: 'amizade', createdAt: serverTimestamp(), expiresAt: inAWeek(), usedBy: null,
    });
    await assertSucceeds(setDoc(ref(as('eve'), 'eve', 'carol'), block()));
    const conn = { relation: 'amizade', confirmedBy: { eve: true, carol: true }, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    const id = pairId('eve', 'carol');
    const c = as('carol');
    const viaRequest = writeBatch(c);
    viaRequest.set(doc(c, 'connections', id), { ...conn, members: ['eve', 'carol'] });
    viaRequest.delete(doc(c, 'requests', id));
    await assertFails(viaRequest.commit());
    const e = as('eve');
    const viaInvite = writeBatch(e);
    viaInvite.set(doc(e, 'connections', id), { ...conn, members: ['eve', 'carol'], inviteCode: CODE });
    viaInvite.update(doc(e, 'invites', CODE), { usedBy: 'eve' });
    await assertFails(viaInvite.commit());
  });
});

// ------------------------------------------------------------------
describe('denúncias', () => {
  const report = (from: string, against: string) => ({
    from, against, sealed: 'A'.repeat(400), createdAt: serverTimestamp(),
  });
  const send = (uid: string, data: Record<string, unknown>) => addDoc(collection(as(uid), 'reports'), data);

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(doc(db, 'connections', AB, 'mural', 'p1'), { author: 'bob', sealed: S, commit: COMMIT, createdAt: Timestamp.now() });
      await setDoc(doc(db, 'connections', AB, 'mural', 'aberto'), { author: 'bob', text: 'ofensa', createdAt: Timestamp.now() });
      await setDoc(doc(db, 'connections', AB, 'mood', 'alice'), { sealed: S, commit: COMMIT, sharedAt: Timestamp.now() });
    });
  });

  it('denuncia quem está conectado ou mandou pedido; sem contato não', async () => {
    await assertSucceeds(send('alice', report('alice', 'bob')));
    await assertFails(send('eve', report('eve', 'carol')));
    await assertSucceeds(setDoc(doc(as('eve'), 'requests', pairId('eve', 'carol')), {
      from: 'eve', to: 'carol', fromName: '@eve', fromUsername: 'eve', toUsername: 'carol', relation: 'amizade', createdAt: serverTimestamp(),
    }));
    await assertSucceeds(send('carol', report('carol', 'eve')));
  });

  it('recusa em nome de outro, contra si, aberta, grande demais e com campo extra', async () => {
    await assertFails(send('alice', report('carol', 'alice')));
    await assertFails(send('alice', report('alice', 'alice')));
    await assertFails(send('alice', { ...report('alice', 'bob'), reason: 'assedio' }));
    await assertFails(send('alice', { ...report('alice', 'bob'), sealed: 'A'.repeat(120_001) }));
    await assertSucceeds(send('alice', { ...report('alice', 'bob'), sealed: 'A'.repeat(120_000) }));
    await assertFails(send('alice', { ...report('alice', 'bob'), extra: true }));
    await assertFails(addDoc(collection(anon(), 'reports'), report('alice', 'bob')));
  });

  it('recado denunciado leva o compromisso do original, e precisa ser da pessoa', async () => {
    const other = 'B'.repeat(43);
    await assertSucceeds(send('alice', { ...report('alice', 'bob'), postId: 'p1', commit: COMMIT }));
    await assertFails(send('alice', { ...report('alice', 'bob'), postId: 'p1', commit: other }));
    await assertFails(send('alice', { ...report('alice', 'bob'), postId: 'p1' }));
    await assertFails(send('alice', { ...report('alice', 'bob'), postId: 'nao-existe', commit: COMMIT }));
    await assertFails(send('bob', { ...report('bob', 'alice'), postId: 'p1', commit: COMMIT }));
    // O que ainda está aberto não tem compromisso: a denúncia entra, e não dá pra fingir que confere.
    await assertSucceeds(send('alice', { ...report('alice', 'bob'), postId: 'aberto' }));
    await assertFails(send('alice', { ...report('alice', 'bob'), postId: 'aberto', commit: COMMIT }));
  });

  it('humor denunciado leva o compromisso do que a pessoa mostrou pra quem denuncia', async () => {
    await assertSucceeds(send('bob', { ...report('bob', 'alice'), commit: COMMIT }));
    await assertFails(send('bob', { ...report('bob', 'alice'), commit: 'B'.repeat(43) }));
    await assertFails(send('carol', { ...report('carol', 'alice'), commit: COMMIT })); // conectada, mas não vê o humor
    await assertFails(send('alice', { ...report('alice', 'bob'), commit: COMMIT })); // ele não mostrou nada
  });

  it('foto de perfil denunciada: o compromisso é o da foto cifrada que a pessoa mandou pra quem denuncia', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'connections', AC, 'faces', 'alice'), { sealed: S, commit: COMMIT, updatedAt: Timestamp.now() });
    });
    await assertSucceeds(send('carol', { ...report('carol', 'alice'), faceCommit: COMMIT }));
    await assertFails(send('carol', { ...report('carol', 'alice'), faceCommit: 'B'.repeat(43) }));
    await assertFails(send('eve', { ...report('eve', 'alice'), faceCommit: COMMIT }));
    await assertFails(send('alice', { ...report('alice', 'bob'), faceCommit: COMMIT })); // ele não mandou foto
    await assertFails(send('carol', { ...report('carol', 'alice'), profilePhoto: jpeg(2000) })); // aberta não entra mais
  });

  it('ninguém lê, muda ou apaga denúncia pelo app', async () => {
    const r = await send('alice', report('alice', 'bob'));
    await assertFails(getDoc(doc(as('alice'), 'reports', r.id)));
    await assertFails(getDoc(doc(as('bob'), 'reports', r.id)));
    await assertFails(getDocs(query(collection(as('bob'), 'reports'), where('against', '==', 'bob'))));
    await assertFails(deleteDoc(doc(as('alice'), 'reports', r.id)));
    await assertFails(updateDoc(doc(as('alice'), 'reports', r.id), { reason: 'outro' }));
  });
});

// ------------------------------------------------------------------
describe('excluir conta', () => {
  it('recado órfão do Círculo fica fora da consulta de grupo do Moodômetro', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(doc(db, 'connections', AB, 'mural', 'de-bob'), { author: 'bob', text: 'oi', createdAt: Timestamp.now() });
      await deleteDoc(doc(db, 'connections', AB));
    });
    const mine = await assertSucceeds(getDocs(query(collectionGroup(as('bob'), 'mural'), where('author', '==', 'bob'))));
    if (mine.size !== 0) throw new Error(`esperava 0 recados, veio ${mine.size}`);
    await assertFails(getDocs(query(collectionGroup(as('eve'), 'mural'), where('author', '==', 'bob'))));
    await assertFails(getDocs(collectionGroup(as('eve'), 'mural')));
  });

  it('cada um apaga o próprio perfil, humor e @; ninguém apaga o do outro', async () => {
    for (const col of ['users', 'statuses', 'usernames']) {
      await assertFails(deleteDoc(doc(as('eve'), col, 'alice')));
      await assertSucceeds(deleteDoc(doc(as('alice'), col, 'alice')));
    }
  });
});

// ------------------------------------------------------------------
describe('app antigo: nada do que ele grava entra', () => {
  const at = serverTimestamp;
  const conn = `connections/${AB}`;
  // Tudo que a versão sem cifra grava, campo por campo, como ela manda.
  const OLD: Record<string, object> = {
    'users/alice': { name: 'Alice', moodLabels: { choroso: 'Chorão' }, updatedAt: at() },
    'users/alice/moodPhotos/carente': { photo: jpeg(2000), updatedAt: at() },
    'users/alice/blocks/eve': { name: 'Eve', createdAt: at() },
    'statuses/alice': { mood: 'carente', note: 'oi', topics: ['Nós dois'], viewers: ['bob'], sharedAt: at() },
    [`invites/${CODE}`]: { from: 'alice', fromName: 'Alice', label: 'Dani', relation: 'amizade', createdAt: at(), expiresAt: inAWeek(), usedBy: null },
    [`requests/${pairId('alice', 'eve')}`]: { from: 'alice', to: 'eve', fromName: 'Alice', fromUsername: 'alice', toUsername: 'eve', relation: 'amizade', createdAt: at() },
    [`${conn}/wants/alice`]: { values: { carinho: 70 }, changed: ['carinho'], updatedAt: at() },
    [`${conn}/intimate/alice`]: { values: { sexo: 70 }, changed: ['sexo'], updatedAt: at() },
    [`${conn}/facts/alice`]: { values: { cor: 'Lilás' }, changed: ['cor'], updatedAt: at() },
    [`${conn}/mural/novo`]: { author: 'alice', text: 'oi', photo: jpeg(2000), emoji: '💜', createdAt: at() },
    'reports/nova': { from: 'alice', against: 'bob', againstName: 'Bob', reason: 'assedio', details: '', createdAt: at() },
  };

  it.each(Object.keys(OLD))('%s', async (path) => {
    await assertFails(setDoc(doc(as('alice'), path), OLD[path]));
  });

  it('nem por cima do que ele mesmo já tinha deixado aberto', async () => {
    const own = ['users/alice', 'statuses/alice', `${conn}/wants/alice`, `${conn}/intimate/alice`, `${conn}/facts/alice`];
    await env.withSecurityRulesDisabled(async (ctx) => {
      for (const path of own) await setDoc(doc(ctx.firestore() as unknown as Firestore, path), OLD[path]);
    });
    for (const path of own) {
      await assertFails(setDoc(doc(as('alice'), path), OLD[path]));
      await assertFails(updateDoc(doc(as('alice'), path), { updatedAt: at() }));
    }
  });

  it('reação aberta também não', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, `${conn}/mural/velho`), { author: 'bob', text: 'oi', createdAt: Timestamp.now() });
    });
    await assertFails(updateDoc(doc(as('alice'), `${conn}/mural/velho`), { reaction: '💜' }));
    await assertSucceeds(updateDoc(doc(as('alice'), `${conn}/mural/velho`), { reaction: S }));
  });
});
