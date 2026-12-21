import { computed, signal, type WritableSignal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import type * as FS from 'firebase/firestore';
import { Mood, Relation } from '../../../lib/ui';
import { isDrawing } from '../../../lib/ui/drawing/drawing';
import { STREAK_LOOKBACK_DAYS, STREAK_PAUSE_MAX_DAYS } from '../../../lib/ui/foguinho/foguinho';
import { pendingNameKey, restartKey } from '../account-storage';
import { AuthUser, normalizeUsername } from '../auth/auth.types';
import { APP_CONFIG, documentUrl } from '../config';
import { Contact, Contacts } from '../e2e/contacts';
import type { Identity, Pair, PairKind, Reportable, ReportContent, VaultKind } from '../e2e/e2e';
import { Crypto, loadCrypto } from '../e2e/load';
import { myDuoPaths, type HabitsAccess } from '../habits/habit-types';
import { habitDay } from '../habits/habit-math';
import { MINE, NO_DATE, Photos } from '../e2e/photos';
import { ASK_MAX, isInviteContact } from '../e2e/shapes';
import { eraseLocalFirestore, firestore } from '../firebase';
import { IdbShelf, type Shelf } from '../photo-shelf';
import { rel } from '../caminho';
import { storage } from '../storage';
import { isProfileDoc, isProfilePhoto } from './profile-photo';
import {
  ALL_READY, Backend, Bell, BlockedPerson, ConnectionRequest, DRAWING_LIFE_MS, drawingExpired, EMPTY_MOOD_PREFS, FACT_MAX, FACTS, FEED_MAX_AGE_MS, intimateOpen, InvitePreview, isMoodPhoto, isMuralEmoji, isMuralPhoto, joinMurals, MoodPrefs, MURAL_MAX_TEXT, MURAL_PAGE, MuralPost, MyDay, newBellAddress, newInviteCode, Person, PersonChanges, PersonSecurity, REPORT_MAX_DETAILS, ReportInput, SavedChange, UserError, WANTS,
} from './types';

/** Nome de quem ainda não tem nome que eu consiga abrir (ex.: não abriu a versão cifrada). Curto: cabe no chip, no título e nas frases. */
export const NO_NAME = 'Contato';
/** Quem ainda não tem chave nenhuma (não abriu a versão nova): sem a chave, nem o nome abre. */
export const OLD_APP_NAME = 'Alguém sem a versão nova';

// ---------- formato dos documentos (espelha firestore.rules) ----------
// `sealed` é o conteúdo cifrado. Os campos abertos, ao lado dele, são do formato antigo: o app ainda lê, mas nunca grava.
interface ConnDoc {
  members: string[];
  relation: Relation;
  confirmedBy: Record<string, boolean>;
  /** Pausa do foguinho: só as datas. */
  /** Só as datas. Pausa antiga pode ter também `by`, que o app ignora e some na próxima mudança. */
  streakPause?: { from: FS.Timestamp | null; until: FS.Timestamp | null };
}
/** O que vai no humor que cada pessoa escolhida recebe. */
interface SharedMood {
  mood: Mood;
  note: string;
  topics: string[];
  /** Hash da foto desse humor. A foto vai à parte, de passagem (PassingDoc). */
  pic?: string;
}
interface MoodDoc extends Reportable {
  sharedAt: FS.Timestamp | null;
}
/** O meu humor e com quem dividi. `sent`: quem já tem a cópia (falta quem ainda não tem chave). */
interface MyStatus extends SharedMood {
  viewers: string[];
  sent: string[];
  sharedAt: FS.Timestamp | null;
  /** Ainda no formato antigo. */
  plain?: boolean;
}
interface InviteDoc {
  from: string;
  /** Meu nome e minha chave, pra quem tem o link inteiro. */
  sealed?: string;
  /** O apelido que dei e o segredo do link, pra eu poder copiar de novo. */
  mine?: string;
  fromName?: string;
  label?: string;
  relation: Relation;
  createdAt: FS.Timestamp | null;
  expiresAt: FS.Timestamp;
  usedBy: string | null;
}
/** Quanto o Salvar espera o servidor antes de seguir e deixar o envio pra depois. */
const SAVE_WAIT_MS = 6000;

/** Partes da conexão que cada um salva: um documento por pessoa, com o que mudou no último "Salvar". */
const PARTS = ['wants', 'intimate', 'facts'] as const;
type Part = (typeof PARTS)[number];
interface PartValue<V = number | string> {
  values: Record<string, V>;
  /** Versões antigas do app não gravam isto: aí não vira aviso. */
  changed?: string[];
}
interface PartDoc extends Partial<PartValue> {
  sealed?: string;
  updatedAt: FS.Timestamp | null;
}
interface MuralValue {
  text: string;
  /** Hash da foto. Só existe cifrado, e a foto vai à parte (PassingDoc). */
  pic?: string;
  emoji?: string;
  /** Sempre sozinho, sem texto nem foto. */
  drawing?: string;
}
/** Recado como veio do banco. `friend`: do mural da amizade. */
interface Note {
  id: string;
  path: string;
  friend: boolean;
  data: MuralDoc;
}
interface MuralDoc extends Partial<Omit<MuralValue, 'pic'>>, Partial<Reportable> {
  author: string;
  /** Foto aberta, do formato antigo. */
  photo?: string;
  reaction?: string;
  createdAt: FS.Timestamp | null;
  /** Quando o Google pode apagar sozinho (só nos novos: desenho e foto a caminho). */
  expireAt?: FS.Timestamp;
}
interface RequestDoc {
  from: string;
  to: string;
  /** Só o @, que já é público. O nome de verdade vai em `sealed`. */
  fromName?: string;
  sealed?: string;
  fromUsername: string;
  toUsername: string;
  relation: Relation;
  createdAt: FS.Timestamp | null;
}
/** O hash da minha foto, ou a foto aberta do formato antigo. */
interface MoodPic {
  pic?: string;
  open?: string;
}
/** Qual foto é de qual humor. A foto mesmo só existe nos aparelhos. */
interface MoodPhoto {
  mood: Mood;
  pic: string;
}
/** Foto a caminho da outra pessoa. Sai do banco quando ela recebe, ou em PASSING_MS. */
interface PassingDoc {
  author: string;
  sealed: string;
  createdAt: FS.Timestamp | null;
  /** Quando o Google pode apagar sozinho (só nos novos: desenho e foto a caminho). */
  expireAt?: FS.Timestamp;
}
/** O que falta num aparelho: quem tiver a foto manda de novo. Um documento por aparelho. */
interface AskDoc {
  author: string;
  sealed: string;
  updatedAt: FS.Timestamp | null;
}
interface Listed<T> {
  id: string;
  data: T;
  /** Ainda não chegou no servidor. */
  pending: boolean;
}
interface Profile {
  name: string;
  labels: Partial<Record<Mood, string>>;
  /** Hash da minha foto de perfil. A foto fica neste aparelho e, cifrada, com cada conexão. */
  pic?: string;
  /** Ainda no formato antigo, ou com o nome aberto do lado. */
  plain?: boolean;
}

type Unsub = () => void;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Foguinho: no máximo isso de recados lidos por mural (só data e autor). */
const STREAK_READ_MAX = 400;
const INVITE_TTL_MS = 7 * DAY_MS;
const RECHECK_MS = 700;

/** Quanto o esqueleto espera uma resposta antes de a tela seguir com o que tem. */
const ANSWER_WAIT_MS = 6000;
const ANSWER_WAIT_OFFLINE_MS = 1500;
/**
 * O que está sendo esperado: false até responder. Sem chave, ninguém pediu, então não há o que esperar.
 * As chaves de cada conexão começam com o id dela.
 */
type Answers = Record<string, boolean>;
const START_ANSWERS: Answers = { keys: false, status: false, connections: false, photos: false, requestsIn: false, requestsOut: false };
/** Vazio que veio só do cache quer dizer "ainda não sei", não "não existe". */
const isAnswer = (s: FS.DocumentSnapshot | FS.QuerySnapshot) => !s.metadata.fromCache || ('docs' in s ? !s.empty : s.exists());
/** Com isto o Firestore avisa também quando o servidor só confirma o vazio do cache. Não gera leitura nova. */
const WITH_METADATA = { includeMetadataChanges: true };
/** Um rascunho por conta: quem entra depois no mesmo aparelho não pode ver o recado não enviado do outro. */
const draftKey = (uid: string) => `mm.draft.${uid}`;
/** Chave antiga, sem dono. Só é apagada. */
const OLD_DRAFT_KEY = 'mm.draft';
/** Conexões da última vez: se uma some, foi o outro que desfez, e o que é meu nela ainda está no banco. */
const connectionsKey = (uid: string) => `mm.conexoes.${uid}`;
/** Já procurei recados antigos, abertos, em todas as conexões. */
const convertedKey = (uid: string) => `mm.cifrado.${uid}`;
/** O que um recado do formato antigo diz, sem a foto. Desenho vinha sempre sozinho: junto com outra coisa, fica a outra coisa. */
const plainPost = ({ text = '', emoji, photo, drawing }: MuralDoc): MuralValue =>
  isDrawing(drawing) && !text && !emoji && !photo ? { text, drawing } : { text, ...(emoji ? { emoji } : {}) };
/** Até que hora já procurei desenhos vencidos em cada mural: recado antigo não é lido de novo todo dia. */
const drawingsKey = (uid: string) => `mm.desenhos.${uid}`;
/** Dia (desde 1970) em que já apaguei os dias de hábito vencidos de todas as conexões, neste aparelho. */
const habitDaysKey = (uid: string) => `mm.habitos-vencidos.${uid}`;
/** Quantos docs vencidos de hábito apago por vez: folga grande na cota grátis (20 mil exclusões por dia no projeto). */
export const HABIT_SWEEP_MAX = 200;
/** Este aparelho, nos pedidos de foto. */
const deviceKey = (uid: string) => `mm.aparelho.${uid}`;
/** Das fotos de perfil abertas do formato antigo (só sobra pra apagar). */
const oldFacesKey = (uid: string) => `mm.fotos-perfil.${uid}`;
const MAINTAIN_MS = 300;
/** Quanto a foto cifrada espera no banco por quem ainda não abriu o app. */
const PASSING_MS = 7 * DAY_MS;
/** Folga no prazo que o Google usa pra apagar sozinho (TTL): relógio do celular um pouco atrasado não pede antes da hora. */
const EXPIRE_SLACK_MS = 12 * 60 * 60 * 1000;
/** Quando o Google pode apagar o documento sozinho (política de TTL em `expireAt`). O app continua apagando também. */
export const expireAtMs = (lifeMs: number, now = Date.now()) => now + lifeMs + EXPIRE_SLACK_MS;
/** A foto costuma chegar logo depois do recado: só pede se continuar faltando. */
const ASK_AFTER_MS = 2000;
/** Pedido de aparelho que sumiu não é atendido pra sempre: quem ainda precisa renova todo dia. */
const ASK_RENEW_MS = DAY_MS;
const ASK_LIFE_MS = 30 * DAY_MS;
/** Um batch aceita até 500 escritas. */
const BATCH_MAX = 400;
/** E até 10 MB: recado com foto passa de 45 KB. */
const POST_BATCH_MAX = 100;
/** As regras conferem a conexão de cada cópia do humor, e o Firestore limita a 20 conferências por batch. */
const MOOD_BATCH_MAX = 18;
/** Zera a cada login: trabalho que ficou pela metade na conta anterior não continua na nova. */
const newSession = () => ({ busy: false, again: false, tried: new Set<string>(), missing: new Map<string, number>(), fresh: new Set<string>() });
const EMPTY_DRAFT: MyDay = { mood: null, note: '', topics: [], viewers: [], sharedAt: null };

export const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const bothConfirmed = (c: ConnDoc) => c.members.every((m) => c.confirmedBy[m]);
const connIntimateOpen = (c: ConnDoc) => c.relation === 'namoro' && bothConfirmed(c);
/** A reação vale pra este conteúdo do recado (`commit`): se o autor trocar o texto, ela não vai junto. */
const reactionPath = (post: string, commit: string | undefined) => (commit ? `${post}#reaction/${commit}` : `${post}#reaction`);
const isSealed = (v: unknown): v is string => typeof v === 'string' && v.startsWith('v1.');
const without = <T>(all: Record<string, T>, key: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)) as Record<string, T>;
const iso = (t: FS.Timestamp | null | undefined) => (t ? t.toDate().toISOString() : null);

/**
 * Dados no Firestore, em tempo real.
 * Cada parte do estado é um signal alimentado por um onSnapshot; `people` junta tudo.
 *
 * O conteúdo vai e volta cifrado (core/e2e). O que é só meu abre assim que chega. O que é entre duas
 * pessoas fica guardado como veio e abre nos `computed`, porque depende da chave dela, que chega à parte.
 */
export class FirestoreBackend implements Backend {
  readonly kind = 'firestore' as const;

  private sdk!: typeof FS;
  private db!: FS.Firestore;
  private e2e!: Crypto;
  private identity!: Identity;
  private user: AuthUser | null = null;
  private uid = '';
  private readonly contacts = new Contacts();
  private readonly photos: Photos;

  private globalSubs: Unsub[] = [];
  private connectionsSub: Unsub | undefined;
  private recheckTimer: ReturnType<typeof setTimeout> | undefined;
  private connSubs = new Map<string, Unsub[]>();
  private intimateSubs = new Map<string, Unsub[]>();
  private friendSubs = new Map<string, Unsub>();
  /** Pessoas com a tela já aberta: o mural da amizade delas vem por inteiro até eu sair da conta. */
  private readonly openedMurals = new Set<string>();
  private retryTimers: ReturnType<typeof setTimeout>[] = [];
  private answerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Escritas ainda sem confirmação do servidor: ao sair, o app espera um pouco por elas. */
  private readonly writing = new Set<Promise<unknown>>();
  private session = newSession();
  private maintainTimer: ReturnType<typeof setTimeout> | undefined;
  /** O que ainda está aberto no banco, e como cifrar cada um. Chave: o caminho do documento. */
  private readonly plain = new Map<string, () => Promise<unknown> | null>();
  /** `${connId}/mural`, `/mood`, `/passing`, `/asks`, e `photos`: o servidor já disse o que existe. */
  private readonly confirmed = new Set<string>();
  /** Fotos de passagem que já abri, pra não abrir de novo a cada volta. */
  private readonly passed = new Map<string, { sealed: string; pair: Pair; photo: string; pic: string }>();

  // ---------- estado cru ----------
  private readonly answers = signal<Answers>(START_ANSWERS);
  private readonly draft = signal<MyDay>(EMPTY_DRAFT);
  /** null: não existe. undefined: ainda não sei. */
  private readonly profile = signal<Profile | null | undefined>(undefined);
  private readonly myStatus = signal<MyStatus | null | undefined>(undefined);
  private readonly connections = signal<Record<string, ConnDoc>>({});
  /** O servidor já confirmou quem são as minhas conexões. */
  private connectionsConfirmed = false;
  private pinsConfirmed = false;
  /** O servidor confirmou que a minha chave ainda é a que vale. Antes disso, nada é gravado sem a pessoa pedir. */
  private ownKeyConfirmed = false;
  readonly keyReplaced = signal(false);
  /** chave: uid da outra pessoa */
  private readonly nameDocs = signal<Record<string, string>>({});
  private readonly moodDocs = signal<Record<string, MoodDoc | null>>({});
  /** Fotos de perfil, cifradas pra cada conexão. chave: caminho do documento (`connections/{id}/faces/{uid}`). */
  private readonly faceDocs = signal<Record<string, Reportable>>({});
  /** Minha foto de perfil do formato antigo, ainda aberta no banco: aparece até ir pro aparelho. */
  private readonly oldFace = signal<string | null>(null);
  /** chave: `${connId}/${uid}/${Part}`. Sem entrada: ainda não sei. */
  private readonly partDocs = signal<Record<string, PartDoc | null>>({});
  private readonly invites = signal<{ code: string; data: InviteDoc; label: string; secret: string }[]>([]);
  private readonly incomingRequestDocs = signal<{ id: string; data: RequestDoc }[]>([]);
  private readonly outgoingRequestDocs = signal<{ id: string; data: RequestDoc }[]>([]);
  /** Chave de quem me mandou pedido, pra abrir o nome. Só vira contato se eu aceitar. */
  private readonly requestKeys = signal<Record<string, string>>({});
  readonly blocked = signal<BlockedPerson[]>([]);
  readonly incomingRequests = computed<ConnectionRequest[]>(() => {
    const blocked = new Set(this.blocked().map((b) => b.id));
    return this.incomingRequestDocs().filter((r) => !blocked.has(r.data.from)).map(({ id, data }) => this.toRequest(id, data, true));
  });
  readonly outgoingRequests = computed<ConnectionRequest[]>(() =>
    this.outgoingRequestDocs().map(({ id, data }) => this.toRequest(id, data, false)),
  );
  /** Recados do namoro. chave: uid da outra pessoa. Só tem entrada enquanto o namoro está confirmado pelos dois. */
  private readonly coupleNotes = signal<Record<string, Note[]>>({});
  /** Recados da amizade. chave: uid da outra pessoa. Só tem entrada enquanto a relação, qualquer que seja, está confirmada pelos dois. */
  private readonly friendNotes = signal<Record<string, Note[]>>({});
  readonly murals = computed<Record<string, MuralPost[]>>(() => {
    const [couple, friends] = [this.coupleNotes(), this.friendNotes()];
    const posts = (other: string, notes: Note[] = []) => notes.flatMap((n) => this.toPost(other, n) ?? []);
    return Object.fromEntries(Object.keys({ ...couple, ...friends }).map((id) => [id, joinMurals(posts(id, couple[id]), posts(id, friends[id]))]));
  });
  /** chave: id da conexão. */
  private readonly bells = signal<Record<string, Bell | null>>({});

