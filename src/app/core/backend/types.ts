import { Signal } from '@angular/core';
import { CoupleFact, Mood, Relation } from '../../../lib/ui';
import { AuthUser } from '../auth/auth.types';
import type { Identity } from '../e2e/e2e';

/** Erro com um texto feito pra pessoa ler: a tela mostra como está. */
export class UserError extends Error {}

/** O texto do erro, se ele foi feito pra pessoa; senão, o da tela. */
export const errorText = (e: unknown, fallback: string) => (e instanceof UserError ? e.message : fallback);

export interface WantDef {
  id: string;
  label: string;
  low: string;
  high: string;
  intimate?: boolean;
}

export const WANTS: Record<Relation, WantDef[]> = {
  namoro: [
    { id: 'carinho', label: 'Carinho', low: 'Menos', high: 'Mais' },
    { id: 'atencao', label: 'Atenção / conversa', low: 'Quero espaço', high: 'Quero grude' },
    { id: 'comida', label: 'Comida', low: 'Menos', high: 'Mais' },
    { id: 'sexo', label: 'Sexo', low: 'Menos', high: 'Mais', intimate: true },
    { id: 'intensidade', label: 'Intensidade', low: 'Mais suave', high: 'Mais intenso', intimate: true },
  ],
  amizade: [
    { id: 'carinho', label: 'Carinho / apoio', low: 'Menos', high: 'Mais' },
    { id: 'conversa', label: 'Conversa', low: 'Quero espaço', high: 'Bora conversar' },
    { id: 'presente', label: 'Presente / mimo', low: 'Nada', high: 'Me mima' },
    { id: 'role', label: 'Rolê / comida', low: 'Ficar em casa', high: 'Bora sair' },
  ],
};

export const isIntimateWant = (id: string) => id === 'sexo' || id === 'intensidade';

/** Coisinhas do casal: cada um conta as suas, o outro vê. Só namoro confirmado pelos dois. */
export const FACTS: readonly CoupleFact[] = [
  { id: 'cor', label: 'Cor favorita', emoji: '🎨', example: 'Verde-água' },
  { id: 'serie', label: 'Série', emoji: '📺', example: 'A que eu sempre revejo' },
  { id: 'filme', label: 'Filme', emoji: '🎬', example: 'O que eu sei de cor' },
  { id: 'musica', label: 'Música', emoji: '🎵', example: 'Nome ou link do Spotify', spotify: true },
  { id: 'comida', label: 'Comida', emoji: '🍝', example: 'Lasanha da minha vó' },
  { id: 'doce', label: 'Doce', emoji: '🍫', example: 'Brigadeiro de colher' },
  { id: 'tamanho', label: 'Roupa e calçado', emoji: '👟', example: 'Camiseta M, tênis 38' },
  { id: 'presente', label: 'Um presente que eu ia amar', emoji: '🎁', example: 'Pode jogar a dica' },
];
export const FACT_MAX = 80;

/**
 * O que a pessoa mudou no último "Salvar", um por tipo. É isso que vira aviso pros outros.
 * `intimo` nunca diz o que mudou: o aviso aparece fora da parte íntima.
 */
export interface SavedChange {
  kind: 'quero' | 'intimo' | 'coisinhas';
  at: string | null;
  /** ids do que mudou (de WANTS ou FACTS). Vazio em `intimo`. */
  changed: string[];
}

/** O que eu mudei na página de alguém. Só entra o que mudou; coisinha vazia é apagada. */
export interface PersonChanges {
  wants: Record<string, number>;
  facts: Record<string, string>;
}

/**
 * O que já chegou de cada pessoa. `false`: ainda não sei, a tela mostra o esqueleto. `true`: já
 * respondeu, com dado, vazio ou erro. Sem acesso ao humor também é `true`, igual a quem não marcou:
 * a tela não pode mostrar a diferença.
 */
