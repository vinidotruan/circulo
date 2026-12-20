import { computed, isDevMode, signal } from '@angular/core';
import { STREAK_PAUSE_MAX_DAYS } from '../../../lib/ui/foguinho/foguinho';
import { Mood, Relation } from '../../../lib/ui';
import { isDrawing } from '../../../lib/ui/drawing/drawing';
import { AuthUser, normalizeUsername } from '../auth/auth.types';
import { storage } from '../storage';
import { DEMO_PHOTO_CACHORRO, DEMO_PHOTO_GATO, DEMO_PHOTO_GIRASSOL } from './demo-photos';
import { ALL_READY, Backend, BlockedPerson, bothConfirmed, ConnectionRequest, drawingExpired, EMPTY_MOOD_PREFS, FACT_MAX, intimateOpen, joinMurals, InvitePreview, isMuralEmoji, isMuralPhoto, MoodPrefs, MURAL_MAX_TEXT, MuralPost, MyDay, newInviteCode, Person, PersonChanges, PersonReady, ReportInput, WANTS } from './types';

interface LocalRequest {
  from: string;
  to: string;
  fromName: string;
  fromUsername: string;
  toUsername: string;
  relation: Relation;
  createdAt: string;
}

type StoredPerson = Omit<Person, 'ready'>;

interface State {
  me: MyDay;
  people: StoredPerson[];
  moods: MoodPrefs;
  /** A minha foto de perfil. */
  photo: string | null;
  /** id da pessoa → recados do mural, do mais novo pro mais antigo. */
  murals: Record<string, MuralPost[]>;
  /** Os da amizade, à parte, como no Firestore. */
  friendMurals: Record<string, MuralPost[]>;
  /** Pedidos de conexão feitos pelo @ (no modo demo ficam neste navegador). */
  requests: LocalRequest[];
  blocked: BlockedPerson[];
}

const localPairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

const minutesAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();
const BLANK = { moodPhoto: null, photo: null, theirFacts: {}, myFacts: {}, changes: [], security: null };
const WALLS = ['murals', 'friendMurals'] as const;
const defaults = (r: Relation) => Object.fromEntries(WANTS[r].map((w) => [w.id, 50]));

function seed(): State {
  return {
    me: { mood: null, note: '', topics: [], viewers: ['dany', 'ana'], sharedAt: null },
    moods: EMPTY_MOOD_PREFS,
    photo: null,
    murals: {
      dany: [
        { id: 'seed-3', text: 'Comprei aquele chá que você gosta', emoji: '🍵', reaction: '🥰', mine: true, createdAt: minutesAgo(40) },
        { id: 'seed-2', text: 'Boa sorte na reunião hoje. Vai dar tudo certo!', mine: false, createdAt: minutesAgo(95) },
        { id: 'seed-1', text: 'Saudade 🥺', mine: false, createdAt: minutesAgo(60 * 26) },
      ],
    },
    friendMurals: {
      ana: [
        { id: 'seed-5', text: 'Consegui a vaga! Você foi a primeira a saber', friend: true, mine: false, createdAt: minutesAgo(115) },
        { id: 'seed-4', text: 'Torcendo muito por você hoje', emoji: '🍀', friend: true, mine: true, createdAt: minutesAgo(60 * 25) },
      ],
    },
    requests: [],
    blocked: [],
    people: [
      {
        id: 'dany', name: 'Dany', relation: 'namoro', confirmedByMe: true, confirmedByThem: true,
        mood: 'carente', moodPhoto: DEMO_PHOTO_CACHORRO, photo: DEMO_PHOTO_GATO, topic: 'nós dois', when: minutesAgo(20),
        theirWants: { carinho: 90, atencao: 75, comida: 50, sexo: 60, intensidade: 35 },
        myWants: { carinho: 70, atencao: 50, comida: 50, sexo: 50, intensidade: 50 },
        theirFacts: { cor: 'Verde-água', serie: 'Dark', doce: 'Brigadeiro de colher' },
        myFacts: { cor: 'Lilás' },
        changes: [{ kind: 'coisinhas', at: minutesAgo(180), changed: ['serie'] }],
        security: null,
      },
      {
        id: 'ana', name: 'Ana', relation: 'amizade', confirmedByMe: true, confirmedByThem: true,
        mood: 'alegre', topic: 'trabalho novo', when: minutesAgo(120),
        theirWants: { carinho: 40, conversa: 85, presente: 30, role: 80 },
        myWants: defaults('amizade'), ...BLANK, moodPhoto: DEMO_PHOTO_GIRASSOL,
        changes: [{ kind: 'quero', at: minutesAgo(50), changed: ['conversa', 'role'] }],
      },
      {
        id: 'pedro', name: 'Pedro', relation: 'amizade', confirmedByMe: true, confirmedByThem: true,
        mood: 'cansado', topic: null, when: minutesAgo(300),
        theirWants: { carinho: 60, conversa: 20, presente: 40, role: 10 },
        myWants: defaults('amizade'), ...BLANK,
      },
      {
        id: 'bia', name: 'Bia', relation: 'amizade', confirmedByMe: true, confirmedByThem: true,
        mood: null, topic: null, when: null, theirWants: {}, myWants: defaults('amizade'), ...BLANK,
      },
    ],
  };
}

