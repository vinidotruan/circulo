import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { FeedItem, Mood, MOODS, MoodDef, moodDef, Relation, spotifyTrackId } from '../../lib/ui';
import { AuthService } from './auth/auth.service';
import type { AuthUser } from './auth/auth.types';
import { FirestoreBackend } from './backend/firestore-backend';
import { LocalBackend } from './ambiente-local';
import { Backend, FACTS, FEED_MAX_AGE_MS, MyDay, Person, PersonChanges, relativeTime, ReportInput, SavedChange, WANTS } from './backend/types';
import { isFirebaseMode } from './config';
import type { Identity } from './e2e/e2e';
import { KeysService } from './e2e/keys.service';
import { localHabitsKey } from './habits/habit-store';
import { refuseOffense } from './offense';
import { storage } from './storage';

export * from './backend/types';

/** No máximo tantas novidades, pra não virar lista sem fim. */
const FEED_MAX_ITEMS = 12;
/** Quanto o Sair espera o que ainda está indo pro servidor antes de limpar o aparelho. */
const SIGN_OUT_WAIT_MS = 3000;

/** Fachada que as telas usam. Escolhe demo (local) ou Firestore pelo config. */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly auth = inject(AuthService);
  private readonly keys = inject(KeysService);
  private readonly backend: Backend = isFirebaseMode ? new FirestoreBackend() : new LocalBackend();

  readonly kind = this.backend.kind;
  readonly me = this.backend.me;
  readonly people = this.backend.people;
  readonly loading = this.backend.loading;
  readonly meReady = this.backend.meReady;
  readonly moodPhotosReady = this.backend.moodPhotosReady;
  readonly requestsReady = this.backend.requestsReady;
  readonly error = this.backend.error;
  /** Meu nome. Vem do perfil, que é cifrado; até ele chegar, fica o @. */
  readonly myName = computed(() => this.backend.myName() ?? this.auth.user()?.name ?? '');
  readonly connectedPeople = computed(() => this.people().filter((p) => !p.pending));
  readonly canCustomizeMoods = this.backend.canCustomizeMoods;
  readonly murals = this.backend.murals;
  readonly incomingRequests = this.backend.incomingRequests;
  readonly outgoingRequests = this.backend.outgoingRequests;
  readonly blocked = this.backend.blocked;
  /** Os 6 humores padrão (com nome/foto do usuário) e depois os criados por ele. */
  readonly moods = computed<MoodDef[]>(() => {
    const p = this.backend.moodPrefs();
    return [
      ...MOODS.map((m) => ({ ...m, label: p.labels[m.id] || m.label, photo: p.photos[m.id] })),
      ...p.custom.map((c) => ({ ...c, photo: p.photos[c.id], custom: true })),
    ];
  });

  /**
   * Novidades das outras pessoas, da mais nova pra mais antiga: o último humor de cada uma, os
   * recados que deixaram no mural (do casal ou da amizade) e o que mudaram no último "Salvar". Sai do que já está
   * carregado, sem leitura nova no banco.
   */
  readonly feed = computed<FeedItem[]>(() => {
    const since = Date.now() - FEED_MAX_AGE_MS;
    const murals = this.murals();
    return this.connectedPeople()
      .flatMap((p) => [
        ...(p.mood ? [{ at: p.when, item: { id: `humor-${p.id}`, mood: personMood(p)!, text: p.topic ?? undefined }, p }] : []),
        ...(murals[p.id] ?? []).filter((n) => !n.mine)
          .map((n) => ({ at: n.createdAt, item: { id: `recado-${n.id}`, text: n.text, emoji: n.emoji, photo: n.photo, drawing: n.drawing }, p })),
        ...changeCards(p).map((c) => ({ ...c, p })),
      ])
      .filter((e) => e.at !== null && new Date(e.at).getTime() >= since)
      .sort((a, b) => b.at!.localeCompare(a.at!))
      .slice(0, FEED_MAX_ITEMS)
      .map(({ at, item, p }) => ({ ...item, personId: p.id, name: p.name, when: relativeTime(at) }));
  });

  private starting: Promise<void> = Promise.resolve();

  constructor() {
    // Liga/desliga os listeners conforme o login. Com Firebase, só liga com a chave da conta: sem ela nada abre.
    effect(() => {
      const ready = this.auth.ready();
      const user = this.auth.user();
      const identity = this.keys.identity();
      untracked(() => {
        if (user && (identity || !isFirebaseMode)) void this.begin(user, identity);
        else this.stop();
        // Vale pra quem saiu por outra aba também, e pra sobra de uma limpeza que não terminou.
        if (ready && !user) void this.backend.forgetDevice().catch((e) => console.warn('[conta] limpar aparelho', e));
      });
    });
    // Recomeçou do zero em outro aparelho, com este aberto.
    effect(() => {
      if (this.backend.keyReplaced()) untracked(() => this.lockOldKey());
    });
    // Conta criada antes da cifragem: o nome sai do login assim que está guardado cifrado.
    effect(() => {
      if (this.backend.nameSafe()) untracked(() => void this.auth.hideName().catch((e) => console.warn('[conta] nome no login', e)));
    });
  }

  /** Tranca este aparelho. Se a conferência falhar, tenta de novo: até lá o app também não grava. */
  private lockOldKey(): void {
    this.keys.checkPublished().catch((e) => {
      console.warn('[chave] conferir', e);
      setTimeout(() => this.backend.keyReplaced() && this.lockOldKey(), 5000);
    });
  }

  private startedFor: string | null = null;

  /** Liga o banco pra essa conta, uma vez só. Quem precisa dele logo depois do login espera por aqui. */
  private begin(user: AuthUser, identity: Identity | null): Promise<void> {
    // A mesma conta com outra chave (recomeço) liga de novo.
    const id = `${user.uid}/${identity ? identity.publicKey.join(',') : ''}`;
    if (this.startedFor !== id) {
      this.startedFor = id;
      this.starting = this.backend.start(user, identity);
    }
    return this.starting;
  }

  private stop(): void {
    this.startedFor = null;
    this.backend.stop();
  }

  /** Puxar para recarregar: resolve quando o servidor respondeu, rejeita se falhar. No modo demonstração, ~600 ms. */
  async refresh(): Promise<void> {
    await this.started();
    await this.backend.refresh();
  }

  /** Conta e chave prontas: o banco já pode ligar. Quem abre direto numa aba espera por aqui. */
  readonly canStart = computed(() => !!this.auth.user() && (!!this.keys.identity() || !isFirebaseMode));
  whenStarted = (): Promise<void> => this.started();

  private async started(): Promise<void> {
    const user = this.auth.user();
    const identity = this.keys.identity();
    if (user && (identity || !isFirebaseMode)) await this.begin(user, identity);
  }

  person(id: string): Person | undefined {
    return this.people().find((p) => p.id === id);
  }

  updateMe(patch: Partial<Omit<MyDay, 'sharedAt'>>): void {
    this.backend.updateDraft(patch);
  }

  // Todo texto que outra pessoa vai ler passa pelo filtro de ofensas antes de sair daqui, e só depois é cifrado.
  shareMood = async () => {
    refuseOffense(this.me().note);
    return this.backend.shareMood();
  };
  trustNewKey = (personId: string, key: string) => this.backend.trustNewKey(personId, key);
  saveChanges = async (personId: string, changes: PersonChanges) => {
    refuseOffense(...Object.values(changes.facts));
    return this.backend.saveChanges(personId, changes);
  };
  renameMood = async (id: Mood, label: string) => {
    refuseOffense(label);
    await this.backend.renameMood(id, label);
  };
  readonly myPhoto = this.backend.myPhoto;
  setMyPhoto = (photo: string | null) => this.backend.setMyPhoto(photo);
  setMoodPhoto = (id: Mood, photo: string | null) => this.backend.setMoodPhoto(id, photo);
  addMood = async (label: string, emoji: string) => {
    refuseOffense(label);
    return this.backend.addMood(label, emoji);
  };
  removeMood = (id: Mood) => this.backend.removeMood(id);
  openMural = (personId: string) => this.backend.openMural(personId);
  postToMural = async (personId: string, text: string, photo?: string | null, emoji?: string | null, drawing?: string | null) => {
    refuseOffense(text);
    await this.backend.postToMural(personId, text, photo, emoji, drawing);
  };
  reactToMuralPost = (personId: string, postId: string, emoji: string | null) => this.backend.reactToMuralPost(personId, postId, emoji);
  deleteMuralPost = (personId: string, postId: string) => this.backend.deleteMuralPost(personId, postId);
  muralDates = (personId: string) => this.backend.muralDates(personId);
  pauseStreak = (personId: string, days: number) => this.backend.pauseStreak(personId, days);
  createInvite = (label: string, relation: Relation) => this.backend.createInvite(label, relation);
  // O link do convite pode ser a primeira tela, logo depois do cadastro: espera o banco abrir e o meu perfil existir.
  readInvite = async (code: string) => {
    await this.started();
    return this.backend.readInvite(code);
  };
  acceptInvite = async (code: string) => {
    await this.started();
    return this.backend.acceptInvite(code);
  };
  cancelInvite = (code: string) => this.backend.cancelInvite(code);
  sendConnectionRequest = (username: string, relation: Relation) => this.backend.sendConnectionRequest(username, relation);
  acceptConnectionRequest = (requestId: string) => this.backend.acceptConnectionRequest(requestId);
  declineConnectionRequest = (requestId: string) => this.backend.declineConnectionRequest(requestId);
  cancelConnectionRequest = (requestId: string) => this.backend.cancelConnectionRequest(requestId);
  proposeRelation = (personId: string, relation: Relation) => this.backend.proposeRelation(personId, relation);
  setMyConfirmation = (personId: string, confirmed: boolean) => this.backend.setMyConfirmation(personId, confirmed);
  disconnect = (personId: string) => this.backend.disconnect(personId);
  blockPerson = (personId: string, name: string) => this.backend.blockPerson(personId, name);
  unblockPerson = (personId: string) => this.backend.unblockPerson(personId);
  report = (input: ReportInput) => this.backend.report(input);

  /**
   * Confere a senha, apaga os dados do Círculo e sai. O login fica: é o mesmo do Moodômetro (conta única), e apagar
   * aqui levaria a conta de lá junto. Quem quer apagar o login usa "Excluir conta" no Moodômetro.
   * Na demo (sem Moodômetro), o login de mentira sai junto, como antes.
   */
  async deleteAccount(password: string): Promise<void> {
    const user = this.auth.user();
    if (!user) return;
    await this.auth.confirmPassword(password);
    await this.starting.catch(() => {});
    try {
      await this.backend.deleteMyData(user);
      storage.remove(localHabitsKey(user.uid));
      if (isFirebaseMode) await this.auth.signOut();
      else await this.auth.deleteUser();
    } catch (e) {
      // Parou no meio: religa o app, e dá pra tentar de novo.
      this.startedFor = null;
      const identity = this.keys.identity();
      if (identity || !isFirebaseMode) void this.begin(user, identity);
      throw e;
    }
    await this.forget(user.uid);
  }

  /**
   * Sai e tira a conta deste aparelho: a cópia do banco, o rascunho e a chave. Só as fotos ficam, e cifradas:
   * sem a chave ninguém abre, e apagar seria perder, porque o banco não tem cópia.
   * false: ainda falta enviar alguma coisa, e não saiu. `discard`: sai assim mesmo, e o que falta se perde.
   */
  /** Espera o que ainda está indo pro servidor. false: não deu tempo. */
  settle = (ms: number) => this.backend.settle(ms);

  async signOut(discard = false): Promise<boolean> {
    const user = this.auth.user();
    if (!user) return true;
    if (!(await this.backend.settle(SIGN_OUT_WAIT_MS)) && !discard) return false;
    this.backend.stop();
    await this.auth.signOut();
    await this.forget(user.uid);
    return true;
  }

  private async forget(uid: string): Promise<void> {
    this.backend.forgetAccount(uid);
    await this.keys.forget(uid).catch((e) => console.warn('[conta] esquecer chave', e));
    await this.backend.forgetDevice().catch((e) => console.warn('[conta] limpar aparelho', e));
  }

  /** Aba Hábitos: banco e cifra emprestados. null na demo ou sem conta aberta. */
  habitsAccess = () => (this.backend instanceof FirestoreBackend ? this.backend.habitsAccess() : null);

  readonly canReset = typeof this.backend.reset === 'function';
  reset(): void {
    this.backend.reset?.();
  }
}