export interface PersonReady {
  name: boolean;
  status: boolean;
  /** As minhas barrinhas e as dela, com as íntimas quando o namoro está confirmado. */
  wants: boolean;
  facts: boolean;
  mural: boolean;
  bell: boolean;
}

export const ALL_READY: PersonReady = { name: true, status: true, wants: true, facts: true, mural: true, bell: true };

/**
 * A chave da outra pessoa, que só o aparelho dela tem inteira.
 *   ok        é a que eu já conhecia
 *   waiting   ela ainda não tem (app antigo): não dá pra mandar nada
 *   changed   mudou: pode ser aparelho novo, ou alguém se passando por ela. Só volta a mandar com o meu ok
 */
export interface PersonSecurity {
  state: 'ok' | 'waiting' | 'changed';
  /** Igual nos dois aparelhos. Se for diferente, tem alguém no meio. Com a chave mudada, já é o da nova. */
  safetyNumber?: string;
  /** A chave nova, que ainda espera o meu ok. */
  newKey?: string;
}

export interface Person {
  /** uid da outra pessoa (ou código do convite, se ainda pendente). */
  id: string;
  name: string;
  relation: Relation;
  confirmedByMe: boolean;
  confirmedByThem: boolean;
  /** Convite enviado e ainda não aceito. */
  pending?: boolean;
  inviteCode?: string;
  mood: Mood | null;
  /** Foto que a pessoa usa no lugar do emoji desse humor. Chega junto com ele (`ready.status`). */
  moodPhoto: string | null;
  /** Foto de perfil. null: não tem, ou ainda não chegou (a tela mostra a inicial do nome). */
  photo: string | null;
  topic: string | null;
  when: string | null;
  theirWants: Record<string, number>;
  myWants: Record<string, number>;
  theirFacts: Record<string, string>;
  myFacts: Record<string, string>;
  /** Últimas mudanças que ESSA pessoa salvou. */
  changes: SavedChange[];
  /** O meu sininho com essa pessoa, que só existe no celular. `null`: não tem. */
  bell?: Bell | null;
  ready: PersonReady;
  /** null: ainda não sei, convite pendente ou modo demo (sem cifragem). */
  security: PersonSecurity | null;
  /** Pausa do foguinho combinada na conexão (só datas). null: sem pausa. */
  streakPause?: { from: number; until: number } | null;
}

/**
 * Sininho: um documento com a hora da última novidade que a pessoa me mandou, e nada mais. O widget lê `url`
 * sem login e sem abrir o app; quem sabe o endereço descobre a hora, então ele não sai do aparelho nem vai pra log.
 */
export interface Bell {
  url: string;
  /** Hora que o app já viu. */
  at: string | null;
}

type Confirmations = Pick<Person, 'confirmedByMe' | 'confirmedByThem'>;
export const bothConfirmed = (p: Confirmations) => p.confirmedByMe && p.confirmedByThem;
export const intimateOpen = (p: Confirmations & Pick<Person, 'relation'>) => p.relation === 'namoro' && bothConfirmed(p);

/** Recado no mural de duas pessoas, com a relação confirmada pelas duas. */
export interface MuralPost {
  id: string;
  text: string;
  /** Foto pequena (data URL JPEG), opcional. */
  photo?: string;
  /** Tem foto, mas ela ainda não está neste aparelho. */
  photoAway?: boolean;
  /** Emoji em destaque, opcional: aparece grande no recado. */
  emoji?: string;
  /** Desenho em traços (lib/ui/drawing), opcional. Vem sozinho, sem texto nem foto. */
  drawing?: string;
  /** Reação de quem recebeu o recado (um emoji). Só a outra pessoa põe ou tira. */
  reaction?: string;
  /** Escrito na amizade. Mora em outra coleção e nunca vai pro widget, pra tela de bloqueio nem pro modo janela. */
  friend?: true;
  /** Fui eu que escrevi. */
  mine: boolean;
  /** ISO; null enquanto o servidor ainda não carimbou a hora. */
  createdAt: string | null;
}