const KEY = 'mm.data.v2';

/** Lê o estado salvo; versões antigas guardavam só `labels` (nomes dos humores). */
function load(): State {
  const raw = storage.get<(State & { labels?: MoodPrefs['labels'] }) | null>(KEY, null);
  if (!raw) return seed();
  const { labels, ...rest } = raw;
  return {
    ...rest,
    people: raw.people.map((p) => ({ ...BLANK, ...p })),
    murals: raw.murals ?? {},
    friendMurals: raw.friendMurals ?? {},
    photo: raw.photo ?? null,
    requests: raw.requests ?? [],
    blocked: raw.blocked ?? [],
    moods: { ...EMPTY_MOOD_PREFS, ...(raw.moods ?? { labels: labels ?? {} }) },
  };
}

/** Partes que dá pra atrasar, em milissegundos. `me`: o meu humor e a lista de pessoas; `photos`: as minhas fotos de humor. */
export type DemoDelays = Partial<Record<'me' | 'photos' | 'requests' | keyof PersonReady, number>>;

/**
 * Rede lenta de mentira, pra ver e testar os esqueletos. Só em desenvolvimento. No console do navegador:
 *   localStorage.setItem('mm.dev.atrasos', '{"me":1500,"name":2500,"status":4000,"requests":3000}')
 * e recarregar. Pra desligar, removeItem('mm.dev.atrasos').
 */
const devDelays = (): DemoDelays => (isDevMode() ? storage.get<DemoDelays>('mm.dev.atrasos', {}) : {});

/** O que a tela recebe enquanto a parte não chega: o mesmo vazio do Firestore. */
function asSeen(p: StoredPerson, late: ReadonlySet<string>): Person {
  if (p.pending || !late.size) return { ...p, ready: ALL_READY };
  const open = intimateOpen(p);
  const ready: PersonReady = {
    name: !late.has('name'), status: !late.has('status'), wants: !late.has('wants'),
    facts: !open || !late.has('facts'), bell: true, mural: !bothConfirmed(p) || !late.has('mural'),
  };
  return {
    ...p,
    ...(ready.name ? {} : { name: '…', photo: null }),
    ...(ready.status ? {} : { mood: null, moodPhoto: null, topic: null, when: null }),
    ...(ready.wants ? {} : { theirWants: {}, myWants: {} }),
    ...(ready.facts ? {} : { theirFacts: {}, myFacts: {} }),
    changes: p.changes.filter((c) => (c.kind === 'coisinhas' ? ready.facts : ready.wants)),
    ready,
  };
}

/** Modo demo: tudo no navegador. Simula a outra pessoa confirmando depois de 2 s. */
export class LocalBackend implements Backend {
  readonly kind = 'demo' as const;
  private readonly state = signal<State>(load());
  private readonly currentUser = signal<AuthUser | null>(null);