  /** Fotos a caminho e pedidos de reenvio. chave: id da conexão. */
  private readonly passing = signal<Record<string, Listed<PassingDoc>[]>>({});
  private readonly asks = signal<Record<string, Listed<AskDoc>[]>>({});
  /** Minhas fotos de humor: o hash, ou a foto aberta do formato antigo. null: ainda não sei quais são. */
  private readonly moodPics = signal<Record<string, MoodPic> | null>(null);
  /** No Firestore, por enquanto, só nome e foto dos 6 humores padrão. */
  readonly moodPrefs = computed<MoodPrefs>(() => ({ ...EMPTY_MOOD_PREFS, labels: this.profile()?.labels ?? {}, photos: this.myMoodPhotos() }));
  private readonly myMoodPhotos = computed(() => Object.fromEntries(Object.entries<MoodPic>(this.moodPics() ?? {}).flatMap(([mood, { pic, open }]) => {
    const photo = open ?? (pic && this.photos.get(MINE, pic));
    return photo ? [[mood, photo]] : [];
  })) as Partial<Record<Mood, string>>);
  readonly canCustomizeMoods = false;
  readonly loading = computed(() => !this.answers()['connections']);
  readonly meReady = computed(() => this.answers()['status'] && this.answers()['connections']);
  readonly moodPhotosReady = computed(() => this.answers()['photos']
    && Object.values<MoodPic>(this.moodPics() ?? {}).every(({ pic }) => !pic || this.photos.get(MINE, pic) !== undefined));
  readonly requestsReady = computed(() => this.answers()['requestsIn'] && this.answers()['requestsOut']);
  readonly error = signal<string | null>(null);
  readonly myName = computed<string | null>(() => this.profile()?.name ?? null);
  /** O nome já está cifrado no perfil: não precisa mais ficar aberto no login. */
  readonly nameSafe = computed(() => !!this.profile() && !this.profile()!.plain);

  constructor(private readonly shelf: Shelf = new IdbShelf()) {
    this.photos = new Photos(shelf);
  }

  // ---------- estado derivado ----------
  readonly me = computed<MyDay>(() => ({ ...this.draft(), sharedAt: iso(this.myStatus()?.sharedAt) }));