export const MURAL_MAX_TEXT = 280;
/** Foto do recado: JPEG quadrado deste lado, com a data URL limitada (fica dentro do documento, sem Storage). */
export const MURAL_PHOTO_SIZE = 360;
export const MURAL_PHOTO_MAX_CHARS = 32_000;
export const isMuralPhoto = (p: unknown): p is string =>
  typeof p === 'string' && p.startsWith('data:image/jpeg;base64,') && p.length <= MURAL_PHOTO_MAX_CHARS;
/** Foto de humor: o mesmo formato e o mesmo limite da foto do recado, só que menor. */
export const MOOD_PHOTO_SIZE = 240;
export const MOOD_PHOTO_MAX_CHARS = MURAL_PHOTO_MAX_CHARS;
export const isMoodPhoto = isMuralPhoto;
/** Foto de perfil: aparece pequena, então é a menor de todas. */
export const PROFILE_PHOTO_SIZE = 192;
export const PROFILE_PHOTO_MAX_CHARS = MURAL_PHOTO_MAX_CHARS;
/** Emoji em destaque e reação: um emoji só. O limite é em caracteres porque um emoji composto ocupa vários. */
export const MURAL_EMOJI_MAX = 16;
export const isMuralEmoji = (e: unknown): e is string => typeof e === 'string' && e.length > 0 && e.length <= MURAL_EMOJI_MAX;
/** Novidade mais velha que isso sai da faixa. */
export const FEED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** O desenho some depois disto, dos dois lados. O mesmo prazo está nas regras do Firestore. */
export const DRAWING_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
export const drawingExpired = (createdAt: string | null, now = Date.now()) => !!createdAt && Date.parse(createdAt) < now - DRAWING_LIFE_MS;
const newestFirst = (a: MuralPost, b: MuralPost) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
/** O mural que a tela mostra: os recados do namoro e os da amizade, juntos. */
export const joinMurals = (couple: MuralPost[] = [], friends: MuralPost[] = []) => (couple.length && friends.length ? [...couple, ...friends].sort(newestFirst) : [...couple, ...friends]);

/** Quantos recados o app carrega (os mais novos). Mantém a leitura barata no plano Spark. */
export const MURAL_PAGE = 30;

/** Humor criado pelo usuário. */
export interface CustomMood {
  id: Mood;
  label: string;
  emoji: string;
}

/** Como o usuário personalizou os humores: nomes, fotos e humores novos. */
export interface MoodPrefs {
  labels: Partial<Record<Mood, string>>;
  photos: Partial<Record<Mood, string>>;
  custom: CustomMood[];
}

export const EMPTY_MOOD_PREFS: MoodPrefs = { labels: {}, photos: {}, custom: [] };

/** Rascunho do meu dia. Só vai pros outros quando eu clico em compartilhar. */
export interface MyDay {
  mood: Mood | null;
  note: string;
  topics: string[];
  viewers: string[];
  sharedAt: string | null;
}

export interface InvitePreview {
  code: string;
  fromName: string;
  relation: Relation;
  expired: boolean;
  used: boolean;
  mine: boolean;
  /** Quem convidou. */
  from: string;
  /** Vocês dois já estão conectados. */
  connected: boolean;
}

/** Pedido de conexão feito pelo @ de outra pessoa. */
export interface ConnectionRequest {
  /** Id do pedido (o mesmo par ordenado dos uids). */
  id: string;
  fromUid: string;
  fromName: string;
  fromUsername: string;
  toUid: string;
  toUsername: string;
  relation: Relation;
  createdAt: string | null;
  /** true quando o pedido é para mim; false quando fui eu que enviei. */
  incoming: boolean;
}

/** Pessoa que eu bloqueei. Ela não fica sabendo. */
export interface BlockedPerson {
  id: string;
  name: string;
}