/**
 * Um card por tipo de mudança. Barrinha comum e íntima salvas juntas viram um card só, e a íntima
 * nunca diz o que mudou: a faixa fica na tela inicial de Pessoas, à vista de quem estiver do lado.
 */
export function changeCards(p: Person): { at: string | null; item: Pick<FeedItem, 'id' | 'kind' | 'text'> }[] {
  const of = (kind: SavedChange['kind']) => p.changes.find((c) => c.kind === kind && c.at);
  const basic = of('quero');
  const secret = of('intimo');
  const facts = of('coisinhas');
  const cards = [];
  if (basic && (!secret || basic.at! >= secret.at!)) {
    const text = WANTS[p.relation].filter((w) => basic.changed.includes(w.id) && p.theirWants[w.id] !== undefined)
      .map((w) => `${w.label} ${wantArrow(p.theirWants[w.id])}`).join(', ');
    if (text) cards.push({ at: basic.at, item: { id: `quero-${p.id}`, kind: 'quero' as const, text } });
  } else if (secret) {
    cards.push({ at: secret.at, item: { id: `quero-${p.id}`, kind: 'quero' as const, text: 'Abre pra ver, é só de vocês dois' } });
  }
  if (facts) {
    const told = FACTS.filter((f) => facts.changed.includes(f.id) && p.theirFacts[f.id]);
    const value = (f: (typeof told)[number]) => (f.spotify && spotifyTrackId(p.theirFacts[f.id]) ? 'uma no Spotify, abre pra ouvir' : p.theirFacts[f.id]);
    const text = told.length === 1 ? `${told[0].label}: ${value(told[0])}` : told.map((f) => f.label).join(', ');
    if (text) cards.push({ at: facts.at, item: { id: `coisinhas-${p.id}`, kind: 'coisinhas' as const, text } });
  }
  return cards;
}

/** O humor que a pessoa compartilhou, já com a foto dela no lugar do emoji. Serve direto no `def` do mm-mood-icon. */
export const personMood = (p: Pick<Person, 'mood' | 'moodPhoto'>): MoodDef | null =>
  p.mood ? { ...moodDef(p.mood), photo: p.moodPhoto ?? undefined } : null;

/** Barrinha em uma setinha: quer mais, quer menos, tanto faz. */
export const wantArrow = (v: number) => (v >= 65 ? '↑' : v <= 35 ? '↓' : '=');