  readonly people = computed<Person[]>(() => {
    const uid = this.uid;
    const conns = this.connections();
    const pins = this.contacts.pins();
    const nameDocs = this.nameDocs();
    const moods = this.moodDocs();
    const answers = this.answers();
    const bells = this.bells();

    const connected = Object.entries(conns).map(([id, c]): Person => {
      const other = c.members.find((m) => m !== uid) ?? '';
      const pair = this.contacts.pair(other);
      const at = (kind: string, author: string) => ({ path: `connections/${id}/${kind}/${author}`, author });
      const part = (name: Part, who: string) => this.openPart(id, who, name);
      const theirs = { wants: part('wants', other), intimate: part('intimate', other), facts: part('facts', other) };
      const mine = { wants: part('wants', uid), intimate: part('intimate', uid), facts: part('facts', uid) };
      const change = (kind: SavedChange['kind'], d: ReturnType<typeof part>): SavedChange[] =>
        d?.changed?.length ? [{ kind, at: iso(d.updatedAt), changed: kind === 'intimo' ? [] : d.changed }] : [];

      const doc = moods[other];
      const st = doc ? this.openMood(other) : undefined;
      const moodPhoto = st?.pic ? this.photos.get(id, st.pic) : null;
      const sharedAt = doc?.sharedAt;
      const name = (nameDocs[other] && this.contacts.open<string>(pair, 'name', at('names', other), nameDocs[other]))
        || pins?.[other]?.name;

      const answered = (...keys: string[]) => keys.every((k) => answers[`${id}/${k}`] !== false);
      const both = (p: Part) => answered(`${other}/${p}`, `${uid}/${p}`);
      // Sem a chave dela não dá pra abrir nada: enquanto não chega, ainda é "não sei".
      const keyed = answers['keys'] && answered('key');
      const ready = {
        name: !!name || (keyed && answered('name')),
        status: keyed && answered('status') && moodPhoto !== undefined,
        wants: keyed && both('wants') && both('intimate'),
        facts: keyed && both('facts'),
        mural: keyed && answered('mural', 'friendMural') && !this.notes(other).some((n) => {
          const pic = this.openPost(other, n)?.pic;
          return pic && this.photos.get(id, pic) === undefined;
        }),
        bell: answered('bell'),
      };
      return {
        id: other,
        name: name ?? (ready.name ? (this.contacts.trust(other) === 'waiting' && this.contacts.published()[other] === null ? OLD_APP_NAME : NO_NAME) : '…'),
        relation: c.relation,
        confirmedByMe: !!c.confirmedBy[uid],
        confirmedByThem: !!c.confirmedBy[other],
        mood: st?.mood ?? null,
        moodPhoto: moodPhoto ?? null,
        photo: this.faceOf(id, other) ?? null,
        topic: st ? st.note || st.topics.join(', ') || null : null,
        when: st ? iso(sharedAt) : null,
        theirWants: { ...theirs.wants?.values, ...theirs.intimate?.values } as Record<string, number>,
        myWants: { ...mine.wants?.values, ...mine.intimate?.values } as Record<string, number>,
        theirFacts: { ...theirs.facts?.values } as Record<string, string>,
        myFacts: { ...mine.facts?.values } as Record<string, string>,
        changes: [...change('quero', theirs.wants), ...change('intimo', theirs.intimate), ...change('coisinhas', theirs.facts)],
        bell: bells[id] ?? null,
        ready,
        security: keyed ? this.securityOf(other) : null,
        streakPause: c.streakPause ? { from: c.streakPause.from?.toMillis() ?? Date.now(), until: c.streakPause.until?.toMillis() ?? Date.now() } : null,
      };
    });

    const pending = this.invites().map(({ code, data, label, secret }): Person => ({
      id: code,
      inviteCode: secret ? `${code}.${secret}` : code,
      name: label,
      relation: data.relation,
      pending: true,
      confirmedByMe: true,
      confirmedByThem: false,
      mood: null,
      moodPhoto: null,
      photo: null,
      topic: null,
      when: null,
      theirWants: {},
      myWants: {},
      theirFacts: {},
      myFacts: {},
      changes: [],
      ready: ALL_READY,
      security: null,
    }));

    return [...connected.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), ...pending];
  });

  /** Com a chave mudada, o número é o da chave nova: é ela que precisa ser conferida antes de aceitar. */
  private securityOf(other: string): PersonSecurity {
    const state = this.contacts.trust(other);
    const newKey = state === 'changed' ? this.contacts.published()[other]! : undefined;
    const pair = newKey ? this.contacts.pairWith(other, newKey) : this.contacts.pair(other);
    return { state, ...(newKey ? { newKey } : {}), ...(pair ? { safetyNumber: pair.safetyNumber() } : {}) };
  }

  // ---------- abrir e fechar conteúdo ----------
  private otherOf(connId: string): string {
    return connId.split('_').find((m) => m !== this.uid) ?? '';
  }

  private openPart(connId: string, who: string, part: Part): (PartValue & { updatedAt: FS.Timestamp | null }) | undefined {
    const d = this.partDocs()[`${connId}/${who}/${part}`];
    if (!d) return undefined;
    if (!d.sealed) return { values: d.values ?? {}, changed: d.changed, updatedAt: d.updatedAt };
    const v = this.contacts.open<PartValue>(this.contacts.pair(this.otherOf(connId)), part, { path: `connections/${connId}/${part}/${who}`, author: who }, d.sealed);
    return v && { ...v, updatedAt: d.updatedAt };
  }

  /** O humor cifrado de uma conexão. */
  private openMood(other: string): SharedMood | undefined {
    const doc = this.moodDocs()[other];
    const path = `connections/${pairId(this.uid, other)}/mood/${other}`;
    return doc ? this.contacts.open<SharedMood>(this.contacts.pair(other), 'mood', { path, author: other }, doc.sealed, doc.commit) : undefined;
  }

  /** Recado cifrado. undefined: não abre (chave antiga), ou é do formato antigo. */
  private openPost(other: string, { path, data }: Note): MuralValue | undefined {
    return data.sealed ? this.contacts.open<MuralValue>(this.contacts.pair(other), 'mural', { path, author: data.author }, data.sealed, data.commit) : undefined;
  }

  /** undefined: não abre (chave antiga). Some da tela em vez de aparecer em branco. */
  private toPost(other: string, note: Note): MuralPost | undefined {
    const { id, path, data, friend } = note;
    const connId = pairId(this.uid, other);
    const pair = this.contacts.pair(other);
    const value: MuralValue | undefined = data.sealed ? this.openPost(other, note) : plainPost(data);
    if (!value || (value.drawing && drawingExpired(iso(data.createdAt)))) return undefined;
    const reaction = isSealed(data.reaction)
      ? this.contacts.open<string>(pair, 'reaction', { path: reactionPath(path, data.commit), author: data.author === this.uid ? other : this.uid }, data.reaction)
      : data.reaction;
    const photo = value.pic ? this.photos.get(connId, value.pic) : data.photo;
    return {
      id, text: value.text ?? '', mine: data.author === this.uid, createdAt: iso(data.createdAt), ...(friend ? { friend } : {}),
      ...(isMuralPhoto(photo) ? { photo } : photo === null ? { photoAway: true } : {}), ...(value.emoji ? { emoji: value.emoji } : {}),
      ...(value.drawing ? { drawing: value.drawing } : {}), ...(reaction ? { reaction } : {}),
    };
  }

  /** Só meu. undefined: não abre. */
  private openMine<T>(kind: VaultKind, path: string, sealed: unknown): T | undefined {
    if (!isSealed(sealed)) return undefined;
    try {
      return this.e2e.openMine<T>(this.identity, kind, path, sealed);
    } catch (e) {
      console.warn(`[cifra] não abriu: ${kind}`, e);
      return undefined;
    }
  }

  private sealMine(kind: VaultKind, path: string, value: unknown): string {
    this.refuseOldKey();
    return this.e2e.sealMine(this.identity, kind, path, value);
  }

  /** Minha chave foi trocada em outro aparelho: o que saísse daqui ninguém abriria, e cobriria o que é novo. */
  private refuseOldKey(): void {
    if (this.keyReplaced()) throw new UserError('A chave desta conta mudou em outro aparelho. Fecha e abre o app pra continuar.');
  }

  /** Aba Hábitos (core/habits): o mínimo pra ela ler e gravar cifrado sem crescer este arquivo. null: sem conta aberta. */
  habitsAccess(): HabitsAccess | null {
    if (!this.uid || !this.db || !this.identity) return null;
    return {
      uid: this.uid, db: this.db, sdk: this.sdk,
      sealMine: (kind, path, value) => this.sealMine(kind, path, value),
      openMine: <T>(kind: VaultKind, path: string, sealed: unknown) => this.openMine<T>(kind, path, sealed),
      sealFor: (other, kind, path, value) => this.writable(other).seal(kind, path, value),
      openFrom: <T>(other: string, kind: PairKind, path: string, author: string, sealed: string) =>
        this.contacts.open<T>(this.contacts.pair(other), kind, { path, author }, sealed),
      track: (work) => this.track(work),
    };
  }

  /** Pra escrever: só com a chave que eu já conhecia. Nunca manda aberto, nem pra uma chave que mudou. */
  private writable(personId: string): Pair {
    this.refuseOldKey();
    const pair = this.contacts.writable(personId);
    if (pair) return pair;
    const name = this.people().find((p) => p.id === personId)?.name ?? 'A outra pessoa';
    if (this.contacts.trust(personId) === 'changed') throw new UserError(`${name} está com uma chavinha nova.`);
    if (this.contacts.published()[personId] === undefined) throw new UserError('Não deu pra conferir a chave agora. Vê a internet e tenta de novo?');
    throw new UserError(`${name} ainda usa uma versão antiga do app. Pede pra atualizar, e aí dá pra mandar.`);
  }

  private track<T>(work: Promise<T>): Promise<T> {
    this.writing.add(work);
    void work.catch(() => {}).finally(() => this.writing.delete(work));
    return work;
  }

  /** Espera o que ainda está indo pro servidor, inclusive o que ficou na fila de outra abertura. false: não deu tempo. */
  async settle(ms: number): Promise<boolean> {
    if (!this.uid || !this.db) return true;
    const sent = Promise.allSettled([...this.writing]).then(() => this.sdk.waitForPendingWrites(this.db)).then(() => true, () => false);
    return Promise.race([sent, new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
  }

  // ---------- ciclo de vida ----------
  async start(user: AuthUser, identity: Identity | null): Promise<void> {
    if (!identity) throw new Error('Sem a chave da conta não dá pra abrir nada.');
    if (this.uid === user.uid && this.identity === identity) return;
    this.stop();
    this.user = user;
    this.uid = user.uid;
    this.identity = identity;
    storage.remove(OLD_DRAFT_KEY);
    this.draft.set(storage.get(draftKey(this.uid), EMPTY_DRAFT));
    Object.keys(START_ANSWERS).forEach((k) => this.waitFor(k));

    const session = this.session;
    const [sdk, db, e2e] = await Promise.all([import('../fs'), firestore(), loadCrypto()]);
    // Saiu da conta enquanto o banco abria.
    if (this.session !== session) return;
    this.sdk = sdk;
    this.db = db;
    this.e2e = e2e;
    this.contacts.start(identity, e2e);
    this.photos.start(identity, e2e);
    const myKey = e2e.exportPublicKey(identity);
    const restarted = storage.get<string>(restartKey(this.uid), '');
    if (restarted === myKey) await this.clearOldKey().catch((e) => console.warn('[cifra] recomeço', e));
    if (this.session !== session) return;
    const { doc, collection, query, where, orderBy, onSnapshot } = sdk;
    const mine = `users/${this.uid}`;
    this.watchConnections();

    // Escuta antes de conferir o perfil: essa conferência espera a rede, e o que está no cache já pode aparecer.
    this.globalSubs.push(
      onSnapshot(doc(db, 'publicKeys', this.uid), WITH_METADATA, (s) => {
        if (s.metadata.fromCache || s.metadata.hasPendingWrites) return;
        this.ownKeyConfirmed = s.data()?.['key'] === myKey;
        this.keyReplaced.set(!this.ownKeyConfirmed);
        // Um recomeço que não chegou a valer: nada pra limpar. Só o servidor sabe, porque a resposta dele pode ter se perdido.
        if (this.ownKeyConfirmed && storage.get<string>(restartKey(this.uid), myKey) !== myKey) storage.remove(restartKey(this.uid));
        this.pinMissing();
        this.maintainSoon();
      }, (e) => this.fail('minha chave', e)),

      // As chaves que eu já conheço primeiro: sem elas o resto não abre.
      onSnapshot(collection(db, 'users', this.uid, 'keys'), WITH_METADATA, (snap) => {
        if (!isAnswer(snap) && !this.contacts.pins()) return;
        this.contacts.load(Object.fromEntries(snap.docs.flatMap((d) => {
          const contact = this.openMine<Contact>('contact', `${mine}/keys/${d.id}`, d.data()['sealed']);
          return contact ? [[d.id, contact]] : [];
        })));
        if (!snap.metadata.fromCache) this.pinsConfirmed = true;
        this.answer('keys');
        this.pinMissing();
        this.findPhotos();
        this.maintainSoon();
      }, (e) => this.fail('chaves', e, 'keys')),

      onSnapshot(doc(db, 'users', this.uid), WITH_METADATA, (s) => {
        if (!isAnswer(s)) return;
        this.profile.set(s.exists() ? this.toProfile(s.data()) : null);
        this.maintainSoon();
      }, (e) => this.fail('perfil', e)),

      // Documentos à parte, e não no perfil: cada foto é quase um documento inteiro.
      onSnapshot(collection(db, 'users', this.uid, 'moodPhotos'), WITH_METADATA, (snap) => {
        if (!isAnswer(snap) && !this.moodPics()) return;
        let oldFace: string | null = null;
        this.moodPics.set(Object.fromEntries(snap.docs.flatMap((d): [string, MoodPic][] => {
          const { photo: open, sealed } = d.data() as { photo?: string; sealed?: string };
          // Foto de perfil do formato antigo, aberta e lida por quem estava conectado: vai pro aparelho e sai do banco.
          if (isProfileDoc(d.id)) {
            oldFace = isProfilePhoto(open) ? open : null;
            this.whenPlain(rel(d.ref.path), true, () => this.sealOldFace(open, d.ref));
            return [];
          }
          // No formato antigo o documento levava o nome do humor. No novo, o nome vai cifrado, junto com o hash da foto.
          this.whenPlain(rel(d.ref.path), !!open, () => this.sealMoodPhoto(d.id as Mood, open!, d.ref));
          if (open) return [[d.id, { open }]];
          const own = this.openMine<MoodPhoto>('moodPhoto', rel(d.ref.path), sealed);
          return own ? [[own.mood, { pic: own.pic }]] : [];
        })));
        this.oldFace.set(oldFace);
        if (!snap.docs.some((d) => isProfileDoc(d.id))) this.forgetPlain((p) => p === `${mine}/moodPhotos/perfil`);
        if (!snap.metadata.fromCache) this.confirmed.add('photos');
        this.findPhotos();
        this.maintainSoon();
        this.answer('photos');
      }, (e) => this.fail('fotos dos humores', e, 'photos')),

      onSnapshot(doc(db, 'statuses', this.uid), WITH_METADATA, (s) => {
        if (!isAnswer(s)) return;
        const st = s.exists() ? this.toMyStatus(s.data()) : null;
        this.myStatus.set(st);
        // Primeira carga num aparelho novo: começa o rascunho a partir do que já foi compartilhado.
        if (st && this.draft().mood === null) {
          this.setDraft({ mood: st.mood, note: st.note, topics: st.topics, viewers: st.viewers, sharedAt: null });
        }
        this.answer('status');
        this.findPhotos();
        this.maintainSoon();
      }, (e) => this.fail('status', e, 'status')),

      onSnapshot(
        query(collection(db, 'invites'), where('from', '==', this.uid), where('usedBy', '==', null), orderBy('createdAt', 'desc')),
        (snap) => this.invites.set(snap.docs.map((d) => {
          const data = d.data() as InviteDoc;
          const own = this.openMine<{ label: string; secret: string }>('invite', `invites/${d.id}`, data.mine);
          return { code: d.id, data, label: own?.label ?? data.label ?? 'Convite', secret: own?.secret ?? '' };
        })),
        (e) => this.fail('convites', e),
      ),

      onSnapshot(
        query(collection(db, 'requests'), where('to', '==', this.uid)),
        WITH_METADATA,
        (snap) => {
          this.incomingRequestDocs.set(snap.docs.map((d) => ({ id: d.id, data: d.data() as RequestDoc })));
          this.fetchRequestKeys();
          if (isAnswer(snap)) this.answer('requestsIn');
        },
        (e) => this.fail('pedidos recebidos', e, 'requestsIn'),
      ),

      onSnapshot(
        query(collection(db, 'requests'), where('from', '==', this.uid)),
        WITH_METADATA,
        (snap) => {
          this.outgoingRequestDocs.set(snap.docs.map((d) => {
            const data = d.data() as RequestDoc;
            this.whenPlain(`requests/${d.id}`, data.fromName !== `@${data.fromUsername}`, () => this.sealRequestName(d.id, data));
            return { id: d.id, data };
          }));
          if (isAnswer(snap)) this.answer('requestsOut');
          this.maintainSoon();
        },
        (e) => this.fail('pedidos enviados', e, 'requestsOut'),
      ),

      onSnapshot(
        collection(db, 'users', this.uid, 'blocks'),
        (snap) => {
          this.blocked.set(snap.docs.map((d) => {
            const path = `${mine}/blocks/${d.id}`;
            const { name: open, sealed, createdAt } = d.data() as { name?: string; sealed?: string; createdAt: FS.Timestamp | null };
            this.whenPlain(path, !sealed && !!createdAt, () => sdk.setDoc(d.ref, { sealed: this.sealMine('blockName', path, open ?? ''), createdAt }));
            // Mesmo sem conseguir abrir o nome, o bloqueio continua valendo e aparece na lista.
            return { id: d.id, name: open || this.openMine<string>('blockName', path, sealed) || NO_NAME };
          }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
          this.maintainSoon();
        },
        (e) => this.fail('bloqueios', e),
      ),
    );

    try {
      // O @ vira uma chave pública (só @ → uid) pra qualquer pessoa logada achar quem convidar.
      await this.ensureUsername();
    } catch (e) {
      console.warn('[firestore] nome de usuário', e);
    }
  }

  /** WITH_METADATA: avisa de novo quando o servidor confirma uma escrita local. */
  private watchConnections(): void {
    const { collection, query, where, onSnapshot } = this.sdk;
    const db = this.db;
    this.connectionsSub = onSnapshot(query(collection(db, 'connections'), where('members', 'array-contains', this.uid)), WITH_METADATA, (snap) => {
      const next: Record<string, ConnDoc> = {};
      const unconfirmed = new Set<string>();
      snap.forEach((d) => {
        if (d.metadata.hasPendingWrites) {
          // Conexão que acabei de criar: até o servidor confirmar, as regras negam ler os dados da outra pessoa.
          if (!this.connSubs.has(d.id)) return;
          unconfirmed.add(d.id);
        }
        next[d.id] = d.data() as ConnDoc;
      });
      if (!snap.metadata.fromCache) this.connectionsConfirmed = true;
      this.syncConnectionListeners(next, unconfirmed);
      this.connections.set(next);
      if (isAnswer(snap)) this.answer('connections');
      this.pinMissing();
      this.findPhotos();
      this.maintainSoon();
    }, (e) => this.fail('conexões', e, 'connections'));
  }

  private stopConnections(): void {
    this.connectionsSub?.();
    this.connectionsSub = undefined;
    clearTimeout(this.recheckTimer);
  }

  /**
   * O mural fechou sem a conexão ter mudado: quando o outro desfaz, às vezes a mudança da conexão não chega
   * (visto no emulador). Escutar de novo traz o que vale agora.
   */
  private recheckConnections(connId: string): void {
    clearTimeout(this.recheckTimer);
    this.recheckTimer = setTimeout(() => {
      const conn = this.connections()[connId];
      if (!conn || !connIntimateOpen(conn)) return;
      this.stopConnections();
      this.watchConnections();
    }, RECHECK_MS);
  }

  /** Garante o mapa público `usernames/{@} → uid` do usuário logado. */
  private async ensureUsername(): Promise<void> {
    const username = normalizeUsername(this.user?.username ?? '');
    const { doc, getDoc, setDoc, serverTimestamp } = this.sdk;
    const ref = doc(this.db, 'usernames', username);
    const cur = await getDoc(ref);
    if (cur.exists()) return;
    try {
      await setDoc(ref, { uid: this.uid, updatedAt: serverTimestamp() });
    } catch {
      // Se outra aba criou o mesmo mapa ao mesmo tempo, tudo bem: já está lá.
    }
  }

  private toProfile(d: FS.DocumentData): Profile {
    if (!isSealed(d['sealed'])) return { name: d['name'] ?? '', labels: d['moodLabels'] ?? {}, plain: true };
    const own = this.openMine<Pick<Profile, 'name' | 'labels' | 'pic'>>('profile', `users/${this.uid}`, d['sealed']);
    const pic = typeof own?.pic === 'string' ? { pic: own.pic } : {};
    return { name: own?.name || (this.user?.name ?? ''), labels: own?.labels ?? {}, ...pic, ...('name' in d ? { plain: true } : {}) };
  }

  private toMyStatus(d: FS.DocumentData): MyStatus | null {
    const sharedAt = (d['sharedAt'] as FS.Timestamp | null) ?? null;
    if (!isSealed(d['sealed'])) {
      const { mood, note, topics, viewers } = d as Pick<MyStatus, 'mood' | 'note' | 'topics' | 'viewers'>;
      return { mood, note, topics, viewers, sent: [], sharedAt, plain: true };
    }
    const own = this.openMine<Omit<MyStatus, 'sharedAt'>>('status', `statuses/${this.uid}`, d['sealed']);
    return own ? { ...own, sharedAt } : null;
  }

  private toRequest(id: string, data: RequestDoc, incoming: boolean): ConnectionRequest {
    const key = incoming ? this.contacts.key(data.from) ?? this.requestKeys()[data.from] : undefined;
    const name = key && data.sealed
      ? this.contacts.open<string>(this.contacts.pairWith(data.from, key), 'name', { path: `requests/${id}`, author: data.from }, data.sealed)
      : undefined;
    return {
      id,
      fromUid: data.from,
      fromName: (incoming ? name : this.myName()) ?? data.fromName ?? `@${data.fromUsername}`,
      fromUsername: data.fromUsername,
      toUid: data.to,
      toUsername: data.toUsername,
      relation: data.relation,
      createdAt: iso(data.createdAt),
      incoming,
    };
  }

  /** A chave de quem me mandou pedido, uma leitura por pessoa. */
  private fetchRequestKeys(): void {
    const { doc, getDoc } = this.sdk;
    const session = this.session;
    for (const { data } of this.incomingRequestDocs()) {
      if (!data.sealed || this.contacts.key(data.from) || !this.once(`chave-pedido/${data.from}`)) continue;
      void getDoc(doc(this.db, 'publicKeys', data.from)).then((s) => {
        const key = s.data()?.['key'] as string | undefined;
        if (key && this.session === session) this.requestKeys.update((k) => ({ ...k, [data.from]: key }));
      }).catch((e) => console.warn('[firestore] chave do pedido', e));
    }
  }

  async refresh(): Promise<void> {
    const user = this.user;
    const identity = this.identity;
    if (!user || !identity || !this.sdk) return;
    const { doc, collection, query, where, getDocFromServer, getDocsFromServer } = this.sdk;
    const hadError = this.error() !== null;
    // Do servidor, não do cache: sem internet isto rejeita, e a tela diz que não deu.
    await Promise.all([
      getDocFromServer(doc(this.db, 'statuses', user.uid)),
      getDocsFromServer(query(collection(this.db, 'connections'), where('members', 'array-contains', user.uid))),
    ]);
    // Escuta que caiu com erro não volta sozinha: com o servidor de volta, liga tudo de novo.
    if (hadError && this.user === user) {
      this.stop();
      this.error.set(null);
      // Sem esperar: o start ainda confere o perfil, e os dados chegam pelas escutas.
      this.start(user, identity).catch((e) => this.fail('religar', e));
    }
  }

  stop(): void {
    this.session = newSession();
    clearTimeout(this.maintainTimer);
    this.maintainTimer = undefined;
    this.globalSubs.forEach((u) => u());
    this.connSubs.forEach((l) => l.forEach((u) => u()));
    this.intimateSubs.forEach((l) => l.forEach((u) => u()));
    this.friendSubs.forEach((u) => u());
    this.retryTimers.forEach(clearTimeout);
    this.answerTimers.forEach(clearTimeout);
    this.answerTimers.clear();
    this.answers.set(START_ANSWERS);
    this.globalSubs = [];
    this.stopConnections();
    this.connSubs.clear();
    this.intimateSubs.clear();
    this.friendSubs.clear();
    this.openedMurals.clear();
    this.retryTimers = [];
    this.plain.clear();
    this.connectionsConfirmed = false;
    this.pinsConfirmed = false;
    this.ownKeyConfirmed = false;
    this.keyReplaced.set(false);
    this.uid = '';
    this.user = null;
    this.contacts.stop();
    this.photos.stop();
    this.confirmed.clear();
    this.passed.clear();
    this.draft.set(EMPTY_DRAFT);
    this.profile.set(undefined);
    this.myStatus.set(undefined);
    this.connections.set({});
    this.nameDocs.set({});
    this.moodDocs.set({});
    this.faceDocs.set({});
    this.oldFace.set(null);
    this.partDocs.set({});
    this.invites.set([]);
    this.incomingRequestDocs.set([]);
    this.outgoingRequestDocs.set([]);
    this.requestKeys.set({});
    this.blocked.set([]);
    this.coupleNotes.set({});
    this.friendNotes.set({});
    this.moodPics.set(null);
    this.passing.set({});
    this.asks.set({});
    this.bells.set({});
  }

  // ---------- o que já respondeu ----------
  /** Passa a esperar uma resposta, por tempo limitado: sem internet ela pode não vir, e o esqueleto não pode ficar preso. */
  private waitFor(key: string): void {
    this.answers.update((a) => ({ ...a, [key]: false }));
    const wait = navigator.onLine === false ? ANSWER_WAIT_OFFLINE_MS : ANSWER_WAIT_MS;
    clearTimeout(this.answerTimers.get(key));
    this.answerTimers.set(key, setTimeout(() => this.answer(key), wait));
  }

  private answer(key: string): void {
    clearTimeout(this.answerTimers.get(key));
    this.answerTimers.delete(key);
    // Chave que já saiu (conexão desfeita) não volta.
    if (this.answers()[key] === false) this.answers.update((a) => ({ ...a, [key]: true }));
  }

  private forgetAnswers(match: (key: string) => boolean): void {
    for (const [key, timer] of this.answerTimers) {
      if (!match(key)) continue;
      clearTimeout(timer);
      this.answerTimers.delete(key);
    }
    this.answers.update((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !match(k))));
  }

  // ---------- listeners por conexão ----------
  private syncConnectionListeners(next: Record<string, ConnDoc>, unconfirmed: ReadonlySet<string>): void {
    for (const [id, subs] of this.connSubs) {
      if (!next[id]) {
        subs.forEach((u) => u());
        this.connSubs.delete(id);
        this.closeIntimate(id);
        this.closeFriendMural(id);
        this.forgetPlain((path) => path.startsWith(`connections/${id}/`));
        this.faceDocs.update((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith(`connections/${id}/`))));
        this.forgetAnswers((k) => k.startsWith(`${id}/`));
        // Se a gente se conectar de novo, começa do começo.
        const other = this.otherOf(id);
        for (const t of this.session.tried) if (t.includes(other)) this.session.tried.delete(t);
        this.nameDocs.update((m) => without(m, other));
        this.moodDocs.update((m) => without(m, other));
        this.contacts.published.update((m) => without(m, other));
        this.passing.update((m) => without(m, id));
        this.asks.update((m) => without(m, id));
        for (const k of this.confirmed) if (k.startsWith(`${id}/`)) this.confirmed.delete(k);
        for (const p of this.passed.keys()) if (p.startsWith(`connections/${id}/`)) this.passed.delete(p);
        this.partDocs.update((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(`${id}/`))));
      }
    }
    for (const [id, c] of Object.entries(next)) {
      const other = c.members.find((m) => m !== this.uid)!;
      if (!this.connSubs.has(id)) this.connSubs.set(id, this.openConnection(id, other));
      const open = connIntimateOpen(c);
      const confirmed = bothConfirmed(c);
      // Só abre depois da confirmação do servidor; antes disso as regras negariam e os listeners morreriam.
      if (open && !unconfirmed.has(id) && !this.intimateSubs.has(id)) this.intimateSubs.set(id, this.openIntimate(id, other));
      if (!open) this.closeIntimate(id);
      if (confirmed && !unconfirmed.has(id) && !this.friendSubs.has(id)) this.openFriendMural(id, other);
      if (!confirmed) this.closeFriendMural(id);
    }
  }

  private openConnection(id: string, other: string): Unsub[] {
    const { doc, collection, onSnapshot } = this.sdk;
    const at = (...path: string[]) => doc(this.db, 'connections', id, ...path);
    const [key, name, status] = [`${id}/key`, `${id}/name`, `${id}/status`];
    [key, name, status].forEach((k) => this.waitFor(k));
    return [
      onSnapshot(doc(this.db, 'publicKeys', other), WITH_METADATA, (s) => {
        if (!isAnswer(s)) return;
        const published = (s.data()?.['key'] as string | undefined) ?? null;
        this.contacts.published.update((p) => ({ ...p, [other]: published }));
        this.pinMissing();
        this.answer(key);
        this.findPhotos();
        this.maintainSoon();
      }, (e) => this.fail('chave', e, key)),
      onSnapshot(at('names', other), WITH_METADATA, (s) => {
        if (!isAnswer(s)) return;
        this.nameDocs.update((n) => (s.exists() ? { ...n, [other]: s.data()['sealed'] as string } : without(n, other)));
        this.answer(name);
        this.maintainSoon();
      }, () => this.answer(name)),
      // As duas fotos de perfil, a dela e a minha. Extra: sem ela, fica a inicial.
      onSnapshot(collection(this.db, 'connections', id, 'faces'), WITH_METADATA, (snap) => {
        if (!isAnswer(snap)) return;
        const prefix = `connections/${id}/faces/`;
        this.faceDocs.update((f) => ({
          ...Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith(prefix))),
          ...Object.fromEntries(snap.docs.map((d) => [rel(d.ref.path), { sealed: d.data()['sealed'], commit: d.data()['commit'] } as Reportable])),
        }));
        if (!snap.metadata.fromCache) this.confirmed.add(`${id}/faces`);
        this.maintainSoon();
      }, (e) => {
        // Conexão apagada (a outra pessoa saiu ou excluiu a conta): fica a inicial, sem erro no console.
        const prefix = `connections/${id}/faces/`;
        this.faceDocs.update((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith(prefix))));
        if ((e as { code?: string }).code !== 'permission-denied') console.warn('[firestore] fotos de perfil', e);
      }),
      onSnapshot(at('mood', other), WITH_METADATA, (s) => {
        if (!isAnswer(s)) return;
        this.moodDocs.update((m) => ({ ...m, [other]: (s.data() as MoodDoc | undefined) ?? null }));
        if (!s.metadata.fromCache) this.confirmed.add(`${id}/mood`);
        this.answer(status);
        this.findPhotos();
        this.maintainSoon();
      }, () => {
        this.moodDocs.update((m) => ({ ...m, [other]: null }));
        this.answer(status);
      }),
      this.watchPart(id, other, 'wants'),
      this.watchPart(id, this.uid, 'wants'),
      this.watchList(id, 'passing', this.passing),
      this.watchList(id, 'asks', this.asks),
    ];
  }

  private watchList<T>(connId: string, name: 'passing' | 'asks', into: WritableSignal<Record<string, Listed<T>[]>>): Unsub {
    const { collection, onSnapshot } = this.sdk;
    return onSnapshot(collection(this.db, 'connections', connId, name), WITH_METADATA, (snap) => {
      into.update((all) => ({ ...all, [connId]: snap.docs.map((d) => ({ id: d.id, data: d.data() as T, pending: d.metadata.hasPendingWrites })) }));
      if (!snap.metadata.fromCache) this.confirmed.add(`${connId}/${name}`);
      this.maintainSoon();
    }, (e) => console.warn(`[firestore] ${name}`, e));
  }

  private watchPart(connId: string, uid: string, part: Part): Unsub {
    const { doc, onSnapshot, setDoc } = this.sdk;
    const key = `${connId}/${uid}/${part}`;
    const path = `connections/${connId}/${part}/${uid}`;
    this.waitFor(key);
    return onSnapshot(
      doc(this.db, 'connections', connId, part, uid),
      WITH_METADATA,
      (s) => {
        // Vazio que veio só do cache ainda é "não sei": salvar em cima dele apagaria o que está no servidor.
        if (!isAnswer(s)) return;
        const d = (s.data() as PartDoc | undefined) ?? null;
        this.partDocs.update((w) => ({ ...w, [key]: d }));
        this.answer(key);
        if (uid !== this.uid) return;
        this.whenPlain(path, !!d && !d.sealed && !!d.updatedAt, () => {
          const pair = this.contacts.writable(this.otherOf(connId));
          return pair && setDoc(s.ref, { sealed: pair.seal(part, path, { values: d!.values ?? {}, changed: d!.changed ?? [] }), updatedAt: d!.updatedAt });
        });
        this.maintainSoon();
      },
      () => {
        this.partDocs.update((w) => ({ ...w, [key]: null }));
        this.answer(key);
      },
    );
  }

  private openIntimate(id: string, other: string): Unsub[] {
    return [
      this.watchPart(id, other, 'intimate'), this.watchPart(id, this.uid, 'intimate'),
      this.watchPart(id, other, 'facts'), this.watchPart(id, this.uid, 'facts'),
      this.watchMural(id, other),
      this.watchBell(id),
    ];
  }

  /** O meu sininho com essa pessoa. Só no celular: no site não tem widget pra conferir. */
  private watchBell(connId: string): Unsub {
    if (!Capacitor.isNativePlatform()) return () => {};
    const { doc, onSnapshot, setDoc } = this.sdk;
    const key = `${connId}/bell`;
    const ref = doc(this.db, 'connections', connId, 'bell', this.uid);
    const show = (bell: Bell | null) => this.bells.update((m) => ({ ...m, [connId]: bell }));
    const none = () => {
      show(null);
      this.answer(key);
    };
    let address = '';
    let created = false;
    let stopBell: Unsub = () => {};
    this.waitFor(key);
    const stopAddress = onSnapshot(ref, WITH_METADATA, (s) => {
      const next = (s.data()?.['address'] as string | undefined) ?? '';
      if (next && next === address) return;
      stopBell();
      if (next) {
        address = next;
        stopBell = onSnapshot(doc(this.db, 'bells', next), WITH_METADATA, (b) => {
          show({ url: documentUrl(`bells/${next}`), at: iso(b.data()?.['at'] as FS.Timestamp | undefined) });
          if (isAnswer(b)) this.answer(key);
        }, none);
      } else if (created || address) {
        // Recusado, ou apagado por quem está desfazendo a conexão: criar de novo aqui deixaria lixo pra trás.
        none();
      } else if (!s.metadata.fromCache) {
        created = true;
        setDoc(ref, { address: newBellAddress() }).catch(none);
      }
    }, none);
    return () => {
      stopAddress();
      stopBell();
    };
  }

  /**
   * Toca o sininho de quem recebeu: o widget dela avisa que tem novidade, sem dizer qual. É um extra, então vai
   * à parte do envio: uma falha aqui não pode impedir o recado de sair.
   */
  private async ring(personId: string): Promise<void> {
    const { doc, getDoc, setDoc, serverTimestamp } = this.sdk;
    try {
      // Sem endereço, a pessoa só usa o site.
      const address = (await getDoc(doc(this.db, 'connections', pairId(this.uid, personId), 'bell', personId))).data()?.['address'] as string | undefined;
      if (address) await setDoc(doc(this.db, 'bells', address), { at: serverTimestamp() });
    } catch {
      // Sem registrar: o erro do Firestore poderia levar o endereço junto.
    }
  }

  /** Apaga a hora dos dois sininhos. Antes de desfazer a conexão, que leva os endereços junto: depois, ninguém mais lê. */
  private async clearBells(connId: string, other: string): Promise<void> {
    const { doc, getDoc, writeBatch } = this.sdk;
    try {
      const batch = writeBatch(this.db);
      for (const uid of [this.uid, other]) {
        const address = (await getDoc(doc(this.db, 'connections', connId, 'bell', uid))).data()?.['address'] as string | undefined;
        if (address) batch.delete(doc(this.db, 'bells', address));
      }
      await batch.commit();
    } catch {
      // Sobra só uma hora solta, num endereço que ninguém mais usa.
    }
  }

  /** Onde moram os recados: os do namoro e os da amizade ficam separados, e as regras de cada um também. */
  private muralCol(connId: string, friend: boolean): FS.CollectionReference {
    const { collection } = this.sdk;
    return friend ? collection(this.db, 'connections', connId, 'friendship', 'wall', 'mural') : collection(this.db, 'connections', connId, 'mural');
  }

  /** Mural do casal: os recados mais novos, em tempo real. Abre e fecha junto com a parte íntima. */
  private watchMural(connId: string, other: string): Unsub {
    const { query, orderBy, limit } = this.sdk;
    return this.watchNotes(connId, other, false, query(this.muralCol(connId, false), orderBy('createdAt', 'desc'), limit(MURAL_PAGE)));
  }

  /**
   * Mural da amizade. Quem tem muitos amigos não paga por todos a cada abertura: até a tela da pessoa abrir, vêm só
   * os recados da última semana, que é o que as Novidades mostram.
   */
  private openFriendMural(connId: string, other: string): void {
    const { query, where, orderBy, limit, Timestamp } = this.sdk;
    this.friendSubs.get(connId)?.();
    const col = this.muralCol(connId, true);
    const newest = [orderBy('createdAt', 'desc'), limit(MURAL_PAGE)];
    const notes = this.openedMurals.has(other)
      ? query(col, ...newest)
      : query(col, where('createdAt', '>=', Timestamp.fromMillis(Date.now() - FEED_MAX_AGE_MS)), ...newest);
    this.friendSubs.set(connId, this.watchNotes(connId, other, true, notes));
  }

  openMural(personId: string): void {
    if (this.openedMurals.has(personId)) return;
    this.openedMurals.add(personId);
    const connId = pairId(this.uid, personId);
    // Sem conexão ainda, ela já abre por inteiro quando chegar.
    if (this.friendSubs.has(connId)) this.openFriendMural(connId, personId);
  }

  /** Os recados que conheço da pessoa, dos dois murais. */
  private notes(other: string): Note[] {
    return [...(this.coupleNotes()[other] ?? []), ...(this.friendNotes()[other] ?? [])];
  }

  private watchNotes(connId: string, other: string, friend: boolean, notes: FS.Query): Unsub {
    const { onSnapshot, updateDoc } = this.sdk;
    const key = `${connId}/${friend ? 'friendMural' : 'mural'}`;
    const into = friend ? this.friendNotes : this.coupleNotes;
    this.waitFor(key);
    return onSnapshot(
      notes,
      WITH_METADATA,
      (snap) => {
        // Recado recém-postado ainda sem a hora do servidor: usa a estimativa local.
        const docs = snap.docs.map((d) => ({ ref: d.ref, note: { id: d.id, path: rel(d.ref.path), friend, data: d.data({ serverTimestamps: 'estimate' }) as MuralDoc } }));
        into.update((m) => ({ ...m, [other]: docs.map(({ note }) => note) }));
        if (isAnswer(snap)) this.answer(key);
        if (!snap.metadata.fromCache) this.confirmed.add(key);
        this.findPhotos();
        for (const { ref, note: { path, data } } of docs) {
          // Foto do formato antigo: guarda enquanto dá, antes de o autor trocar pelo hash.
          if (!data.sealed && isMuralPhoto(data.photo)) void this.photos.keep(connId, data.photo, data.createdAt?.toMillis());
          if (data.author === this.uid) this.whenPlain(path, !data.sealed, () => this.sealPost(ref, path, data, true));
          else {
            // Só depois que o autor cifrou o recado: a reação vai presa ao conteúdo cifrado.
            const emoji = data.sealed && data.reaction ? this.looseReaction(other, path, data) : undefined;
            this.whenPlain(`${path}#reaction`, !!emoji, () => {
              const pair = this.contacts.writable(other);
              return pair && updateDoc(ref, { reaction: pair.seal('reaction', reactionPath(path, data.commit), emoji) });
            });
          }
        }
        this.maintainSoon();
      },
      () => {
        this.dropMural(into, other);
        this.answer(key);
        this.recheckConnections(connId);
      },
    );
  }

  /**
   * Cifra um recado meu do formato antigo. Autor, hora e reação ficam como estão. A foto sai do banco, então antes tem que
   * estar guardada aqui. `send`: manda também de passagem, porque é recado que aparece na tela da outra pessoa.
   * null: ainda não tem chave. false: não deu pra guardar a foto.
   */
  private sealPost(ref: FS.DocumentReference, path: string, data: MuralDoc, send: boolean): Promise<boolean> | null {
    const { writeBatch, deleteField } = this.sdk;
    const connId = path.split('/')[1];
    const pair = this.contacts.writable(this.otherOf(connId));
    if (!pair) return null;
    return (async () => {
      const { photo, createdAt } = data;
      const kept = isMuralPhoto(photo) ? await this.photos.keep(connId, photo, createdAt?.toMillis()) : undefined;
      if (kept && !kept.safe) return false;
      const value: MuralValue = { ...plainPost(data), ...(kept ? { pic: kept.hash } : {}) };
      const batch = writeBatch(this.db);
      batch.update(ref, { ...pair.sealReportable('mural', path, value), text: deleteField(), photo: deleteField(), emoji: deleteField(), drawing: deleteField() });
      if (kept && send) this.passOn(batch, connId, pair, kept.hash, photo!);
      await this.track(batch.commit());
      return true;
    })();
  }

  /** Minha reação que ainda não está presa ao recado cifrado: aberta, ou de quando o recado ainda era aberto. */
  private looseReaction(other: string, path: string, { reaction, commit }: MuralDoc): string | undefined {
    if (!isSealed(reaction)) return reaction;
    try {
      this.contacts.pair(other)?.open('reaction', { path: reactionPath(path, commit), author: this.uid }, reaction);
      return undefined;
    } catch {
      return this.contacts.open<string>(this.contacts.pair(other), 'reaction', { path: reactionPath(path, undefined), author: this.uid }, reaction);
    }
  }

  private dropMural(into: WritableSignal<Record<string, Note[]>>, other: string): void {
    into.update((m) => without(m, other));
  }

  private closeFriendMural(id: string): void {
    this.friendSubs.get(id)?.();
    this.friendSubs.delete(id);
    this.dropMural(this.friendNotes, this.otherOf(id));
    this.confirmed.delete(`${id}/friendMural`);
    this.forgetPlain((path) => path.startsWith(`connections/${id}/friendship/`));
    this.forgetAnswers((k) => k === `${id}/friendMural`);
  }

  private closeIntimate(id: string): void {
    this.intimateSubs.get(id)?.forEach((u) => u());
    this.intimateSubs.delete(id);
    this.dropMural(this.coupleNotes, this.otherOf(id));
    this.confirmed.delete(`${id}/mural`);
    this.bells.update((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)));
    // Some da memória também, não só da tela.
    this.partDocs.update((w) => Object.fromEntries(Object.entries(w).filter(([k]) => !k.startsWith(`${id}/`) || k.endsWith('/wants'))));
    // O mural da amizade e a foto de perfil continuam: só sai o que é do namoro.
    this.forgetPlain((path) => path.startsWith(`connections/${id}/`) && !/\/(wants|friendship|faces|names|mood|passing|asks)\//.test(path));
    this.forgetAnswers((k) => k.startsWith(`${id}/`) && /\/(intimate|facts|mural|bell)$/.test(k));
  }

  // ---------- chaves das outras pessoas ----------
  /** A primeira chave que aparece fica guardada. Só depois que o servidor diz quais eu já tinha. */
  private pinMissing(): void {
    if (!this.pinsConfirmed || !this.ownKeyConfirmed) return;
    for (const id of Object.keys(this.connections())) {
      const other = this.otherOf(id);
      const key = this.contacts.toPin(other);
      if (key) void this.savePin(other, { key }).catch((e) => console.warn('[cifra] guardar chave', e));
    }
  }

  /** O último nome que abriu fica junto da chave: se a chave mudar, o aviso ainda diz de quem é. */
  private async keepContactNames(): Promise<void> {
    for (const p of this.people()) {
      const pinned = this.contacts.pins()?.[p.id];
      const sealed = this.nameDocs()[p.id];
      if (!pinned || !sealed || this.contacts.trust(p.id) !== 'ok') continue;
      const name = this.contacts.open<string>(this.contacts.pair(p.id), 'name', { path: `connections/${pairId(this.uid, p.id)}/names/${p.id}`, author: p.id }, sealed);
      if (name && name !== pinned.name && this.once(`contato/${p.id}/${name}`)) await this.savePin(p.id, { ...pinned, name });
    }
  }

  /**
   * Só grava se a minha chave pública ainda existe no banco, na mesma transação. A conta é a mesma do Moodômetro:
   * se ela foi excluída lá (ou os dados do Círculo apagados em outro aparelho), esta aba ainda aberta veria as chaves
   * sumirem e gravaria de novo, deixando dado de quem já saiu. Sem rede, a transação não roda: grava como antes.
   */
  private async savePin(other: string, contact: Contact): Promise<void> {
    const { doc, setDoc, runTransaction, serverTimestamp } = this.sdk;
    this.contacts.pin(other, contact);
    const path = `users/${this.uid}/keys/${other}`;
    const data = () => ({ sealed: this.sealMine('contact', path, contact), updatedAt: serverTimestamp() });
    const mine = doc(this.db, 'publicKeys', this.uid);
    try {
      await this.track(runTransaction(this.db, async (tx) => {
        if ((await tx.get(mine)).exists()) tx.set(doc(this.db, path), data());
      }));
    } catch (e) {
      if ((e as { code?: string }).code !== 'unavailable') throw e;
      await this.track(setDoc(doc(this.db, path), data()));
    }
  }

  private async dropPin(other: string): Promise<void> {
    const { doc, deleteDoc } = this.sdk;
    this.contacts.unpin(other);
    await this.track(deleteDoc(doc(this.db, 'users', this.uid, 'keys', other))).catch((e) => console.warn('[cifra] esquecer chave', e));
  }

  /**
   * Passa a confiar em `key`, a chave que a pessoa conferiu na tela, e cifra de novo, pra ela, o que eu já tinha mandado.
   * A anterior fica guardada até isso terminar: se a internet cair no meio, continua depois (`maintain`).
   */
  async trustNewKey(personId: string, key: string): Promise<void> {
    if (this.contacts.published()[personId] !== key) throw new UserError('A chave mudou de novo. Confere o número outra vez?');
    if (!this.contacts.pairWith(personId, key)) throw new UserError('Essa chave veio com defeito. Pede pra pessoa abrir o app de novo?');
    const work = this.savePin(personId, this.contacts.withNewKey(personId, key)).then(() => this.reseal(personId));
    work.catch((e) => console.warn('[cifra] cifrar de novo', e));
    await Promise.race([work.catch(() => {}), new Promise((r) => setTimeout(r, navigator.onLine === false ? 0 : SAVE_WAIT_MS))]);
    this.maintainSoon();
  }

  /** Contatos com chave anterior guardada: ainda falta cifrar de novo alguma coisa pra eles. */
  private async resealAll(): Promise<void> {
    for (const id of Object.keys(this.connections())) {
      const other = this.otherOf(id);
      if (this.contacts.pins()?.[other]?.old?.length && this.contacts.writable(other)) await this.reseal(other);
    }
  }

  private async reseal(personId: string): Promise<void> {
    const { doc, collection, query, where, getDocsFromServer, runTransaction, serverTimestamp } = this.sdk;
    const pair = this.contacts.writable(personId);
    const key = this.contacts.key(personId);
    const mark = `recifrar/${personId}/${key}`;
    if (!pair || !this.once(mark)) return;
    const session = this.session;
    // A pessoa pode trocar de chave outra vez no meio disto: aí quem continua é a rodada da chave mais nova.
    const current = () => this.session === session && this.contacts.key(personId) === key;
    const connId = pairId(this.uid, personId);
    const author = this.uid;
    try {
      // Lê e grava na mesma transação: o que eu salvar nesse meio tempo não volta atrás.
      for (const kind of [...PARTS, 'mood'] as const) {
        const path = `connections/${connId}/${kind}/${author}`;
        await this.track(runTransaction(this.db, async (tx) => {
          const s = await tx.get(doc(this.db, path));
          const d = s.data();
          const value = current() && d && isSealed(d['sealed']) ? this.contacts.openOld<unknown>(personId, kind, path, d['sealed'], d['commit']) : undefined;
          if (value === undefined) return;
          // A hora continua a mesma: não é novidade.
          tx.set(s.ref, kind === 'mood'
            ? { ...pair.sealReportable(kind, path, value), sharedAt: d!['sharedAt'] }
            : { sealed: pair.seal(kind, path, value), updatedAt: d!['updatedAt'] });
        }));
      }
      const posts = (await Promise.all([false, true].map((friend) => getDocsFromServer(query(this.muralCol(connId, friend), where('author', '==', author)))))).flatMap((p) => p.docs);
      const openOld = (path: string, d?: MuralDoc) => (d?.sealed ? this.contacts.openOld<MuralValue>(personId, 'mural', path, d.sealed, d.commit) : undefined);
      const old = posts.filter((d) => openOld(rel(d.ref.path), d.data() as MuralDoc)).map((d) => d.ref);
      for (let i = 0; i < old.length; i += POST_BATCH_MAX) {
        await this.track(runTransaction(this.db, async (tx) => {
          const read = await Promise.all(old.slice(i, i + POST_BATCH_MAX).map((ref) => tx.get(ref)));
          if (!current()) return;
          for (const s of read) {
            const value = openOld(rel(s.ref.path), s.data() as MuralDoc | undefined);
            if (value) tx.update(s.ref, { ...pair.sealReportable('mural', rel(s.ref.path), value) });
          }
        }));
      }
      // Só esquece a anterior se a chave guardada ainda é esta, também no banco: outro aparelho meu pode ter aceitado uma mais nova.
      const path = `users/${this.uid}/keys/${personId}`;
      const done = await this.track(runTransaction(this.db, async (tx) => {
        const s = await tx.get(doc(this.db, path));
        const saved = s.exists() ? this.openMine<Contact>('contact', path, s.data()['sealed']) : undefined;
        if (!current() || !saved || saved.key !== key) return null;
        const { old: _, ...contact } = saved;
        tx.set(s.ref, { sealed: this.sealMine('contact', path, contact), updatedAt: serverTimestamp() });
        return contact;
      }));
      if (!current()) return;
      if (done) this.contacts.pin(personId, done);
      // A chave nova ainda está indo pro banco: confere de novo quando chegar.
      else session.tried.delete(mark);
    } catch (e) {
      // Sem internet: tenta de novo quando ela voltar. Se o servidor recusou, só na próxima abertura.
      if ((e as { code?: string }).code === 'unavailable') session.tried.delete(mark);
      throw e;
    }
  }

  // ---------- manutenção: cifrar o que é antigo e limpar o que sobrou ----------
  /** Uma vez por sessão para cada assunto: se o servidor recusar, não fica tentando sem parar. */
  private once(what: string): boolean {
    if (this.session.tried.has(what)) return false;
    this.session.tried.add(what);
    return true;
  }

  /** Anota que algo meu ainda está aberto no banco, e como cifrar. `seal` devolve null quando ainda não dá. */
  private whenPlain(path: string, plain: boolean, seal: () => Promise<unknown> | null): void {
    if (plain) this.plain.set(path, seal);
    else this.plain.delete(path);
  }

  private forgetPlain(match: (path: string) => boolean): void {
    for (const path of this.plain.keys()) if (match(path)) this.plain.delete(path);
  }

  private maintainSoon(): void {
    this.maintainTimer ??= setTimeout(() => {
      this.maintainTimer = undefined;
      void this.maintain();
    }, MAINTAIN_MS);
  }

  private async maintain(): Promise<void> {
    const session = this.session;
    // Só com o servidor na linha: sem saber quais chaves e conexões tenho de verdade, dá pra errar o destinatário.
    if (!this.connectionsConfirmed || !this.pinsConfirmed || !this.ownKeyConfirmed) return;
    if (session.busy) {
      session.again = true;
      return;
    }
    session.busy = true;
    try {
      const jobs: (() => Promise<unknown> | null)[] = [
        () => this.receivePhotos(), () => this.keepProfile(), () => this.keepStatus(), () => this.keepNames(), () => this.keepFaces(), () => this.keepContactNames(), () => this.resealAll(),
        // Confere de novo na hora: se a pessoa salvou por cima nesse meio tempo, o antigo não pode voltar.
        ...[...this.plain].map(([path, seal]) => () => (this.plain.get(path) !== seal || this.session.tried.has(path) ? null : seal()?.finally(() => this.once(path)) ?? null)),
        () => this.clearGoneConnections(), () => this.clearOldInvites(), () => this.sealOldPosts(), () => this.clearOldDrawings(), () => this.clearOldHabitDays(),
        () => this.answerAsks(), () => this.askPhotos(), () => this.clearPassing(), () => this.prunePhotos(),
      ];
      for (const job of jobs) {
        try {
          await job();
        } catch (e) {
          // Uma tarefa que falha não segura as outras.
          console.warn('[cifra] manutenção', e);
        }
        if (this.session !== session) return;
      }
    } finally {
      session.busy = false;
    }
    if (session.again) {
      session.again = false;
      this.maintainSoon();
    }
  }

  /** Sei quem tem chave entre as minhas conexões. Antes disso não dá pra decidir pra quem mandar o humor. */
  private keysKnown(): boolean {
    const published = this.contacts.published();
    return Object.keys(this.connections()).every((id) => published[this.otherOf(id)] !== undefined || this.contacts.key(this.otherOf(id)));
  }

  /** Cria o perfil no primeiro login, ou cifra o antigo. */
  private keepProfile(): Promise<void> | null {
    const p = this.profile();
    if (p === undefined) return null;
    if (p === null) {
      const name = storage.get(pendingNameKey(this.uid), '') || this.user?.name || 'Você';
      return this.once('perfil/novo') ? this.writeProfile({ name: name.slice(0, 60), labels: {} }) : null;
    }
    return p.plain && this.once('perfil/cifrar') ? this.writeProfile(p) : null;
  }

  private async writeProfile(p: Profile): Promise<void> {
    const { doc, setDoc, serverTimestamp } = this.sdk;
    const path = `users/${this.uid}`;
    await this.track(setDoc(doc(this.db, path), {
      sealed: this.sealMine('profile', path, { name: p.name, labels: p.labels, ...(p.pic ? { pic: p.pic } : {}) }),
      updatedAt: serverTimestamp(),
    }));
    storage.remove(pendingNameKey(this.uid));
  }

  /** Meu nome, cifrado pra cada pessoa. */
  private async keepNames(): Promise<void> {
    const name = this.myName();
    if (!name) return;
    const { doc, getDoc, setDoc, serverTimestamp } = this.sdk;
    const session = this.session;
    for (const id of Object.keys(this.connections())) {
      const other = this.otherOf(id);
      const pair = this.contacts.writable(other);
      const path = `connections/${id}/names/${this.uid}`;
      if (!pair || !this.once(`nome/${other}/${this.contacts.key(other)}/${name}`)) continue;
      try {
        const s = await getDoc(doc(this.db, path));
        if (this.session !== session) return;
        if (!s.exists() || !this.opensAs(pair, path, s.data()['sealed'], name)) await this.track(setDoc(s.ref, { sealed: pair.seal('name', path, name), updatedAt: serverTimestamp() }));
      } catch (e) {
        // Um erro com uma pessoa (ex.: ela desfez a conexão agora) não segura as outras.
        console.warn('[cifra] meu nome', e);
      }
    }
  }

  /** Com a chave atual da pessoa, e só com ela: o que eu abro com a anterior ela já não abre. */
  private opensAs(pair: Pair, path: string, sealed: string, name: string): boolean {
    try {
      return pair.open('name', { path, author: this.uid }, sealed) === name;
    } catch {
      return false;
    }
  }

  /** Cifra o humor antigo, e manda a cópia de quem escolhi e só agora tem chave. A hora continua a mesma. */
  private async keepStatus(): Promise<void> {
    const st = this.myStatus();
    if (!st?.sharedAt || !this.keysKnown()) return;
    const missing = this.connected(st.viewers).filter((id) => !st.sent.includes(id) && this.contacts.writable(id));
    if (!st.plain && !missing.length) return;
    if (!this.once(`humor/${st.sharedAt.toMillis()}/${missing.join()}`)) return;
    const pic = st.plain ? await this.picOf(st.mood) : st.pic;
    await this.writeStatus({ ...st, pic }, missing, st.sharedAt);
  }

  /** A outra pessoa desfez: os meus recados e a minha escolha de mostrar o humor ainda estão no banco. */
  private async clearGoneConnections(): Promise<void> {
    const now = Object.keys(this.connections());
    const before = storage.get<string[]>(connectionsKey(this.uid), []);
    for (const id of before.filter((x) => !now.includes(x))) {
      await this.deleteMyMuralPosts(id);
      await this.deleteAll(await this.passingRefs(id, false));
      await this.dropViewer(this.otherOf(id));
      await this.photos.prune(id, () => new Set());
    }
    storage.set(connectionsKey(this.uid), now);
  }

  /**
   * Dias de hábito da dupla vencidos (`expireAt`). Sem o plano pago o banco não apaga sozinho (TTL): o app de um dos
   * dois apaga, os meus e os do outro, uma vez por dia e no máximo HABIT_SWEEP_MAX por vez. Roda depois de abrir, sem
   * segurar a tela. Se um dia o TTL for ligado, ele apaga antes e aqui só não acha nada.
   */
  private async clearOldHabitDays(): Promise<void> {
    const { collection, query, where, limit, getDocsFromServer, Timestamp } = this.sdk;
    const { session, uid } = this;
    const today = Math.floor(Date.now() / DAY_MS);
    if (storage.get(habitDaysKey(uid), 0) >= today || !this.once('habitos vencidos')) return;
    // Um dia de folga: com o relógio do celular adiantado o servidor recusaria a busca.
    const cutoff = Timestamp.fromMillis(Date.now() - DAY_MS);
    let left = HABIT_SWEEP_MAX;
    for (const connId of Object.keys(this.connections())) {
      if (!left) break;
      const old = await getDocsFromServer(query(collection(this.db, 'connections', connId, 'habitDays'), where('expireAt', '<', cutoff), limit(left)));
      if (this.session !== session) return;
      await this.deleteAll(old.docs.map((d) => d.ref));
      left -= old.size;
    }
    // Bateu no limite: continua na próxima vez que o app abrir.
    if (left) storage.set(habitDaysKey(uid), today);
  }

  /** Convite usado ou vencido não serve pra mais nada. */
  private async clearOldInvites(): Promise<void> {
    if (!this.once('convites')) return;
    const { collection, query, where, getDocs } = this.sdk;
    const all = await getDocs(query(collection(this.db, 'invites'), where('from', '==', this.uid)));
    const old = all.docs.filter((d) => (d.data() as InviteDoc).usedBy || (d.data() as InviteDoc).expiresAt.toMillis() < Date.now());
    await this.deleteAll(old.map((d) => d.ref));
  }

  /** Desenho vence em 30 dias. No plano grátis o banco não apaga sozinho: quem apaga é o app de um dos dois, uma vez por dia. */
  private async clearOldDrawings(): Promise<void> {
    const { session, uid } = this;
    for (const [connId, conn] of Object.entries(this.connections())) {
      const mark = `desenhos/${Math.floor(Date.now() / DAY_MS)}/${connId}`;
      if (!this.contacts.pair(this.otherOf(connId)) || !this.once(mark)) continue;
      try {
        for (const friend of [false, true]) {
          await this.clearDrawingsOf(connId, friend, friend ? bothConfirmed(conn) : connIntimateOpen(conn), () => this.session === session && this.uid === uid);
        }
      } catch (e) {
        // Sem internet: tenta de novo quando ela voltar.
        if ((e as { code?: string }).code === 'unavailable') session.tried.delete(mark);
        console.warn('[cifra] desenhos vencidos', e);
      }
      if (this.session !== session) return;
    }
  }

  /** `friend`: o mural da amizade. `open`: dá pra ler os recados dos dois. */
  private async clearDrawingsOf(connId: string, friend: boolean, open: boolean, current: () => boolean): Promise<void> {
    const { query, where, orderBy, limit, startAfter, getDocsFromServer, Timestamp } = this.sdk;
    const uid = this.uid;
    const other = this.otherOf(connId);
    const mural = this.muralCol(connId, friend);
    const cutoff = Date.now() - DRAWING_LIFE_MS;
    const mark = friend ? `${connId}/amizade` : connId;
    const from = storage.get<Record<string, number>>(drawingsKey(uid), {})[mark] ?? 0;
    const found: { ref: FS.DocumentReference; at: number }[] = [];
    /** Até aqui não ficou nada pra trás. Para no primeiro recado que não abriu, pra olhar de novo outro dia. */
    let checked = from;
    let stuck = false;
    const look = (docs: readonly FS.QueryDocumentSnapshot[]) => {
      for (const d of docs) {
        const data = d.data() as MuralDoc;
        const at = data.createdAt?.toMillis() ?? Infinity;
        if (at >= cutoff) continue;
        const value = data.sealed ? this.contacts.open<MuralValue>(this.contacts.pair(other), 'mural', { path: rel(d.ref.path), author: data.author }, data.sealed, data.commit) : plainPost(data);
        if (value?.drawing) found.push({ ref: d.ref, at });
        if (!value) stuck = true;
        if (!stuck) checked = at;
      }
    };
    if (open) {
      const old = query(mural, where('createdAt', '>=', Timestamp.fromMillis(from)), where('createdAt', '<', Timestamp.fromMillis(cutoff)), orderBy('createdAt'), limit(POST_BATCH_MAX));
      for (let page = await getDocsFromServer(old); page.size && current(); page = await getDocsFromServer(query(old, startAfter(page.docs.at(-1)!)))) look(page.docs);
    } else {
      // Com a parte do casal fechada, só dá pra ler os meus.
      look((await getDocsFromServer(query(mural, where('author', '==', uid)))).docs);
    }
    if (!current()) return;
    if (found.length) {
      // Relógio do celular adiantado não pode apagar desenho antes da hora: quem diz que horas são é o servidor.
      const due = (await this.serverNow()) - DRAWING_LIFE_MS;
      if (!current()) return;
      await this.deleteAll(found.filter((f) => f.at < due).map((f) => f.ref));
      checked = Math.min(checked, ...found.filter((f) => f.at >= due).map((f) => f.at));
    }
    if (open && current()) storage.set(drawingsKey(uid), { ...storage.get<Record<string, number>>(drawingsKey(uid), {}), [mark]: checked });
  }

  /** A hora do servidor, lida do carimbo do meu próprio perfil. */
  private async serverNow(): Promise<number> {
    const { doc, updateDoc, getDocFromServer, serverTimestamp } = this.sdk;
    const ref = doc(this.db, 'users', this.uid);
    await this.track(updateDoc(ref, { updatedAt: serverTimestamp() }));
    return ((await getDocFromServer(ref)).data()?.['updatedAt'] as FS.Timestamp | undefined)?.toMillis() ?? 0;
  }

  /** O que é antigo e não aparece na tela: recados que passam da página ou de conexão desfeita, e a parte do casal que está fechada. */
  private async sealOldPosts(): Promise<void> {
    if (storage.get(convertedKey(this.uid), false) || !this.keysKnown() || !this.once('recados antigos')) return;
    // Sem a busca de recados por autor em todo o banco: no banco do Moodômetro ela pegaria os recados de lá.
    // O Círculo começou do zero dentro de `apps/circulo`, então não há recado antigo em claro pra cifrar.
    const { doc, runTransaction } = this.sdk;
    const conns = this.connections();
    let left = false;
    // Saiu da conta no meio: para aqui, sem montar caminho com outro (ou nenhum) uid.
    const session = this.session;
    for (const id of Object.keys(conns)) {
      if (this.session !== session) return;
      const pair = this.contacts.writable(this.otherOf(id));
      for (const part of ['intimate', 'facts'] as const) {
        const path = `connections/${id}/${part}/${this.uid}`;
        await this.track(runTransaction(this.db, async (tx) => {
          const s = await tx.get(doc(this.db, path));
          const d = s.data() as PartDoc | undefined;
          if (!d || d.sealed) return;
          if (pair) tx.set(s.ref, { sealed: pair.seal(part, path, { values: d.values ?? {}, changed: d.changed ?? [] }), updatedAt: d.updatedAt });
          else left = true;
        }));
      }
    }
    if (!left) storage.set(convertedKey(this.uid), true);
  }

  private async sealRequestName(id: string, data: RequestDoc): Promise<void> {
    const { doc, updateDoc } = this.sdk;
    await this.track(updateDoc(doc(this.db, 'requests', id), { fromName: `@${data.fromUsername}`, ...(await this.nameForRequest(id, data.to)) }));
  }

  /** Recomeço do zero: apaga o que a chave antiga trancou. Os bloqueios ficam, mesmo sem o nome. */
  private async clearOldKey(): Promise<void> {
    const { doc, collection, query, where, getDoc, getDocFromServer, getDocsFromServer } = this.sdk;
    const db = this.db;
    const uid = this.uid;
    const all = (...path: [string, ...string[]]) => getDocsFromServer(collection(db, ...path));
    const gone: FS.DocumentReference[] = [];
    const check = (s: FS.DocumentSnapshot, opens: (d: FS.DocumentData) => unknown) => {
      const d = s.data();
      if (d && isSealed(d['sealed'] ?? d['mine']) && opens(d) === undefined) gone.push(s.ref);
    };
    const own = (kind: VaultKind) => (s: FS.DocumentSnapshot) => check(s, (d) => this.openMine(kind, rel(s.ref.path), d['mine'] ?? d['sealed']));
    const [profile, status, photos, keys, invites, conns] = await Promise.all([
      getDocFromServer(doc(db, 'users', uid)), getDocFromServer(doc(db, 'statuses', uid)), all('users', uid, 'moodPhotos'), all('users', uid, 'keys'),
      getDocsFromServer(query(collection(db, 'invites'), where('from', '==', uid))),
      getDocsFromServer(query(collection(db, 'connections'), where('members', 'array-contains', uid))),
    ]);
    own('profile')(profile);
    own('status')(status);
    photos.docs.forEach(own('moodPhoto'));
    keys.docs.forEach(own('contact'));
    invites.docs.forEach(own('invite'));
    for (const c of conns.docs) {
      const conn = c.data() as ConnDoc;
      const other = conn.members.find((m) => m !== uid)!;
      const key = (await getDoc(doc(db, 'publicKeys', other))).data()?.['key'] as string | undefined;
      const pair = key ? this.contacts.pairWith(other, key) : null;
      const opens = (kind: PairKind) => (s: FS.DocumentSnapshot) =>
        check(s, (d) => this.contacts.open(pair, kind, { path: rel(s.ref.path), author: uid }, d['sealed'], d['commit']));
      for (const kind of ['names', 'faces', 'mood', 'wants', 'intimate', 'facts'] as const) {
        const ref = doc(db, 'connections', c.id, kind, uid);
        opens(kind === 'names' ? 'name' : kind === 'faces' ? 'face' : kind)(await getDocFromServer(ref));
      }
      for (const friend of [false, true]) {
        (await getDocsFromServer(query(this.muralCol(c.id, friend), where('author', '==', uid)))).docs.forEach(opens('mural'));
      }
      gone.push(...(await this.passingRefs(c.id, false)));
    }
    await this.deleteAll(gone);
    // Estavam trancadas com a chave antiga. As do mural a outra pessoa manda de novo.
    await Photos.wipe(this.shelf, uid).catch((e) => console.warn('[fotos] limpar', e));
    storage.remove(restartKey(uid));
  }

  private async deleteAll(refs: readonly FS.DocumentReference[]): Promise<void> {
    for (let i = 0; i < refs.length; i += BATCH_MAX) {
      const batch = this.sdk.writeBatch(this.db);
      refs.slice(i, i + BATCH_MAX).forEach((ref) => batch.delete(ref));
      await this.track(batch.commit());
    }
  }

  // ---------- escrita ----------
  private setDraft(d: MyDay): void {
    this.draft.set(d);
    if (this.uid) storage.set(draftKey(this.uid), d);
  }

  updateDraft(patch: Partial<Omit<MyDay, 'sharedAt'>>): void {
    this.setDraft({ ...this.draft(), ...patch });
  }

  /** Só quem ainda é conexão minha. */
  private connected(ids: readonly string[]): string[] {
    const now = new Set(Object.keys(this.connections()).map((id) => this.otherOf(id)));
    return ids.filter((id) => now.has(id));
  }

  /** Cada pessoa escolhida recebe a sua cópia. Quem não foi escolhida não recebe nada, nem fica sabendo. */
  async shareMood(): Promise<string[]> {
    const d = this.draft();
    if (!d.mood) return [];
    const viewers = this.connected(d.viewers).slice(0, 50);
    const pic = await this.picOf(d.mood);
    const { doc, deleteDoc } = this.sdk;
    const others = this.connected(Object.keys(this.connections()).map((id) => this.otherOf(id))).filter((id) => !viewers.includes(id));
    const hide = others.map((id) => this.track(deleteDoc(doc(this.db, 'connections', pairId(this.uid, id), 'mood', this.uid))));
    const ready = viewers.filter((id) => this.contacts.writable(id));
    const value = { mood: d.mood, note: d.note.slice(0, 280), topics: d.topics.slice(0, 10).map((t) => t.slice(0, 60)), viewers, sent: [], pic };
    const sent = this.writeStatus(value, ready, null);
    // Só pra quem recebeu: tocar pros outros contaria que existe um humor escondido.
    for (const p of this.people()) if (!p.pending && intimateOpen(p) && ready.includes(p.id)) void this.ring(p.id);
    await Promise.all([...hide, sent]);
    return this.people().filter((p) => viewers.includes(p.id) && !ready.includes(p.id)).map((p) => p.name);
  }

  /** Grava as cópias de `to` e o meu registro. `at` null: é um humor novo, com a hora de agora. */
  private async writeStatus(st: Omit<MyStatus, 'sharedAt'>, to: readonly string[], at: FS.Timestamp | null): Promise<void> {
    const { doc, writeBatch, serverTimestamp } = this.sdk;
    const { mood, note, topics, viewers, pic } = st;
    const sharedAt = at ?? serverTimestamp();
    const value: SharedMood = { mood, note, topics, ...(pic ? { pic } : {}) };
    const path = `statuses/${this.uid}`;
    const sent = [...new Set([...st.sent, ...to])];
    const photo = pic ? await this.photos.look(MINE, pic) : null;
    // Quem já recebeu esta mesma foto não precisa dela de novo.
    const before = this.myStatus();
    const has = (id: string) => before?.pic === pic && !!before?.sent.includes(id);
    const writes: ((batch: FS.WriteBatch) => void)[] = [
      (batch) => batch.set(doc(this.db, path), { sealed: this.sealMine('status', path, { ...value, viewers, sent }), sharedAt }),
      ...to.map((id) => {
        const connId = pairId(this.uid, id);
        const copy = `connections/${connId}/mood/${this.uid}`;
        const pair = this.writable(id);
        const sealed = pair.sealReportable('mood', copy, value);
        return (batch: FS.WriteBatch) => {
          batch.set(doc(this.db, copy), { ...sealed, sharedAt });
          if (pic && photo && !has(id)) this.passOn(batch, connId, pair, pic, photo);
        };
      }),
    ];
    // Juntos: ou vai tudo, ou nada, e com a mesma hora.
    const max = photo ? MOOD_BATCH_MAX / 2 : MOOD_BATCH_MAX;
    const batches: Promise<void>[] = [];
    for (let i = 0; i < writes.length; i += max) {
      const batch = writeBatch(this.db);
      writes.slice(i, i + max).forEach((write) => write(batch));
      batches.push(this.track(batch.commit()));
    }
    await Promise.all(batches);
  }

  /** O hash da minha foto desse humor. Se as fotos ainda não chegaram, busca: senão o humor iria sem ela. */
  private async picOf(mood: Mood): Promise<string | undefined> {
    const known = this.moodPics();
    if (known) {
      const { pic, open } = known[mood] ?? {};
      return pic ?? (open && (await this.photos.keep(MINE, open)).hash);
    }
    const read = async (id: string) => {
      const s = await this.sdk.getDoc(this.moodPhotoRef(id)).catch(() => null);
      return { path: rel(s?.ref.path ?? ''), data: s?.data() };
    };
    const [now, old] = await Promise.all([read(this.moodPhotoId(mood)), read(mood)]);
    const open = old.data?.['photo'] as string | undefined;
    return this.openMine<MoodPhoto>('moodPhoto', now.path, now.data?.['sealed'])?.pic ?? (open && (await this.photos.keep(MINE, open)).hash);
  }

  private moodPhotoId = (mood: Mood) => this.e2e.hiddenId(this.identity, 'moodPhoto', mood);
  private moodPhotoRef = (id: string) => this.sdk.doc(this.db, 'users', this.uid, 'moodPhotos', id);

  /** No banco fica só o hash. `old`: o documento do formato antigo, que sai junto. */
  private async writeMoodPhoto(mood: Mood, pic: string | null, old = this.moodPhotoRef(mood)): Promise<void> {
    const batch = this.sdk.writeBatch(this.db);
    const ref = this.moodPhotoRef(this.moodPhotoId(mood));
    if (pic) batch.set(ref, { sealed: this.sealMine('moodPhoto', rel(ref.path), { mood, pic } satisfies MoodPhoto), updatedAt: this.sdk.serverTimestamp() });
    else batch.delete(ref);
    batch.delete(old);
    await this.track(batch.commit());
  }

  /** Foto de humor do formato antigo: só sai do banco depois de guardada aqui. */
  private async sealMoodPhoto(mood: Mood, photo: string, old: FS.DocumentReference): Promise<void> {
    const { hash, safe } = await this.photos.keep(MINE, photo);
    if (safe) await this.writeMoodPhoto(mood, hash, old);
  }

  // ---------- fotos de passagem ----------
  // A foto não mora no banco. Vai cifrada, o aparelho da outra pessoa guarda e apaga de lá. O hash dela está no recado
  // ou no humor, cifrado: é o que diz se a foto que chegou é a certa. Faltou num aparelho, ele pede, e quem tem manda de novo.

  /** As fotos que aparecem nesta conexão, e de quando são. */
  private photoRefs(connId: string): Map<string, number> {
    const other = this.otherOf(connId);
    const refs = new Map<string, number>();
    for (const note of this.notes(other)) {
      const pic = this.openPost(other, note)?.pic;
      if (pic) refs.set(pic, note.data.createdAt?.toMillis() ?? Date.now());
    }
    const mood = this.openMood(other)?.pic;
    if (mood && !refs.has(mood)) refs.set(mood, NO_DATE);
    return refs;
  }

  /** A minha foto de humor que esta pessoa vê. */
  private myPicFor(connId: string): string | undefined {
    const st = this.myStatus();
    return st?.sent.includes(this.otherOf(connId)) ? st.pic : undefined;
  }

  /** Procura no aparelho as fotos que a tela vai mostrar. */
  private findPhotos(): void {
    const find = (scope: string, pic: string | undefined) => {
      if (pic && this.photos.get(scope, pic) === undefined) void this.photos.look(scope, pic).then(() => this.maintainSoon());
    };
    for (const connId of Object.keys(this.connections())) for (const pic of this.photoRefs(connId).keys()) find(connId, pic);
    for (const { pic } of Object.values<MoodPic>(this.moodPics() ?? {})) find(MINE, pic);
    find(MINE, this.myStatus()?.pic);
    find(MINE, this.profile()?.pic);
  }

  /** Nome fixo por foto e conexão: mandar de novo cobre a anterior, não acumula. */
  private passingRef = (connId: string, pic: string) =>
    this.sdk.doc(this.db, 'connections', connId, 'passing', this.e2e.hiddenId(this.identity, 'keptPhoto', `passa/${connId}/${pic}`));

  private expireAt = (lifeMs: number) => this.sdk.Timestamp.fromMillis(expireAtMs(lifeMs));

  private passOn(batch: FS.WriteBatch, connId: string, pair: Pair, pic: string, photo: string): void {
    const ref = this.passingRef(connId, pic);
    batch.set(ref, { author: this.uid, sealed: pair.seal('photo', rel(ref.path), { photo }), createdAt: this.sdk.serverTimestamp(), expireAt: this.expireAt(PASSING_MS) });
  }

  /** Só com a chave atual. undefined: não abre, ou não é uma foto. */
  private openPassing(connId: string, { id, data }: Listed<PassingDoc>): { photo: string; pic: string } | undefined {
    const path = `connections/${connId}/passing/${id}`;
    const pair = this.contacts.pair(this.otherOf(connId));
    const seen = this.passed.get(path);
    if (seen && seen.sealed === data.sealed && seen.pair === pair) return seen;
    const photo = this.contacts.openOnce<{ photo: string }>(pair, 'photo', { path, author: data.author }, data.sealed)?.photo;
    if (!photo) return undefined;
    const opened = { sealed: data.sealed, pair: pair!, photo, pic: this.e2e.photoHash(photo) };
    this.passed.set(path, opened);
    return opened;
  }

  private openAsk(connId: string, { id, data }: Listed<AskDoc>): string[] {
    const place = { path: `connections/${connId}/asks/${id}`, author: data.author };
    return this.contacts.openOnce<string[]>(this.contacts.pair(this.otherOf(connId)), 'asks', place, data.sealed) ?? [];
  }

  private get deviceId(): string {
    let id = storage.get<string>(deviceKey(this.uid), '');
    if (!id) storage.set(deviceKey(this.uid), (id = this.e2e.newLinkSecret().slice(0, 22)));
    return id;
  }

  /** Guarda o que chegou, e só então tira do banco. Se outro aparelho meu ainda espera a foto, quem tira é ele. */
  private async receivePhotos(): Promise<void> {
    const { doc, deleteDoc } = this.sdk;
    const session = this.session;
    for (const [connId, list] of Object.entries(this.passing())) {
      const alive = new Set(list.map((p) => `connections/${connId}/passing/${p.id}`));
      for (const path of this.passed.keys()) if (path.startsWith(`connections/${connId}/`) && !alive.has(path)) this.passed.delete(path);
      for (const item of list) {
        const at = this.photoRefs(connId);
        const opened = this.openPassing(connId, item);
        if (!opened || !at.has(opened.pic)) continue;
        const { safe } = await this.photos.keep(connId, opened.photo, at.get(opened.pic));
        if (this.session !== session) return;
        const waiting = (this.asks()[connId] ?? []).some((a) => a.data.author === this.uid && a.id !== this.deviceId && this.openAsk(connId, a).includes(opened.pic));
        const known = this.confirmed.has(`${connId}/asks`);
        if (item.data.author === this.uid || !safe || !known || waiting) continue;
        const path = `connections/${connId}/passing/${item.id}`;
        if (this.once(`recebida/${path}/${item.data.sealed}`)) await this.track(deleteDoc(doc(this.db, path)));
      }
    }
  }

  /** Manda de novo o que falta num aparelho da outra pessoa, ou em outro meu. Só foto que já aparece entre nós dois. */
  private async answerAsks(): Promise<void> {
    const session = this.session;
    for (const [connId, list] of Object.entries(this.asks())) {
      const pair = this.contacts.writable(this.otherOf(connId));
      if (!pair || !this.confirmed.has(`${connId}/passing`)) continue;
      for (const ask of list) {
        const when = ask.data.updatedAt?.toMillis();
        if (ask.id === this.deviceId || ask.pending || !when || when < Date.now() - PASSING_MS) continue;
        for (const pic of this.openAsk(connId, ask)) {
          const mine = this.myPicFor(connId) === pic;
          if (!mine && !this.photoRefs(connId).has(pic)) continue;
          if ((this.passing()[connId] ?? []).some((p) => this.openPassing(connId, p)?.pic === pic)) continue;
          const photo = (await this.photos.look(connId, pic)) ?? (mine ? await this.photos.look(MINE, pic) : null);
          if (this.session !== session) return;
          if (!photo || !this.once(`reenvio/${connId}/${ask.id}/${when}/${pic}`)) continue;
          const batch = this.sdk.writeBatch(this.db);
          this.passOn(batch, connId, pair, pic, photo);
          await this.track(batch.commit());
        }
      }
    }
  }

  /** Pede as fotos que aparecem aqui e não estão nem neste aparelho nem a caminho. Quando não falta mais nada, retira o pedido. */
  private async askPhotos(): Promise<void> {
    const { doc, setDoc, deleteDoc, serverTimestamp } = this.sdk;
    const { session, deviceId } = this;
    for (const [connId, conn] of Object.entries(this.connections())) {
      const pair = this.contacts.writable(this.otherOf(connId));
      const known = ['mood', 'passing', 'asks', ...(connIntimateOpen(conn) ? ['mural'] : []), ...(bothConfirmed(conn) ? ['friendMural'] : [])].every((k) => this.confirmed.has(`${connId}/${k}`));
      if (!pair || !known) continue;
      const coming = new Set((this.passing()[connId] ?? []).map((p) => this.openPassing(connId, p)?.pic));
      const missing = [...this.photoRefs(connId).keys()].filter((pic) => this.photos.get(connId, pic) === null && !coming.has(pic));
      const id = (pic: string) => `${connId}/${pic}`;
      const now = Date.now();
      for (const key of session.missing.keys()) if (key.startsWith(`${connId}/`) && !missing.some((pic) => id(pic) === key)) session.missing.delete(key);
      const recent = missing.filter((pic) => !session.missing.has(id(pic)));
      recent.forEach((pic) => session.missing.set(id(pic), now));
      const wanted = missing.filter((pic) => now - session.missing.get(id(pic))! >= ASK_AFTER_MS).slice(0, ASK_MAX).sort();
      if (wanted.length < Math.min(missing.length, ASK_MAX)) this.retryTimers.push(setTimeout(() => this.maintainSoon(), ASK_AFTER_MS));
      const mine = (this.asks()[connId] ?? []).find((a) => a.id === deviceId);
      const ref = doc(this.db, 'connections', connId, 'asks', deviceId);
      if (!wanted.length) {
        if (mine && !missing.length) await this.track(deleteDoc(ref));
        continue;
      }
      const asked = mine ? this.openAsk(connId, mine) : [];
      const old = !!mine?.data.updatedAt && mine.data.updatedAt.toMillis() < now - ASK_RENEW_MS;
      if (!old && asked.length === wanted.length && asked.every((pic, i) => pic === wanted[i])) continue;
      if (!this.once(`pedido/${connId}/${now - (now % ASK_RENEW_MS)}/${wanted.join()}`)) continue;
      await this.track(setDoc(ref, { author: this.uid, sealed: pair.seal('asks', rel(ref.path), wanted), updatedAt: serverTimestamp() } satisfies Record<keyof AskDoc, unknown>));
    }
  }

  /** O que não serve mais: foto minha de recado apagado ou com a chave antiga, e o que venceu, de qualquer um dos dois. */
  private async clearPassing(): Promise<void> {
    const { doc } = this.sdk;
    const session = this.session;
    const due: { path: string; at: number; life: number }[] = [];
    for (const [connId, conn] of Object.entries(this.connections())) {
      const pair = this.contacts.writable(this.otherOf(connId));
      const refs = this.photoRefs(connId);
      // Do mural da amizade preciso conhecer todos os recados, não só os da semana.
      const friendKnown = !bothConfirmed(conn) || (this.confirmed.has(`${connId}/friendMural`) && this.openedMurals.has(this.otherOf(connId)));
      const known = this.confirmed.has(`${connId}/mood`) && this.myStatus() !== undefined && (conn.relation !== 'namoro' || this.confirmed.has(`${connId}/mural`)) && friendKnown;
      const gone: FS.DocumentReference[] = [];
      const old = (name: string, { id, data }: { id: string; data: { createdAt?: FS.Timestamp | null; updatedAt?: FS.Timestamp | null } }, life: number) => {
        const at = (data.createdAt ?? data.updatedAt)?.toMillis() ?? Infinity;
        const path = `connections/${connId}/${name}/${id}`;
        if (at < Date.now() - life && this.once(`vencida/${path}/${at}`)) due.push({ path, at, life });
      };
      for (const item of this.passing()[connId] ?? []) {
        if (item.pending) continue;
        const pic = this.openPassing(connId, item)?.pic;
        const used = pic && (refs.has(pic) || this.myPicFor(connId) === pic);
        const path = `connections/${connId}/passing/${item.id}`;
        if (item.data.author === this.uid && pair && known && !used) {
          if (this.once(`sobra/${path}/${item.data.sealed}`)) gone.push(doc(this.db, path));
        } else old('passing', item, PASSING_MS);
      }
      (this.asks()[connId] ?? []).forEach((ask) => ask.pending || old('asks', ask, ASK_LIFE_MS));
      await this.deleteAll(gone);
      if (this.session !== session) return;
    }
    if (!due.length) return;
    // Relógio adiantado não pode tirar a foto antes da hora.
    const now = await this.serverNow();
    if (this.session === session) await this.deleteAll(due.filter((d) => d.at < now - d.life).map((d) => doc(this.db, d.path)));
  }

  /** Tira do aparelho a foto que não é mais de nenhum recado nem humor. */
  private async prunePhotos(): Promise<void> {
    const { session } = this;
    const run = async (scope: string, used: () => Iterable<string>, since?: number) => {
      const live = () => new Set([...used(), ...[...session.fresh].flatMap((id) => (id.startsWith(`${scope}/`) ? [id.slice(scope.length + 1)] : []))]);
      const mark = `arrumar/${scope}/${since}/${[...live()].sort().join()}`;
      if (this.session !== session || !this.once(mark)) return;
      // Só a última arrumação conta: se a lista voltar a ser a de antes, arruma de novo.
      for (const t of session.tried) if (t !== mark && t.startsWith(`arrumar/${scope}/`)) session.tried.delete(t);
      await this.photos.prune(scope, live, since);
    };
    if (this.confirmed.has('photos') && this.myStatus() !== undefined && this.profile() !== undefined && ![...this.plain.keys()].some((p) => p.includes('/moodPhotos/'))) {
      await run(MINE, () => [...Object.values<MoodPic>(this.moodPics() ?? {}).flatMap(({ pic }) => pic ?? []), ...[this.myStatus()?.pic, this.profile()?.pic].flatMap((p) => p ?? [])]);
    }
    for (const [connId, conn] of Object.entries(this.connections())) {
      const other = this.otherOf(connId);
      const couple = conn.relation === 'namoro';
      // Relação ainda sem a confirmação dos dois: o mural da amizade está fechado, e as fotos dele ficam.
      if (!bothConfirmed(conn)) continue;
      if (!this.confirmed.has(`${connId}/mood`) || !this.confirmed.has(`${connId}/friendMural`) || (couple && !this.confirmed.has(`${connId}/mural`))) continue;
      // Um recado que não abre pode ter foto: sem saber qual é, não apaga nada. O aberto vai virar hash.
      if (this.notes(other).some((n) => !this.openPost(other, n)) || (this.moodDocs()[other] && !this.openMood(other))) continue;
      // Com a página cheia há recados mais antigos que não li: as fotos deles ficam. Do mural da amizade, sem a tela
      // da pessoa aberta, só conheço a última semana.
      const oldest = (notes: Note[] = []) => (notes.length >= MURAL_PAGE ? notes.at(-1)!.data.createdAt?.toMillis() ?? Date.now() : 0);
      const window = this.openedMurals.has(other) ? 0 : Date.now() - FEED_MAX_AGE_MS;
      const since = Math.max(couple ? oldest(this.coupleNotes()[other]) : 0, oldest(this.friendNotes()[other]), window) || undefined;
      await run(connId, () => this.photoRefs(connId).keys(), since);
    }
  }

  private async passingRefs(connId: string, everyone: boolean): Promise<FS.DocumentReference[]> {
    const { collection, query, where, getDocs } = this.sdk;
    const all = await Promise.all(['passing', 'asks'].map((name) => {
      const list = collection(this.db, 'connections', connId, name);
      return getDocs(everyone ? list : query(list, where('author', '==', this.uid)));
    }));
    return all.flatMap((s) => s.docs.map((d) => d.ref));
  }

  /** O que já salvei nessa parte. Cifrado, o servidor não junta o novo com o antigo: quem junta é o aparelho. */
  private async mySaved(connId: string, part: Part): Promise<PartValue | undefined> {
    const key = `${connId}/${this.uid}/${part}`;
    if (this.partDocs()[key] === undefined) {
      const { doc, getDoc } = this.sdk;
      const late = new Promise<null>((r) => setTimeout(() => r(null), navigator.onLine === false ? 0 : SAVE_WAIT_MS));
      const s = await Promise.race([getDoc(doc(this.db, 'connections', connId, part, this.uid)).catch(() => null), late]);
      // Salvar sem saber o que havia apagaria o resto.
      if (!s || !isAnswer(s)) throw new UserError('Ainda não carregou o que você já tinha salvo. Vê a internet e tenta de novo?');
      this.partDocs.update((w) => ({ ...w, [key]: (s.data() as PartDoc | undefined) ?? null }));
    }
    return this.openPart(connId, this.uid, part);
  }

  async saveChanges(personId: string, changes: PersonChanges): Promise<'saved' | 'queued'> {
    const p = this.people().find((x) => x.id === personId);
    if (!p || p.pending) throw new Error('Vocês ainda não estão conectados.');
    const pair = this.writable(personId);
    const connId = pairId(this.uid, personId);
    const { doc, writeBatch, serverTimestamp } = this.sdk;
    const batch = writeBatch(this.db);
    let dirty = false;
    // As chaves que só valem em outra relação saem.
    const write = async (part: Part, allowed: string[], next: Record<string, number | string>) => {
      const changed = allowed.filter((k) => k in next);
      if (!changed.length) return;
      const saved = await this.mySaved(connId, part);
      if (!saved && changed.every((k) => next[k] === '')) return;
      const values = Object.fromEntries(Object.entries({ ...saved?.values, ...next }).filter(([k, v]) => allowed.includes(k) && v !== ''));
      const path = `connections/${connId}/${part}/${this.uid}`;
      batch.set(doc(this.db, path), {
        // Coisinha apagada não é novidade.
        sealed: pair.seal(part, path, { values, changed: changed.filter((k) => next[k] !== '') }),
        updatedAt: serverTimestamp(),
      });
      dirty = true;
    };

    const wants = Object.fromEntries(Object.entries(changes.wants).map(([k, v]) => [k, Math.round(v)]));
    const ids = (intimate: boolean) => WANTS[p.relation].filter((w) => !!w.intimate === intimate).map((w) => w.id);
    await write('wants', ids(false), wants);
    if (intimateOpen(p)) {
      await write('intimate', ids(true), wants);
      await write('facts', FACTS.map((f) => f.id), Object.fromEntries(Object.entries(changes.facts).map(([k, v]) => [k, v.trim().slice(0, FACT_MAX)])));
    }
    if (!dirty) return 'saved';

    const done = this.track(batch.commit());
    // Sem internet o Firestore guarda e envia depois, mas a promessa só resolve lá: não dá pra esperar.
    // Wi-Fi ligado sem internet não aparece em onLine, por isso o limite de tempo.
    const wait = navigator.onLine === false ? 0 : SAVE_WAIT_MS;
    const late = new Promise<'queued'>((r) => setTimeout(() => r('queued'), wait));
    const result = await Promise.race([done.then(() => 'saved' as const), late]);
    if (result === 'queued') done.catch((e) => this.fail('Não deu pra salvar', e));
    return result;
  }

  async renameMood(id: Mood, label: string): Promise<void> {
    const p = this.profile();
    if (!p) throw new UserError('Seu perfil ainda não carregou. Vê a internet e tenta de novo?');
    await this.writeProfile({ ...p, labels: { ...p.labels, [id]: label.trim().slice(0, 30) } });
  }

  async setMoodPhoto(id: Mood, photo: string | null): Promise<void> {
    if (photo !== null && !isMoodPhoto(photo)) throw new Error('Não deu pra usar essa foto. Tenta outra?');
    const { doc, getDoc } = this.sdk;
    // Sem saber o que eu compartilhei, tirar a foto daqui poderia deixar a cópia à vista dos outros.
    let shared = this.myStatus();
    if (shared === undefined) {
      const s = await getDoc(doc(this.db, 'statuses', this.uid));
      shared = s.exists() ? this.toMyStatus(s.data()) : null;
    }
    const before = this.moodPics()?.[id]?.pic;
    const kept = photo ? await this.photos.keep(MINE, photo) : null;
    // Esta é a única cópia: se não ficou guardada, ela sumiria ao fechar o app.
    if (kept && !kept.safe) throw new UserError('Não deu pra guardar a foto neste aparelho. Vê se tem espaço livre, ou tenta fora da janela anônima?');
    if (before) this.session.fresh.delete(`${MINE}/${before}`);
    if (kept) this.session.fresh.add(`${MINE}/${kept.hash}`);
    const work = [this.writeMoodPhoto(id, kept?.hash ?? null)];
    if (shared?.mood === id) {
      const to = this.connected(shared.sent).filter((x) => this.contacts.writable(x));
      work.push(this.writeStatus({ ...shared, pic: kept?.hash }, to, shared.sharedAt));
    }
    await Promise.all(work);
  }

  // ---------- foto de perfil ----------
  // Vai inteira, cifrada pra cada conexão (`connections/{id}/faces/{uid}`), com compromisso pra poder ser denunciada.
  // O hash fica no meu perfil cifrado e a foto, neste aparelho. Num aparelho novo, volta da cópia que mandei pra alguém.

  /** A foto de perfil de quem escreveu nesta conexão. undefined: não tem, ou não abre. */
  private faceOf(connId: string, who: string): string | undefined {
    const path = `connections/${connId}/faces/${who}`;
    const d = this.faceDocs()[path];
    const other = who === this.uid ? this.otherOf(connId) : who;
    return d ? this.contacts.open<{ photo: string }>(this.contacts.pair(other), 'face', { path, author: who }, d.sealed, d.commit)?.photo : undefined;
  }

  readonly myPhoto = computed<string | null>(() => {
    const pic = this.profile()?.pic;
    if (!pic) return this.oldFace();
    const here = this.photos.get(MINE, pic);
    if (here) return here;
    // Aparelho novo: a cópia que mandei pra alguém.
    for (const id of Object.keys(this.connections())) {
      const photo = this.faceOf(id, this.uid);
      if (photo && this.e2e.photoHash(photo) === pic) return photo;
    }
    return null;
  });

  async setMyPhoto(photo: string | null): Promise<void> {
    if (photo !== null && !isProfilePhoto(photo)) throw new UserError('Não deu pra usar essa foto. Tenta outra?');
    const profile = this.profile();
    if (!profile) throw new UserError('Seu perfil ainda está carregando. Tenta de novo em instantes?');
    const kept = photo ? await this.photos.keep(MINE, photo) : null;
    // Esta é a única cópia: se não ficou guardada, ela sumiria ao fechar o app.
    if (kept && !kept.safe) throw new UserError('Não deu pra guardar a foto neste aparelho. Vê se tem espaço livre, ou tenta fora da janela anônima?');
    if (profile.pic) this.session.fresh.delete(`${MINE}/${profile.pic}`);
    if (kept) this.session.fresh.add(`${MINE}/${kept.hash}`);
    await this.writeProfile({ ...profile, pic: kept?.hash });
    this.oldFace.set(null);
    this.maintainSoon();
  }

  /** Minha foto de perfil, cifrada pra cada pessoa. Sem foto, tira as cópias. */
  private async keepFaces(): Promise<void> {
    const profile = this.profile();
    if (!profile || profile.plain) return;
    const { pic } = profile;
    const { doc, setDoc, deleteDoc, serverTimestamp } = this.sdk;
    let photo = pic ? await this.photos.look(MINE, pic) : null;
    if (pic && !photo) {
      // Aparelho novo: guarda a cópia que mandei pra alguém. Sem ela aqui, não mexe nas cópias.
      photo = this.myPhoto();
      if (!photo || this.e2e.photoHash(photo) !== pic) return;
      await this.photos.keep(MINE, photo);
    }
    for (const id of Object.keys(this.connections())) {
      const other = this.otherOf(id);
      const pair = this.contacts.writable(other);
      const path = `connections/${id}/faces/${this.uid}`;
      const d = this.faceDocs()[path];
      if (!pair || !this.confirmed.has(`${id}/faces`)) continue;
      try {
        if (!pic || !photo) {
          if (d && this.once(`foto-perfil/fora/${path}/${d.commit}`)) await this.track(deleteDoc(doc(this.db, path)));
        } else if (!(d && this.faceOpensAs(pair, path, d, pic)) && this.once(`foto-perfil/${path}/${this.contacts.key(other)}/${pic}`)) {
          await this.track(setDoc(doc(this.db, path), { ...pair.sealReportable('face', path, { photo }), updatedAt: serverTimestamp() }));
        }
      } catch (e) {
        // Um erro com uma pessoa (ex.: ela desfez a conexão agora) não segura as outras.
        console.warn('[cifra] foto de perfil', e);
      }
    }
  }

  /** Com a chave atual da pessoa, e só com ela: o que eu abro com a anterior ela já não abre. */
  private faceOpensAs(pair: Pair, path: string, d: Reportable, pic: string): boolean {
    try {
      return this.e2e.photoHash(pair.openReportable<{ photo: string }>('face', { path, author: this.uid }, d).value.photo) === pic;
    } catch {
      return false;
    }
  }

  /** Foto de perfil do formato antigo: vai pro aparelho e pro perfil cifrado, e só então sai do banco. */
  private sealOldFace(photo: unknown, ref: FS.DocumentReference): Promise<void> | null {
    const profile = this.profile();
    if (!profile || profile.plain) return null;
    return (async () => {
      if (isProfilePhoto(photo) && !profile.pic) {
        const kept = await this.photos.keep(MINE, photo);
        if (!kept.safe) return;
        await this.writeProfile({ ...profile, pic: kept.hash });
      }
      await this.track(this.sdk.deleteDoc(ref));
    })();
  }

  // Humores novos ainda não existem no Firestore (regras só aceitam os 6 padrão).
  async addMood(): Promise<Mood> {
    throw new Error('Humores novos ainda não funcionam com o Firebase.');
  }

  async removeMood(): Promise<void> {
    throw new Error('Humores novos ainda não funcionam com o Firebase.');
  }

  // ---------- mural ----------
  async postToMural(personId: string, text: string, photo?: string | null, emoji?: string | null, drawing?: string | null): Promise<void> {
    const clean = text.trim().slice(0, MURAL_MAX_TEXT);
    const pic = isMuralPhoto(photo) ? photo : undefined;
    const emo = isMuralEmoji(emoji) ? emoji : undefined;
    const art = isDrawing(drawing) ? drawing : undefined;
    if (!clean && !pic && !emo && !art) return;
    if (art && (clean || pic || emo)) throw new UserError('O desenho vai sozinho, sem texto, foto nem emoji.');
    const { doc, writeBatch, serverTimestamp } = this.sdk;
    const connId = pairId(this.uid, personId);
    const friend = this.connections()[connId]?.relation === 'amizade';
    this.writable(personId);
    const session = this.session;
    const kept = pic ? await this.photos.keep(connId, pic, Date.now()) : undefined;
    if (this.session !== session) return;
    if (kept) session.fresh.add(`${connId}/${kept.hash}`);
    // Confere de novo: a chave dela pode ter mudado enquanto a foto era guardada.
    const pair = this.writable(personId);
    // O id sai antes de gravar: ele vai amarrado à cifra.
    const ref = doc(this.muralCol(connId, friend));
    const value: MuralValue = { text: clean, ...(kept ? { pic: kept.hash } : {}), ...(emo ? { emoji: emo } : {}), ...(art ? { drawing: art } : {}) };
    const batch = writeBatch(this.db);
    // Só o desenho vence: texto e foto ficam até alguém apagar.
    batch.set(ref, { author: this.uid, ...pair.sealReportable('mural', rel(ref.path), value), createdAt: serverTimestamp(), ...(art ? { expireAt: this.expireAt(DRAWING_LIFE_MS) } : {}) });
    // Juntos: o recado nunca chega sem a foto dele ter saído daqui.
    if (kept) this.passOn(batch, connId, pair, kept.hash, pic!);
    const sent = this.track(batch.commit());
    // O sininho avisa o widget, que é só do casal.
    if (!friend) void this.ring(personId);
    await sent;
  }

  /** No namoro o mural pode ter também recados de quando era amizade. */
  private noteRef(personId: string, postId: string): FS.DocumentReference {
    const connId = pairId(this.uid, personId);
    const known = this.notes(personId).find((n) => n.id === postId);
    return this.sdk.doc(this.muralCol(connId, known ? known.friend : this.connections()[connId]?.relation === 'amizade'), postId);
  }

  /** As regras só deixam mexer no campo reaction, e só no recado da outra pessoa. */
  async reactToMuralPost(personId: string, postId: string, emoji: string | null): Promise<void> {
    const { updateDoc, deleteField } = this.sdk;
    const ref = this.noteRef(personId, postId);
    const commit = this.notes(personId).find((n) => n.path === rel(ref.path))?.data.commit;
    await this.track(updateDoc(ref, {
      reaction: isMuralEmoji(emoji) ? this.writable(personId).seal('reaction', reactionPath(rel(ref.path), commit), emoji) : deleteField(),
    }));
  }

  async deleteMuralPost(personId: string, postId: string): Promise<void> {
    const { writeBatch } = this.sdk;
    const connId = pairId(this.uid, personId);
    const notes = this.notes(personId);
    const picOf = (n: Note) => this.openPost(personId, n)?.pic;
    const ref = this.noteRef(personId, postId);
    const post = notes.find((n) => n.path === rel(ref.path));
    const pic = post && picOf(post);
    const batch = writeBatch(this.db);
    batch.delete(ref);
    // A foto que ainda estava a caminho vai junto, se nada mais usa ela.
    if (pic) this.session.fresh.delete(`${connId}/${pic}`);
    if (pic && this.myPicFor(connId) !== pic && !notes.some((n) => n !== post && picOf(n) === pic)) batch.delete(this.passingRef(connId, pic));
    await this.track(batch.commit());
  }

  /** Foguinho: só a data e o autor de cada recado; o conteúdo cifrado nem é aberto. */
  async muralDates(personId: string): Promise<{ mine: number[]; theirs: number[] }> {
    const { query, where, orderBy, limit, getDocs, Timestamp } = this.sdk;
    const connId = pairId(this.uid, personId);
    const conn = this.connections()[connId];
    const out = { mine: [] as number[], theirs: [] as number[] };
    if (!conn || !bothConfirmed(conn)) return out;
    const since = Timestamp.fromMillis(Date.now() - STREAK_LOOKBACK_DAYS * DAY_MS);
    const walls = [this.muralCol(connId, true), ...(connIntimateOpen(conn) ? [this.muralCol(connId, false)] : [])];
    for (const wall of walls) {
      try {
        const snap = await getDocs(query(wall, where('createdAt', '>=', since), orderBy('createdAt', 'desc'), limit(STREAK_READ_MAX)));
        snap.forEach((d) => {
          const data = d.data() as Pick<MuralDoc, 'author' | 'createdAt'>;
          const at = data.createdAt?.toMillis();
          if (at) (data.author === this.uid ? out.mine : out.theirs).push(at);
        });
      } catch {
        // Sem a leitura, o foguinho conta com os recados que já estão na tela.
      }
    }
    return out;
  }

  /** Pausar: começa agora e vai até `days` dias pelo relógio do aparelho (as regras conferem o teto, com 1 h de folga). Retomar (0): fecha a pausa agora, sem mexer no início. */
  async pauseStreak(personId: string, days: number): Promise<void> {
    const { doc, updateDoc, serverTimestamp, Timestamp } = this.sdk;
    const ref = doc(this.db, 'connections', pairId(this.uid, personId));
    const d = Math.max(0, Math.min(STREAK_PAUSE_MAX_DAYS, Math.round(days)));
    const cur = this.connections()[ref.id]?.streakPause;
    const streakPause = d
      ? { from: serverTimestamp(), until: Timestamp.fromMillis(Date.now() + d * DAY_MS) }
      : { from: cur?.from ?? serverTimestamp(), until: serverTimestamp() };
    await this.track(updateDoc(ref, { streakPause, updatedAt: serverTimestamp() }));
  }

  /** Apaga os meus recados dessa conexão, os do namoro e os da amizade (as regras sempre deixam o autor ler e apagar os seus). */
  private async deleteMyMuralPosts(connId: string): Promise<void> {
    await this.deleteAll(await this.muralRefs(connId, { couple: false, friend: false }));
  }

  /** Os recados dos dois murais. Em cada um, `true`: também os da outra pessoa (só quando as regras deixam ler todos). */
  private async muralRefs(connId: string, everyone: { couple: boolean; friend: boolean }, walls: readonly boolean[] = [false, true]): Promise<FS.DocumentReference[]> {
    const { query, where, getDocs } = this.sdk;
    const found = await Promise.all(walls.map((friend) => {
      const col = this.muralCol(connId, friend);
      return getDocs(everyone[friend ? 'friend' : 'couple'] ? col : query(col, where('author', '==', this.uid)));
    }));
    return found.flatMap((s) => s.docs.map((d) => d.ref));
  }

  // ---------- convites ----------
  /** `código.segredo`. O banco só conhece o código: nome e chave só abrem com o link inteiro. */
  createInvite(label: string, relation: Relation): { code: string; saved: Promise<void> } {
    const code = newInviteCode();
    const path = `invites/${code}`;
    const secret = this.e2e.newLinkSecret();
    const { doc, setDoc, serverTimestamp, Timestamp } = this.sdk;
    const name = (this.myName() ?? this.user?.name ?? 'Alguém').slice(0, 60);
    const saved = this.track(setDoc(doc(this.db, path), {
      from: this.uid,
      sealed: this.e2e.sealLink(secret, { path, author: this.uid }, { name, key: this.e2e.exportPublicKey(this.identity) } satisfies Contact),
      mine: this.sealMine('invite', path, { label: label.slice(0, 60), secret }),
      relation,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + INVITE_TTL_MS),
      usedBy: null,
    }));
    return { code: `${code}.${secret}`, saved };
  }

  /** undefined: o link veio cortado ou não é deste convite. */
  private openInvite(code: string, secret: string | undefined, inv: InviteDoc): Partial<Contact> | undefined {
    if (!inv.sealed) return { name: inv.fromName };
    try {
      const from = this.e2e.openLink<unknown>(secret ?? '', { path: `invites/${code}`, author: inv.from }, inv.sealed);
      return isInviteContact(from) ? from : undefined;
    } catch {
      return undefined;
    }
  }

  async readInvite(link: string): Promise<InvitePreview | null> {
    const [code, secret] = link.split('.');
    const { doc, getDoc } = this.sdk;
    const s = await getDoc(doc(this.db, 'invites', code));
    if (!s.exists()) return null;
    const d = s.data() as InviteDoc;
    const from = this.openInvite(code, secret, d);
    if (!from) return null;
    const mine = d.from === this.uid;
    return {
      code: link,
      fromName: from.name || 'Alguém',
      relation: d.relation,
      expired: d.expiresAt.toMillis() < Date.now(),
      used: d.usedBy !== null,
      mine,
      from: d.from,
      // Conexão que não existe também é recusada pelas regras: vale como "não".
      connected: !mine && await getDoc(doc(this.db, 'connections', pairId(this.uid, d.from))).then((c) => c.exists(), () => false),
    };
  }

  async acceptInvite(link: string): Promise<string> {
    const [code, secret] = link.split('.');
    const { doc, getDoc, writeBatch, serverTimestamp } = this.sdk;
    const inviteRef = doc(this.db, 'invites', code);
    const s = await getDoc(inviteRef);
    if (!s.exists()) throw new Error('Convite não encontrado');
    const inv = s.data() as InviteDoc;
    const from = this.openInvite(code, secret, inv);
    if (!from) throw new UserError('Esse link veio incompleto. Pede pra mandar de novo?');
    if (inv.from === this.uid) throw new Error('Esse convite é seu');
    if (inv.usedBy) throw new Error('Esse convite já foi usado');
    if (inv.expiresAt.toMillis() < Date.now()) throw new Error('Esse convite expirou');
    if (this.blocked().some((b) => b.id === inv.from)) throw new Error('Você bloqueou essa pessoa. Pra aceitar, desbloqueie em Perfil.');

    // Os dois writes vão juntos: as regras checam um contra o outro (getAfter / existsAfter).
    const batch = writeBatch(this.db);
    batch.set(doc(this.db, 'connections', pairId(this.uid, inv.from)), {
      members: [this.uid, inv.from],
      relation: inv.relation,
      confirmedBy: { [this.uid]: true, [inv.from]: true },
      inviteCode: code,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(inviteRef, { usedBy: this.uid });
    try {
      await this.track(batch.commit());
    } catch {
      // Pode ser bloqueio do outro lado: a mensagem não conta isso.
      throw new Error('Não deu pra aceitar esse convite. Pede um link novo?');
    }
    // A chave que veio no link foi a própria pessoa que mandou: vale mais que a publicada no banco.
    if (from.key) await this.savePin(inv.from, { key: from.key, name: from.name });
    return inv.from;
  }

  async cancelInvite(code: string): Promise<void> {
    const { doc, deleteDoc } = this.sdk;
    await this.track(deleteDoc(doc(this.db, 'invites', code.split('.')[0])));
  }

  // ---------- pedidos de conexão pelo @ ----------
  async sendConnectionRequest(rawUsername: string, relation: Relation): Promise<void> {
    const username = normalizeUsername(rawUsername);
    const me = this.user;
    if (!me || !this.uid) throw new Error('Entre na sua conta pra enviar um pedido.');
    if (username === normalizeUsername(me.username)) throw new Error('Você não pode adicionar você mesmo.');
    const { doc, getDoc, setDoc, serverTimestamp } = this.sdk;
    const uname = await getDoc(doc(this.db, 'usernames', username));
    const target = uname.exists() ? (uname.data()['uid'] as string | undefined) : undefined;
    if (!target) throw new Error(`Não achei ninguém com @${username}. Confere o @?`);
    if (target === this.uid) throw new Error('Você não pode adicionar você mesmo.');
    if (this.blocked().some((b) => b.id === target)) throw new Error(`Você bloqueou @${username}. Pra adicionar, desbloqueie no Perfil.`);
    const id = pairId(this.uid, target);
    if (this.connections()[id]) throw new Error(`Você e @${username} já estão conectados.`);
    if (this.incomingRequests().some((r) => r.fromUid === target) || this.outgoingRequests().some((r) => r.toUid === target)) {
      throw new Error(`Já existe um pedido entre vocês. Confere em Pessoas.`);
    }
    try {
      // Sem ler o pedido antes: as regras negam a leitura de um pedido que ainda não existe.
      // Se ele já existir, este set vira update e as regras recusam.
      await this.track(setDoc(doc(this.db, 'requests', id), {
        from: this.uid,
        to: target,
        fromName: `@${me.username}`,
        ...(await this.nameForRequest(id, target)),
        fromUsername: me.username,
        toUsername: username,
        relation,
        createdAt: serverTimestamp(),
      }));
    } catch (e) {
      if ((e as { code?: string }).code === 'permission-denied') {
        throw new Error('Não deu pra enviar. Talvez já exista um pedido ou uma conexão entre vocês.');
      }
      throw new Error('Não deu pra enviar o pedido agora. Tenta de novo?');
    }
  }

  /** Meu nome cifrado pra quem recebe o pedido. Se a pessoa ainda não tem chave, vai só o @. */
  private async nameForRequest(id: string, to: string): Promise<{ sealed?: string }> {
    const { doc, getDoc } = this.sdk;
    const key = this.contacts.key(to) ?? ((await getDoc(doc(this.db, 'publicKeys', to))).data()?.['key'] as string | undefined);
    const pair = key ? this.contacts.pairWith(to, key) : null;
    const name = this.myName();
    return pair && name ? { sealed: pair.seal('name', `requests/${id}`, name) } : {};
  }

  async acceptConnectionRequest(requestId: string): Promise<void> {
    const req = this.incomingRequests().find((r) => r.id === requestId);
    if (!req) throw new Error('Esse pedido não existe mais.');
    const { doc, writeBatch, serverTimestamp } = this.sdk;
    const batch = writeBatch(this.db);
    batch.set(doc(this.db, 'connections', requestId), {
      members: [req.fromUid, req.toUid],
      relation: req.relation,
      confirmedBy: { [req.fromUid]: true, [req.toUid]: true },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(this.db, 'requests', requestId));
    try {
      await this.track(batch.commit());
    } catch {
      throw new Error('Não deu pra aceitar. Talvez a conexão já exista.');
    }
  }

  async declineConnectionRequest(requestId: string): Promise<void> {
    const { doc, deleteDoc } = this.sdk;
    await this.track(deleteDoc(doc(this.db, 'requests', requestId)));
  }

  cancelConnectionRequest(requestId: string): Promise<void> {
    return this.declineConnectionRequest(requestId);
  }

  // ---------- relação ----------
  /** Deixar de ser namoro apaga o que era do casal: coisinhas, parte íntima e mural dos dois. */
  async proposeRelation(personId: string, relation: Relation): Promise<void> {
    const { doc, updateDoc } = this.sdk;
    const connId = pairId(this.uid, personId);
    if (this.connections()[connId]?.relation === 'namoro' && relation !== 'namoro') return this.leave(connId, relation);
    await this.track(updateDoc(doc(this.db, 'connections', connId), this.proposal(relation)));
  }

  private proposal = (relation: Relation) => ({ relation, confirmedBy: { [this.uid]: true }, updatedAt: this.sdk.serverTimestamp() });

  async setMyConfirmation(personId: string, confirmed: boolean): Promise<void> {
    const { doc, updateDoc, serverTimestamp, deleteField } = this.sdk;
    await this.track(updateDoc(doc(this.db, 'connections', pairId(this.uid, personId)), {
      [`confirmedBy.${this.uid}`]: confirmed ? true : deleteField(),
      updatedAt: serverTimestamp(),
    }));
  }

  async disconnect(personId: string): Promise<void> {
    await this.leave(pairId(this.uid, personId), null);
    await this.forgetPerson(personId);
  }

  /**
   * Limpa o que é dos dois e desfaz a conexão (`next` null) ou muda a relação. As regras só deixam apagar o que
   * é da outra pessoa junto com a mudança, por isso vai tudo no mesmo batch. `more` entra no mesmo batch.
   */
  private async leave(connId: string, next: Relation | null, more: (batch: FS.WriteBatch) => void = () => {}, conn = this.connections()[connId]): Promise<void> {
    const { doc, writeBatch } = this.sdk;
    if (!next) await this.clearBells(connId, conn.members.find((m) => m !== this.uid)!);
    const ref = doc(this.db, 'connections', connId);
    const parts = next ? (['intimate', 'facts'] as const) : (['names', 'faces', 'mood', ...PARTS, 'bell'] as const);
    const refs = parts.flatMap((part) => conn.members.map((uid) => doc(this.db, 'connections', connId, part, uid)));
    // Desfazendo: sai também a dupla de hábitos dos dois (pedido, bits e pontos das semanas que ainda existem).
    if (!next) refs.push(...conn.members.flatMap((uid) => myDuoPaths(connId, uid, habitDay(Date.now())).map((p) => doc(this.db, p))));
    // Se a leitura falhar, não impede de desfazer a conexão (ou bloquear).
    const failed = (e: unknown) => {
      console.warn('[firestore] limpar mural', e);
      return [];
    };
    // Mudando de relação, sai só o mural do namoro: o da amizade continua. No da amizade, cada um apaga só os seus (como no alpha5).
    const everyone = { couple: connIntimateOpen(conn), friend: false };
    const walls = next ? [false] : [false, true];
    const posts = (await Promise.all([this.muralRefs(connId, everyone, walls).catch(failed), this.passingRefs(connId, true).catch(failed)])).flat();
    let changed = false;
    while (posts.length > BATCH_MAX) {
      const batch = writeBatch(this.db);
      // Mural grande não cabe num batch: primeiro deixa de ser namoro, e aí dá pra apagar o resto aos poucos.
      if (!changed && conn.relation === 'namoro') batch.update(ref, this.proposal(next ?? 'amizade'));
      changed = true;
      posts.splice(0, BATCH_MAX).forEach((p) => batch.delete(p));
      await this.track(batch.commit());
    }
    const batch = writeBatch(this.db);
    [...posts, ...refs].forEach((r) => batch.delete(r));
    if (!next) batch.delete(ref);
    else if (!changed) batch.update(ref, this.proposal(next));
    more(batch);
    await this.track(batch.commit());
  }

  private async forgetPerson(personId: string): Promise<void> {
    await this.dropPin(personId);
    await this.dropViewer(personId);
  }

  /** Tira a pessoa da minha lista de quem vê o humor: se a gente se conectar de novo, ela não recebe o de antes. */
  private async dropViewer(personId: string): Promise<void> {
    const st = this.myStatus();
    const keep = (ids: string[]) => ids.filter((v) => v !== personId);
    if (st?.sharedAt && st.viewers.includes(personId)) {
      await this.writeStatus({ ...st, viewers: keep(st.viewers), sent: keep(st.sent) }, [], st.sharedAt).catch((e) => console.warn('[firestore] quem vê', e));
    }
    this.updateDraft({ viewers: keep(this.draft().viewers) });
  }

  // ---------- bloquear e denunciar ----------
  async blockPerson(personId: string, name: string): Promise<void> {
    const { doc, writeBatch, serverTimestamp } = this.sdk;
    const id = pairId(this.uid, personId);
    const connected = !!this.connections()[id];
    const requested = [...this.incomingRequestDocs(), ...this.outgoingRequestDocs()].some((r) => r.id === id);
    const path = `users/${this.uid}/blocks/${personId}`;
    const block = (batch: FS.WriteBatch) => {
      batch.set(doc(this.db, path), { sealed: this.sealMine('blockName', path, name.slice(0, 90)), createdAt: serverTimestamp() });
      if (requested) batch.delete(doc(this.db, 'requests', id));
    };
    if (connected) {
      await this.leave(id, null, block);
      await this.forgetPerson(personId);
      return;
    }
    const batch = writeBatch(this.db);
    block(batch);
    await this.track(batch.commit());
  }

  async unblockPerson(personId: string): Promise<void> {
    const { doc, deleteDoc } = this.sdk;
    await this.track(deleteDoc(doc(this.db, 'users', this.uid, 'blocks', personId)));
  }

  /** Só a moderação abre. O compromisso (`commit`) prova que o recado é mesmo aquele, sem o banco saber o que diz. */
  async report(r: ReportInput): Promise<void> {
    if (!APP_CONFIG.moderationKey) throw new UserError('Ainda não dá pra denunciar por esta versão do app.');
    const { doc, collection, addDoc, getDoc, serverTimestamp } = this.sdk;
    const connId = pairId(this.uid, r.personId);
    const conn = `connections/${connId}`;
    const path = r.postId ? rel(this.noteRef(r.personId, r.postId).path) : `${conn}/mood/${r.personId}`;
    const s = await getDoc(doc(this.db, path)).catch(() => null);
    const d = s?.data();
    if (r.postId && !d) throw new UserError('Esse recado já foi apagado. Dá pra denunciar a pessoa.');

    const content: ReportContent = {
      value: null, opening: '', place: { path: '', author: r.personId },
      againstName: r.personName.slice(0, 90), reason: r.reason, details: r.details.trim().slice(0, REPORT_MAX_DETAILS),
    };
    let commit: string | undefined;
    const pair = this.contacts.pair(r.personId);
    if (d && isSealed(d['sealed'])) {
      const kind = r.postId ? 'mural' : 'mood';
      const place = { path, author: r.personId };
      try {
        const opened = pair!.openReportable<SharedMood | MuralValue>(kind, place, { sealed: d['sealed'], commit: d['commit'] });
        // Denúncia da pessoa só leva o humor quando há foto nele. Ela pode trocar a foto depois.
        const pic = opened.value.pic;
        // A foto não está no banco: vai a que este aparelho guardou.
        const photo = pic && ((await this.photos.look(connId, pic)) ?? (this.passing()[connId] ?? []).map((p) => this.openPassing(connId, p)).find((p) => p?.pic === pic)?.photo);
        if (r.postId || photo) {
          Object.assign(content, opened, { place }, photo ? { photo } : {});
          commit = d['commit'];
        }
      } catch {
        if (r.postId) throw new UserError('Esse recado não abre mais neste aparelho. Dá pra denunciar a pessoa.');
      }
    } else if (d && r.postId) {
      // Recado do formato antigo: vai a cópia, e a moderação vê que não dá pra conferir.
      Object.assign(content, { value: d, place: { path, author: r.personId } });
    }
    // Denúncia da pessoa: a foto de perfil que eu vejo vai junto. As regras copiam o compromisso dela, e a moderação confere.
    let faceCommit: string | undefined;
    const facePlace = { path: `${conn}/faces/${r.personId}`, author: r.personId };
    const face = r.postId ? undefined : this.faceDocs()[facePlace.path];
    if (face && pair) {
      try {
        content.face = { ...pair.openReportable<{ photo: string }>('face', facePlace, face), place: facePlace };
        faceCommit = face.commit;
      } catch {
        // Não abre: vai sem a foto.
      }
    }
    await this.track(addDoc(collection(this.db, 'reports'), {
      from: this.uid,
      against: r.personId,
      sealed: this.e2e.sealReport(this.e2e.importPublicKey(APP_CONFIG.moderationKey), content),
      ...(r.postId ? { postId: r.postId } : {}),
      ...(commit ? { commit } : {}),
      ...(faceCommit ? { faceCommit } : {}),
      createdAt: serverTimestamp(),
    }));
  }

  // ---------- excluir conta ----------
  /** Não precisa da chave: quem perdeu o código também pode excluir a conta. */
  async deleteMyData({ uid, username }: AuthUser): Promise<void> {
    // Para de escutar antes, pra tela não reagir a cada pedaço que some. O uid volta só pra usar os helpers.
    this.stop();
    [this.sdk, this.db] = await Promise.all([import('../fs'), firestore()]);
    this.uid = uid;
    const { doc, collection, query, where, getDocFromServer, getDocsFromServer } = this.sdk;
    const db = this.db;
    const mine = (name: string, field: string) => getDocsFromServer(query(collection(db, name), where(field, '==', uid)));
    const inside = (name: string) => getDocsFromServer(collection(db, 'users', uid, name));
    try {
      // Sem busca por autor em todo o banco (pegaria os do Moodômetro): os recados, fotos e pedidos de cada conexão saem no leave().
      const found = await Promise.all([
        mine('requests', 'from'), mine('requests', 'to'), mine('invites', 'from'), inside('blocks'), inside('moodPhotos'), inside('keys'), inside('habits'), inside('habitWeeks'),
      ]);
      await this.deleteAll(found.flatMap((s) => s.docs.map((d) => d.ref)));
      const conns = await getDocsFromServer(query(collection(db, 'connections'), where('members', 'array-contains', uid)));
      for (const c of conns.docs) await this.leave(c.id, null, undefined, c.data() as ConnDoc);
      const uname = await getDocFromServer(doc(db, 'usernames', username));
      await this.deleteAll([
        doc(db, 'statuses', uid), doc(db, 'lockedKeys', uid), doc(db, 'publicKeys', uid),
        ...(uname.exists() && uname.data()['uid'] === uid ? [uname.ref] : []), doc(db, 'users', uid),
      ]);
      // Outro aparelho aberto pode ter regravado uma chave guardada antes de a chave pública sumir; depois dela, o
      // savePin não grava mais. Uma passada final fecha a conta.
      await this.deleteAll((await inside('keys')).docs.map((d) => d.ref));
      await Photos.wipe(this.shelf, uid).catch((e) => console.warn('[fotos] limpar', e));
      this.forgetAccount(uid);
    } finally {
      this.uid = '';
    }
  }

  /**
   * O que este aparelho guarda da conta, fora a cópia do banco. As fotos ficam: estão cifradas, a chave sai daqui, e entrar
   * de novo com o código traz de volta. São a única cópia, então apagar ao sair seria perder. Excluir a conta apaga.
   */
  forgetAccount(uid: string): void {
    [draftKey, pendingNameKey, restartKey, connectionsKey, convertedKey, drawingsKey, deviceKey, oldFacesKey].forEach((key) => storage.remove(key(uid)));
    Contacts.forget(uid);
  }

  async forgetDevice(): Promise<void> {
    this.stop();
    await eraseLocalFirestore();
  }

  /** Erro também é resposta (`key`): a tela segue em vez de ficar no esqueleto. */
  private fail(what: string, e: unknown, key?: string): void {
    if (key) this.answer(key);
    console.warn(`[firestore] ${what}`, e);
    this.error.set(what);
  }
}