/** Motivos de denúncia (os mesmos ids das regras do Firestore). */
export const REPORT_REASONS = [
  { id: 'assedio', label: 'Assédio ou ameaça' },
  { id: 'conteudo-sexual', label: 'Conteúdo sexual que eu não quero' },
  { id: 'odio-violencia', label: 'Ódio ou violência' },
  { id: 'golpe-falso', label: 'Golpe ou perfil falso' },
  { id: 'menor-de-idade', label: 'Risco pra menor de idade' },
  { id: 'outro', label: 'Outro motivo' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];
export const REPORT_MAX_DETAILS = 500;

export interface ReportInput {
  personId: string;
  personName: string;
  reason: ReportReason;
  details: string;
  /** Recado denunciado, se for o caso: vai uma cópia junto. */
  postId?: string;
}

export interface Backend {
  readonly kind: 'demo' | 'firestore';
  readonly me: Signal<MyDay>;
  readonly people: Signal<Person[]>;
  readonly moodPrefs: Signal<MoodPrefs>;
  /** Pedidos de conexão recebidos (esperando eu aceitar ou recusar). */
  readonly incomingRequests: Signal<ConnectionRequest[]>;
  /** Pedidos de conexão que eu enviei e ainda estão esperando resposta. */
  readonly outgoingRequests: Signal<ConnectionRequest[]>;
  /**
   * Mural por pessoa (id da pessoa → recados, do mais novo pro mais antigo). Só relação confirmada pelos dois.
   * Os recados do namoro só vêm com o namoro confirmado; os da amizade (`friend`), nas duas relações.
   */
  readonly murals: Signal<Record<string, MuralPost[]>>;
  /** Humores novos, criados pela pessoa (por enquanto só no modo demo). */
  readonly canCustomizeMoods: boolean;
  /** true até eu saber quem são as minhas conexões. */
  readonly loading: Signal<boolean>;
  /** O meu humor e as minhas conexões já responderam (com dado, vazio ou erro). */
  readonly meReady: Signal<boolean>;
  /** As MINHAS fotos de humor já responderam (com foto, sem nenhuma ou com erro). */
  readonly moodPhotosReady: Signal<boolean>;
  /** Os pedidos recebidos e os enviados já responderam. */
  readonly requestsReady: Signal<boolean>;
  readonly error: Signal<string | null>;

  /** Meu nome. null enquanto não chegou. */
  readonly myName: Signal<string | null>;
  /** Meu nome já está guardado cifrado: não precisa mais ficar aberto no login. */
  readonly nameSafe: Signal<boolean>;

  /** `identity`: a chave da conta, do KeysService. null só no modo demo. */
  start(user: AuthUser, identity: Identity | null): Promise<void>;
  stop(): void;
  /** Espera o que ainda está indo pro servidor, no máximo `ms`. false: ainda falta. */
  settle(ms: number): Promise<boolean>;
  /** A chave publicada não é mais a deste aparelho. */
  readonly keyReplaced: Signal<boolean>;
  /**
   * Puxar para recarregar: resolve quando o servidor respondeu e rejeita se ele não responder (sem internet).
   * Os dados já chegam sozinhos; isto confere com o servidor e religa as escutas que caíram com erro.
   */
  refresh(): Promise<void>;

  updateDraft(patch: Partial<Omit<MyDay, 'sharedAt'>>): void;
  /** Devolve o nome de quem eu escolhi mas só vai ver depois (sem chave, ou com a chave mudada). */
  shareMood(): Promise<string[]>;
  /** Aceita `key`, a chave nova que eu conferi, e manda de novo, pra ela, o que eu já tinha mandado. */
  trustNewKey(personId: string, key: string): Promise<void>;
  /** Salva de uma vez o que eu mudei pra essa pessoa. `queued`: sem internet, vai quando ela voltar. */
  saveChanges(personId: string, changes: PersonChanges): Promise<'saved' | 'queued'>;
  renameMood(id: Mood, label: string): Promise<void>;
  /** Troca ou tira (null) a foto de um humor meu. Se ele é o que eu compartilhei, quem vê o meu humor já vê a mudança. */
  setMoodPhoto(id: Mood, photo: string | null): Promise<void>;
  /** A minha foto de perfil. Só quem está conectado comigo vê. */
  readonly myPhoto: Signal<string | null>;
  /** Troca ou tira (null) a minha foto de perfil. */
  setMyPhoto(photo: string | null): Promise<void>;
  addMood(label: string, emoji: string): Promise<Mood>;
  removeMood(id: Mood): Promise<void>;

  /** A tela dessa pessoa abriu: traz os recados da amizade por inteiro. Antes disso só vêm os da última semana, pras Novidades. */
  openMural(personId: string): void;
  /** Recado com texto, foto, emoji em destaque, ou qualquer combinação. */
  postToMural(personId: string, text: string, photo?: string | null, emoji?: string | null, drawing?: string | null): Promise<void>;
  /** Reage a um recado da OUTRA pessoa. null tira a reação. */
  reactToMuralPost(personId: string, postId: string, emoji: string | null): Promise<void>;
  deleteMuralPost(personId: string, postId: string): Promise<void>;
  /**
   * Foguinho: quando cada um deixou algo no mural com essa pessoa (ms), nos últimos `STREAK_LOOKBACK_DAYS`.
   * Lê só a data e quem escreveu; o conteúdo nem é aberto.
   */
  muralDates(personId: string): Promise<{ mine: number[]; theirs: number[] }>;
  /** Pausa o foguinho por `days` dias (até 7); 0 retoma. Grava só datas e quem pausou, na conexão. */
  pauseStreak(personId: string, days: number): Promise<void>;

  /** O código sai na hora; `saved` termina quando o banco aceitou. */
  createInvite(label: string, relation: Relation): { code: string; saved: Promise<void> };
  /** null: não existe (link errado ou convite cancelado). Sem conexão, dá erro. */
  readInvite(code: string): Promise<InvitePreview | null>;
  acceptInvite(code: string): Promise<string>;
  cancelInvite(code: string): Promise<void>;

  /** Envia um pedido de conexão para o @ informado. */
  sendConnectionRequest(rawUsername: string, relation: Relation): Promise<void>;
  /** Aceita um pedido recebido, criando a conexão. */
  acceptConnectionRequest(requestId: string): Promise<void>;
  /** Recusa um pedido recebido. */
  declineConnectionRequest(requestId: string): Promise<void>;
  /** Cancela um pedido que eu enviei. */
  cancelConnectionRequest(requestId: string): Promise<void>;

  proposeRelation(personId: string, relation: Relation): Promise<void>;
  setMyConfirmation(personId: string, confirmed: boolean): Promise<void>;
  disconnect(personId: string): Promise<void>;

  /** Quem eu bloqueei. */
  readonly blocked: Signal<BlockedPerson[]>;
  /** Desfaz conexão e pedido, e impede novos pedidos entre os dois. */
  blockPerson(personId: string, name: string): Promise<void>;
  unblockPerson(personId: string): Promise<void>;
  report(input: ReportInput): Promise<void>;

  /** Apaga tudo que é meu. O login em si sai depois, pelo AuthService. */
  deleteMyData(user: AuthUser): Promise<void>;
  /** Esquece rascunho, chaves conhecidas e marcas desta conta neste aparelho. */
  forgetAccount(uid: string): void;
  /** Limpa a cópia do banco neste aparelho, ao sair ou depois de excluir a conta. */
  forgetDevice(): Promise<void>;

  reset?(): void;
}

/** "há 20 min", "há 2 h", "ontem"… */
export function relativeTime(iso: string | null): string | null {
  if (!iso) return null;
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

/** 128 bits ao acaso, no formato que as regras aceitam (bellAddress, em firestore.rules). */
export function newBellAddress(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newInviteCode(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
}