  private readonly late = signal<ReadonlySet<string>>(new Set());
  private lateTimers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly delays: DemoDelays = devDelays()) {}

  readonly me = computed(() => this.state().me);
  readonly people = computed(() => (this.late().has('me') ? [] : this.state().people.map((p) => asSeen(p, this.late()))));
  readonly blocked = computed(() => this.state().blocked);
  readonly moodPrefs = computed(() => (this.moodPhotosReady() ? this.state().moods : { ...this.state().moods, photos: {} }));
  private readonly requestList = computed(() => {
    const me = this.currentUser();
    if (!me || this.late().has('requests')) return { incoming: [] as ConnectionRequest[], outgoing: [] as ConnectionRequest[] };
    const toView = (r: LocalRequest, incoming: boolean): ConnectionRequest => ({
      id: localPairId(r.from, r.to),
      fromUid: r.from, fromName: r.fromName, fromUsername: r.fromUsername,
      toUid: r.to, toUsername: r.toUsername, relation: r.relation,
      createdAt: r.createdAt, incoming,
    });
    const newestFirst = (a: ConnectionRequest, b: ConnectionRequest) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
    const all = this.state().requests;
    return {
      incoming: all.filter((r) => r.to === me.uid).map((r) => toView(r, true)).sort(newestFirst),
      outgoing: all.filter((r) => r.from === me.uid).map((r) => toView(r, false)).sort(newestFirst),
    };
  });
  readonly incomingRequests = computed(() => this.requestList().incoming);
  readonly outgoingRequests = computed(() => this.requestList().outgoing);
  /** Como no Firestore: os recados do namoro só aparecem com o namoro confirmado; os da amizade, com qualquer relação confirmada. */
  readonly murals = computed(() => {
    if (this.late().has('mural')) return {};
    const { murals, friendMurals, people } = this.state();
    const alive = (n: MuralPost) => !n.drawing || !drawingExpired(n.createdAt);
    return Object.fromEntries(people.filter((p) => !p.pending && bothConfirmed(p))
      .map((p) => [p.id, joinMurals(intimateOpen(p) ? murals[p.id] : [], friendMurals[p.id]).filter(alive)]));
  });
  readonly myPhoto = computed(() => this.state().photo);
  readonly canCustomizeMoods = true;
  readonly loading = computed(() => this.late().has('me'));
  readonly meReady = computed(() => !this.late().has('me'));
  readonly moodPhotosReady = computed(() => !this.late().has('photos'));
  readonly requestsReady = computed(() => !this.late().has('requests'));
  readonly myName = computed(() => this.currentUser()?.name ?? null);
  readonly nameSafe = signal(false);
  readonly error = signal<string | null>(null).asReadonly();

  async start(user: AuthUser): Promise<void> {
    this.currentUser.set(user);
    this.lateTimers.forEach(clearTimeout);
    this.late.set(new Set(Object.keys(this.delays)));
    this.lateTimers = Object.entries(this.delays).map(([part, ms]) =>
      setTimeout(() => this.late.update((l) => new Set([...l].filter((k) => k !== part))), ms),
    );
  }

  /** Modo demonstração: não há servidor, só o tempo de o gesto parecer que fez algo. */
  refresh(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 600));
  }

  stop(): void {
    this.lateTimers.forEach(clearTimeout);
    this.currentUser.set(null);
  }

  readonly keyReplaced = signal(false);
  async settle(): Promise<boolean> {
    return true;
  }

  private set(fn: (s: State) => State): void {
    this.state.update(fn);
    storage.set(KEY, this.state());
  }

  private patchPerson(id: string, patch: Partial<StoredPerson>): void {
    this.set((s) => ({ ...s, people: s.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  }

  updateDraft(patch: Partial<Omit<MyDay, 'sharedAt'>>): void {
    this.set((s) => ({ ...s, me: { ...s.me, ...patch } }));
  }

  async shareMood(): Promise<string[]> {
    this.set((s) => ({ ...s, me: { ...s.me, sharedAt: new Date().toISOString() } }));
    return [];
  }

  async trustNewKey(): Promise<void> {}

  async saveChanges(personId: string, changes: PersonChanges): Promise<'saved'> {
    const p = this.state().people.find((x) => x.id === personId);
    if (!p) throw new Error('Vocês ainda não estão conectados.');
    const facts = Object.entries({ ...p.myFacts, ...changes.facts }).map(([k, v]) => [k, v.trim().slice(0, FACT_MAX)]);
    this.patchPerson(personId, {
      myWants: { ...p.myWants, ...changes.wants },
      myFacts: Object.fromEntries(facts.filter(([, v]) => v)),
    });
    return 'saved';
  }

  private setMoods(fn: (m: MoodPrefs) => MoodPrefs): void {
    this.set((s) => ({ ...s, moods: fn(s.moods) }));
  }

  async renameMood(id: Mood, label: string): Promise<void> {
    const name = label.trim().slice(0, 30);
    this.setMoods((m) =>
      m.custom.some((c) => c.id === id)
        ? { ...m, custom: m.custom.map((c) => (c.id === id ? { ...c, label: name || c.label } : c)) }
        : { ...m, labels: { ...m.labels, [id]: name } },
    );
  }

  async setMoodPhoto(id: Mood, photo: string | null): Promise<void> {
    this.setMoods((m) => {
      const photos = { ...m.photos };
      if (photo) photos[id] = photo;
      else delete photos[id];
      return { ...m, photos };
    });
  }

  async setMyPhoto(photo: string | null): Promise<void> {
    this.set((s) => ({ ...s, photo }));
  }

  async addMood(label: string, emoji: string): Promise<Mood> {
    const id = `c-${newInviteCode().slice(0, 8)}`;
    const mood = { id, label: label.trim().slice(0, 30) || 'Novo humor', emoji: emoji.trim() || '🙂' };
    this.setMoods((m) => ({ ...m, custom: [...m.custom, mood] }));
    return id;
  }

  async removeMood(id: Mood): Promise<void> {
    this.set((s) => {
      const photos = { ...s.moods.photos };
      delete photos[id];
      return {
        ...s,
        moods: { ...s.moods, photos, custom: s.moods.custom.filter((c) => c.id !== id) },
        me: s.me.mood === id ? { ...s.me, mood: null } : s.me,
      };
    });
  }

  /** Na demo já está tudo no navegador. */
  openMural(): void {}

  async postToMural(personId: string, text: string, photo?: string | null, emoji?: string | null, drawing?: string | null): Promise<void> {
    const clean = text.trim().slice(0, MURAL_MAX_TEXT);
    const pic = isMuralPhoto(photo) ? photo : undefined;
    const emo = isMuralEmoji(emoji) ? emoji : undefined;
    const p = this.state().people.find((x) => x.id === personId);
    if (!p || !bothConfirmed(p)) throw new Error('O mural só abre com a relação confirmada pelos dois');
    const art = isDrawing(drawing) ? drawing : undefined;
    if (!clean && !pic && !emo && !art) throw new Error('Recado vazio');
    const post: MuralPost = {
      id: `m-${newInviteCode().slice(0, 10)}`, text: clean, mine: true, createdAt: new Date().toISOString(),
      ...(pic ? { photo: pic } : {}), ...(emo ? { emoji: emo } : {}), ...(art ? { drawing: art } : {}),
      ...(p.relation === 'amizade' ? { friend: true } : {}),
    };
    this.eachMural(personId, post.friend ? 'friendMurals' : 'murals', (notes) => [post, ...notes]);
  }

  /** Como nas regras do Firestore: só dá pra reagir ao recado da outra pessoa. */
  async reactToMuralPost(personId: string, postId: string, emoji: string | null): Promise<void> {
    const p = this.state().people.find((x) => x.id === personId);
    if (!p || !bothConfirmed(p)) throw new Error('O mural só abre com a relação confirmada pelos dois');
    const emo = isMuralEmoji(emoji) ? emoji : undefined;
    for (const wall of WALLS) {
      this.eachMural(personId, wall, (notes) => notes.map((m) => {
        if (m.id !== postId || m.mine) return m;
        const { reaction: _old, ...rest } = m;
        return emo ? { ...rest, reaction: emo } : rest;
      }));
    }
  }

  async deleteMuralPost(personId: string, postId: string): Promise<void> {
    for (const wall of WALLS) this.eachMural(personId, wall, (notes) => notes.filter((m) => !(m.id === postId && m.mine)));
  }

  async muralDates(personId: string): Promise<{ mine: number[]; theirs: number[] }> {
    const all = WALLS.flatMap((wall) => this.state()[wall][personId] ?? []);
    const at = (m: MuralPost) => (m.createdAt ? Date.parse(m.createdAt) : Date.now());
    return { mine: all.filter((m) => m.mine).map(at), theirs: all.filter((m) => !m.mine).map(at) };
  }

  async pauseStreak(personId: string, days: number): Promise<void> {
    const now = Date.now();
    const d = Math.max(0, Math.min(STREAK_PAUSE_MAX_DAYS, Math.round(days)));
    const cur = this.state().people.find((p) => p.id === personId)?.streakPause;
    this.patchPerson(personId, { streakPause: d ? { from: now, until: now + d * 86_400_000 } : { from: cur?.from ?? now, until: now } });
  }

  private eachMural(personId: string, wall: (typeof WALLS)[number], fn: (notes: MuralPost[]) => MuralPost[]): void {
    this.set((s) => ({ ...s, [wall]: { ...s[wall], [personId]: fn(s[wall][personId] ?? []) } }));
  }

  createInvite(label: string, relation: Relation): { code: string; saved: Promise<void> } {
    const code = newInviteCode();
    const p: StoredPerson = {
      id: code, inviteCode: code, name: label, relation, pending: true,
      confirmedByMe: true, confirmedByThem: false,
      mood: null, topic: null, when: null, theirWants: {}, myWants: defaults(relation), ...BLANK,
    };
    this.set((s) => ({ ...s, people: [...s.people, p] }));
    return { code, saved: Promise.resolve() };
  }

  async readInvite(code: string): Promise<InvitePreview | null> {
    const mine = this.state().people.find((p) => p.inviteCode === code);
    if (mine) return { code, fromName: 'Você', relation: mine.relation, expired: false, used: !mine.pending, mine: true, from: 'eu', connected: false };
    // Na demo, qualquer outro código vira um convite da "Carol" pra testar o aceite.
    return { code, fromName: 'Carol', relation: 'amizade', expired: false, used: false, mine: false, from: 'carol', connected: false };
  }

  async acceptInvite(code: string): Promise<string> {
    const id = `carol-${code.slice(0, 4)}`;
    if (!this.state().people.some((p) => p.id === id)) {
      this.set((s) => ({
        ...s,
        people: [
          ...s.people,
          {
            id, name: 'Carol', relation: 'amizade', confirmedByMe: true, confirmedByThem: true,
            mood: 'animado', topic: 'a viagem', when: minutesAgo(5),
            theirWants: { carinho: 50, conversa: 90, presente: 20, role: 95 }, myWants: defaults('amizade'), ...BLANK,
          },
        ],
      }));
    }
    return id;
  }

  async cancelInvite(code: string): Promise<void> {
    this.set((s) => ({ ...s, people: s.people.filter((p) => p.inviteCode !== code) }));
  }

  // ---------- pedidos de conexão pelo @ ----------
  async sendConnectionRequest(rawUsername: string, relation: Relation): Promise<void> {
    const username = normalizeUsername(rawUsername);
    const me = this.currentUser();
    if (!me) throw new Error('Entre na sua conta pra enviar um pedido.');
    const targetId = `demo-${username}`;
    if (targetId === me.uid) throw new Error('Você não pode adicionar você mesmo.');
    if (this.state().blocked.some((b) => b.id === targetId)) throw new Error(`Você bloqueou @${username}. Pra adicionar, desbloqueie no Perfil.`);
    const all = this.state().requests;
    if (all.some((r) => r.from === me.uid && r.to === targetId)) throw new Error(`Você já enviou um pedido para @${username}.`);
    if (all.some((r) => r.to === me.uid && r.from === targetId)) throw new Error(`@${username} já te enviou um pedido. Responde em Pessoas.`);
    if (this.state().people.some((p) => p.id === targetId)) throw new Error(`Você e @${username} já estão conectados.`);
    const req: LocalRequest = {
      from: me.uid, to: targetId, fromName: me.name, fromUsername: me.username,
      toUsername: username, relation, createdAt: new Date().toISOString(),
    };
    this.set((s) => ({ ...s, requests: [...s.requests, req] }));
  }

  async acceptConnectionRequest(requestId: string): Promise<void> {
    const me = this.currentUser();
    if (!me) throw new Error('Entre na sua conta pra aceitar um pedido.');
    const req = this.state().requests.find((r) => r.to === me.uid && localPairId(r.from, r.to) === requestId);
    if (!req) throw new Error('Esse pedido não existe mais.');
    this.set((s) => ({
      ...s,
      requests: s.requests.filter((r) => r !== req),
      people: s.people.some((p) => p.id === req.from)
        ? s.people
        : [...s.people, {
            id: req.from, name: req.fromName, relation: req.relation,
            confirmedByMe: true, confirmedByThem: true, mood: null, topic: null, when: null,
            theirWants: {}, myWants: defaults(req.relation), ...BLANK,
          }],
    }));
  }

  async declineConnectionRequest(requestId: string): Promise<void> {
    const me = this.currentUser();
    if (!me) throw new Error('Entre na sua conta pra responder um pedido.');
    this.set((s) => ({ ...s, requests: s.requests.filter((r) => !(r.to === me.uid && localPairId(r.from, r.to) === requestId)) }));
  }

  async cancelConnectionRequest(requestId: string): Promise<void> {
    const me = this.currentUser();
    if (!me) throw new Error('Entre na sua conta pra cancelar um pedido.');
    this.set((s) => ({ ...s, requests: s.requests.filter((r) => !(r.from === me.uid && localPairId(r.from, r.to) === requestId)) }));
  }

  async proposeRelation(personId: string, relation: Relation): Promise<void> {
    const p = this.state().people.find((x) => x.id === personId);
    if (!p) return;
    this.patchPerson(personId, {
      relation, confirmedByMe: true, confirmedByThem: false,
      myWants: { ...defaults(relation), ...p.myWants },
    });
    setTimeout(() => this.patchPerson(personId, { confirmedByThem: true }), 2000);
  }

  async setMyConfirmation(personId: string, confirmed: boolean): Promise<void> {
    this.patchPerson(personId, { confirmedByMe: confirmed });
  }

  async disconnect(personId: string): Promise<void> {
    this.set((s) => {
      const murals = { ...s.murals };
      const friendMurals = { ...s.friendMurals };
      delete murals[personId];
      delete friendMurals[personId];
      return {
        ...s,
        murals,
        friendMurals,
        people: s.people.filter((p) => p.id !== personId),
        me: { ...s.me, viewers: s.me.viewers.filter((v) => v !== personId) },
      };
    });
  }

  async blockPerson(personId: string, name: string): Promise<void> {
    await this.disconnect(personId);
    this.set((s) => ({
      ...s,
      requests: s.requests.filter((r) => r.from !== personId && r.to !== personId),
      blocked: [...s.blocked.filter((b) => b.id !== personId), { id: personId, name }],
    }));
  }

  async unblockPerson(personId: string): Promise<void> {
    this.set((s) => ({ ...s, blocked: s.blocked.filter((b) => b.id !== personId) }));
  }

  /** Na demo não existe moderação: nada sai do navegador. */
  async report(_input: ReportInput): Promise<void> {}

  async deleteMyData(): Promise<void> {
    this.state.set(seed());
    storage.remove(KEY);
  }

  /** A demo continua no navegador depois de sair: o próprio app avisa, e há o botão de resetar. */
  forgetAccount(): void {}

  async forgetDevice(): Promise<void> {}

  reset(): void {
    this.set(() => seed());
  }
}
