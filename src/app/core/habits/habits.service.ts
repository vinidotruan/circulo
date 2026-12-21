import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { DataService } from '../data.service';
import {
  addDays, advanceCheckpoint, Checkpoint, DayLog, EMPTY_CHECKPOINT, habitDay, isoWeek, MAX_HABITS, mergeCheckpoints,
  pruneWeek, togetherDays, totalTogether, weekDays, weekPoints, WEEKS_KEPT,
} from './habit-math';
import { FirestoreHabitStore, HabitStore, LocalHabitStore, localHabitsKey } from './habit-store';
import { DuoEntry, DuoState, Habit, HabitDays, HabitUnit, HabitWeek, MAX_ASK_ENTRIES, randomId, roomForOneMore } from './habit-types';
import { cleanAmount, cleanGoal, cleanSteps, cleanUnit, defaultSteps, HabitGoal, Progress, progressOf, stripInvisible } from './habit-amount';

export { MAX_HABITS };
/** Cabe no tamanho fixo do pedido de dupla (2048), contando as recusadas: ver MAX_ASK_ENTRIES. */
export const MAX_DUOS_PER_PERSON = MAX_ASK_ENTRIES;
/** Abrir a aba de novo nesse intervalo não lê o banco outra vez (nada é em tempo real). */
const RELOAD_MS = 60_000;

export type DuoStatus = 'esperando' | 'ativa' | 'recusada';

export interface HabitCard {
  habit: Habit;
  today: number;
  /** Meta do dia ou da semana; sem meta, undefined. */
  progress?: Progress;
  /** Os 7 dias da semana (segunda primeiro): fiz? */
  mine: boolean[];
  duo?: { name: string; status: DuoStatus; theirs: boolean[]; together: number };
}

export interface DuoInvite {
  other: string;
  name: string;
  entry: DuoEntry;
}

export interface NewHabit {
  emoji: string;
  name: string;
  unit: HabitUnit;
  usual: number;
  goal?: Partial<HabitGoal>;
  steps?: number[];
  with?: string;
}

interface Asks {
  mine: DuoEntry[];
  theirs: DuoEntry[];
}

/**
 * A aba Hábitos. Lê o banco só quando a aba abre (e no máximo uma vez por minuto): sem escuta em tempo real.
 * Contas no aparelho (habit-math); o banco só vê cifra.
 */
@Injectable({ providedIn: 'root' })
export class HabitsService {
  private readonly data = inject(DataService);
  private readonly auth = inject(AuthService);

  readonly habits = signal<Habit[]>([]);
  /** Semana (AAAA-Wss) → meus registros. As últimas 5. */
  readonly weeks = signal<Record<string, HabitWeek>>({});
  /** Outra pessoa → linhas de dupla (as minhas e as dela). */
  readonly asks = signal<Record<string, Asks>>({});
  /** Outra pessoa → semana → bits dela. */
  readonly theirDays = signal<Record<string, Record<string, HabitDays>>>({});
  readonly loaded = signal(false);
  readonly error = signal('');
  /** Hábitos cuja dupla terminou nesta abertura (a outra pessoa saiu ou excluiu a conta). Aviso de 1 vez. */
  readonly ended = signal<string[]>([]);
  readonly today = signal(habitDay(Date.now()));

  private store: HabitStore | null = null;
  private storeFor = '';
  private loadedAt = 0;

  constructor() {
    // Trocou de conta: esquece tudo.
    effect(() => {
      const uid = this.auth.user()?.uid ?? '';
      untracked(() => {
        if (uid === this.storeFor) return;
        this.store = null;
        this.storeFor = uid;
        this.loadedAt = 0;
        this.habits.set([]);
        this.weeks.set({});
        this.asks.set({});
        this.theirDays.set({});
        this.loaded.set(false);
      });
    });
    // Abriu o app direto nesta aba: a conta e a chave chegam depois. Tenta de novo quando chegam.
    effect(() => {
      if (this.data.canStart() && untracked(() => this.waiting)) untracked(() => void this.open(true));
    });
  }

  /** A aba pediu para abrir antes de a conta estar pronta. */
  private waiting = false;

  /** Dupla só no modo com banco: na demo não tem outra pessoa de verdade. */
  readonly canDuo = computed(() => this.data.kind === 'firestore');
  readonly people = computed(() => this.data.connectedPeople().map((p) => ({ id: p.id, name: p.name })));

  /** As 5 semanas que o app lê: dia de referência de cada uma (hoje, -7, -14...). */
  private readonly recentDays = computed(() => Array.from({ length: WEEKS_KEPT }, (_, i) => addDays(this.today(), -7 * i)));
  readonly thisWeek = computed(() => weekDays(this.today()));

  private logsOf(day: string): DayLog {
    return this.weeks()[isoWeek(day)]?.logs[day] ?? {};
  }

  private didMine(habitId: string, day: string): boolean {
    return (this.logsOf(day)[habitId] ?? 0) > 0;
  }

  private didTheirs(other: string, duoId: string, day: string): boolean {
    const bits = this.theirDays()[other]?.[isoWeek(day)]?.[duoId];
    if (!bits) return false;
    return bits[weekDays(day).indexOf(day)] === '1';
  }

  /** Estado da dupla de um hábito, pelos pedidos dos dois lados. */
  private duoState(h: Habit): { status: DuoStatus; mine?: DuoEntry; theirs?: DuoEntry } | undefined {
    if (!h.duo) return undefined;
    const a = this.asks()[h.duo.with];
    const mine = a?.mine.find((e) => e.duoId === h.duo!.duoId);
    const theirs = a?.theirs.find((e) => e.duoId === h.duo!.duoId);
    const states = [mine?.state, theirs?.state];
    const status: DuoStatus = states.includes('recusado') ? 'recusada' : mine && theirs && states.includes('aceito') ? 'ativa' : 'esperando';
    return { status, mine, theirs };
  }

  private allDays = computed(() => this.recentDays().flatMap((d) => weekDays(d)).filter((d) => d <= this.today()));

  private together(h: Habit, mineE?: DuoEntry, theirsE?: DuoEntry): { days: string[]; mark: Checkpoint } {
    const since = [mineE?.since, theirsE?.since].filter(Boolean).sort().pop() ?? this.today();
    const days = this.allDays().filter((d) => d >= since);
    const mineSet = new Set(days.filter((d) => this.didMine(h.id, d)));
    const theirsSet = new Set(days.filter((d) => this.didTheirs(h.duo!.with, h.duo!.duoId, d)));
    return {
      days: togetherDays(mineSet, theirsSet, days),
      mark: mergeCheckpoints(mineE?.mark ?? EMPTY_CHECKPOINT, theirsE?.mark ?? EMPTY_CHECKPOINT),
    };
  }

  readonly cards = computed<HabitCard[]>(() => {
    const week = this.thisWeek();
    const names = new Map(this.people().map((p) => [p.id, p.name]));
    return [...this.habits()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((habit) => {
        const card: HabitCard = {
          habit, today: this.logsOf(this.today())[habit.id] ?? 0, mine: week.map((d) => this.didMine(habit.id, d)),
          progress: progressOf(habit, this.today(), week, (d) => this.logsOf(d)),
        };
        const st = this.duoState(habit);
        if (st && habit.duo) {
          const t = st.status === 'ativa' ? this.together(habit, st.mine, st.theirs) : undefined;
          card.duo = {
            name: names.get(habit.duo.with) ?? 'Sua dupla',
            status: st.status,
            theirs: week.map((d) => st.status === 'ativa' && this.didTheirs(habit.duo!.with, habit.duo!.duoId, d)),
            together: t ? totalTogether(t.mark, t.days) : 0,
          };
        }
        return card;
      });
  });

  /** Pontos desta semana: +1 por hábito no dia, +1 quando a dupla também fez. Zera na segunda. */
  readonly points = computed(() => {
    const days = this.thisWeek();
    const ids = new Set(this.habits().map((h) => h.id));
    const logs: Record<string, DayLog> = {};
    for (const d of days) logs[d] = Object.fromEntries(Object.entries(this.logsOf(d)).filter(([id]) => ids.has(id)));
    const duoDays: Record<string, Set<string>> = {};
    for (const h of this.habits()) {
      if (this.duoState(h)?.status !== 'ativa') continue;
      duoDays[h.id] = new Set(days.filter((d) => this.didTheirs(h.duo!.with, h.duo!.duoId, d)));
    }
    return weekPoints({ logs, days, duoDays });
  });

  /** Pedidos recusados só neste aparelho (lista cheia). Guarda só o id ao acaso da dupla. */
  private readonly hidden = signal<string[]>([]);
  private hiddenKey(): string {
    return `circulo.habitos.ocultos.${this.auth.user()?.uid ?? ''}`;
  }
  private hideInvite(duoId: string): void {
    const next = [...new Set([...this.readHidden(), duoId])].slice(-50);
    this.hidden.set(next);
    try { localStorage.setItem(this.hiddenKey(), JSON.stringify(next)); } catch { /* sem armazenamento: só nesta sessão */ }
  }
  private readHidden(): string[] {
    try {
      const v = JSON.parse(localStorage.getItem(this.hiddenKey()) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return this.hidden();
    }
  }

  /** Pedidos de dupla que chegaram e eu ainda não respondi. */
  readonly invites = computed<DuoInvite[]>(() => {
    const names = new Map(this.people().map((p) => [p.id, p.name]));
    this.hidden();
    const hidden = new Set(this.readHidden());
    return Object.entries(this.asks()).flatMap(([other, a]) =>
      a.theirs
        .filter((e) => e.state === 'pedido' && !a.mine.some((m) => m.duoId === e.duoId) && !hidden.has(e.duoId))
        .map((entry) => ({ other, name: names.get(other) ?? 'Alguém', entry })),
    );
  });

  private getStore(): HabitStore | null {
    if (this.store) return this.store;
    const uid = this.auth.user()?.uid;
    if (!uid) return null;
    if (this.data.kind !== 'firestore') return (this.store = new LocalHabitStore(localHabitsKey(uid)));
    const access = this.data.habitsAccess();
    return access ? (this.store = new FirestoreHabitStore(access)) : null;
  }

  /** Abre a aba: lê hábitos, semanas, pedidos e bits da dupla. Uma vez por minuto, no máximo. */
  async open(force = false): Promise<void> {
    this.today.set(habitDay(Date.now()));
    if (!this.data.canStart()) {
      this.waiting = true;
      return;
    }
    this.waiting = false;
    await this.data.whenStarted();
    const store = this.getStore();
    if (!store || (!force && Date.now() - this.loadedAt < RELOAD_MS)) return;
    this.loadedAt = Date.now();
    this.error.set('');
    try {
      const weekIds = this.recentDays().map((d) => isoWeek(d));
      const [habits, weeks] = await Promise.all([store.loadHabits(), Promise.all(weekIds.map((w) => store.loadWeek(w)))]);
      this.habits.set(habits);
      this.weeks.set(Object.fromEntries(weekIds.flatMap((w, i) => (weeks[i] ? [[w, weeks[i]!]] : []))));
      if (store.duo) await this.loadDuos(store, weekIds);
      this.loaded.set(true);
    } catch (e) {
      console.warn('[hábitos] abrir', e);
      this.loadedAt = 0;
      this.loaded.set(true);
      this.error.set('Não deu para carregar seus hábitos agora. Puxa de novo daqui a pouco.');
    }
  }

  private async loadDuos(store: HabitStore, weekIds: string[]): Promise<void> {
    const me = this.auth.user()!.uid;
    const people = this.people();
    await this.endGoneDuos(store, new Set(people.map((p) => p.id)));
    const asks = await Promise.all(people.map(async (p) => {
      const [mine, theirs] = await Promise.all([store.loadAsk(p.id, me), store.loadAsk(p.id, p.id)]);
      return [p.id, { mine, theirs }] as const;
    }));
    this.asks.set(Object.fromEntries(asks));
    // Bits só de quem tem dupla ativa comigo, e só das semanas que ainda existem no banco.
    const partners = [...new Set(this.habits().filter((h) => this.duoState(h)?.status === 'ativa').map((h) => h.duo!.with))];
    const days = await Promise.all(partners.map(async (other) => {
      const weeks = await Promise.all(weekIds.map((w) => store.loadDays(other, w).catch(() => undefined)));
      return [other, Object.fromEntries(weekIds.flatMap((w, i) => (weeks[i] ? [[w, weeks[i]!]] : [])))] as const;
    }));
    this.theirDays.set(Object.fromEntries(days));
    await this.saveMarks(store);
  }

  /**
   * Dupla com quem não é mais conexão vira hábito individual (o hábito e os meus dias ficam).
   * Só depois de o servidor confirmar que a conexão sumiu: lista de conexões atrasada não desfaz dupla viva.
   */
  private async endGoneDuos(store: HabitStore, connected: Set<string>): Promise<void> {
    const suspects = this.habits().filter((h) => h.duo && !connected.has(h.duo.with));
    const ended: string[] = [];
    for (const h of suspects) {
      if (!(await store.connectionGone(h.duo!.with))) continue;
      const solo: Habit = { ...h };
      delete solo.duo;
      await store.saveHabit(solo);
      this.habits.update((list) => list.map((x) => (x.id === h.id ? solo : x)));
      ended.push(h.name);
    }
    if (ended.length) this.ended.update((e) => [...e, ...ended]);
  }

  /** Guarda o marco dos "dias juntos" antes que os bits velhos sumam do banco. */
  private async saveMarks(store: HabitStore): Promise<void> {
    const changed = new Map<string, DuoEntry[]>();
    for (const h of this.habits()) {
      const st = this.duoState(h);
      if (st?.status !== 'ativa' || !st.mine) continue;
      const t = this.together(h, st.mine, st.theirs);
      const next = advanceCheckpoint(t.mark, t.days, this.today());
      if (next.until === st.mine.mark?.until && next.total === st.mine.mark?.total) continue;
      const list = changed.get(h.duo!.with) ?? [...this.asks()[h.duo!.with].mine];
      changed.set(h.duo!.with, list.map((e) => (e.duoId === h.duo!.duoId ? { ...e, mark: next } : e)));
    }
    for (const [other, list] of changed) {
      await store.saveAsk(other, list).catch((e) => console.warn('[hábitos] marco', e));
      this.setMine(other, list);
    }
  }

  private setMine(other: string, mine: DuoEntry[]): void {
    this.asks.update((a) => ({ ...a, [other]: { mine, theirs: a[other]?.theirs ?? [] } }));
  }

  async add(n: NewHabit): Promise<Habit> {
    const store = this.need();
    if (this.habits().length >= MAX_HABITS) throw new Error(`Dá pra ter até ${MAX_HABITS} hábitos.`);
    const unit = cleanUnit(n.unit);
    const habit: Habit = {
      id: randomId(), emoji: n.emoji, name: stripInvisible(n.name).trim().slice(0, 24), unit, usual: cleanAmount(n.usual) || 1,
      createdAt: new Date().toISOString(),
    };
    const goal = cleanGoal(n.goal);
    if (goal) habit.goal = goal;
    const steps = cleanSteps(n.steps);
    if (steps.length) habit.steps = steps;
    if (n.with && store.duo) {
      const mine = roomForOneMore(this.asks()[n.with]?.mine ?? []);
      if (!mine) throw new Error('Vocês já têm duplas demais. Tira uma antes.');
      const entry: DuoEntry = { duoId: randomId(), emoji: habit.emoji, name: habit.name, unit: unit === 'min' ? 'min' : 'vezes', since: this.today(), state: 'pedido' };
      if (unit !== 'min' && unit !== 'vezes') entry.u = unit;
      await store.saveAsk(n.with, [...mine, entry]);
      this.setMine(n.with, [...mine, entry]);
      habit.duo = { with: n.with, duoId: entry.duoId };
    }
    await store.saveHabit(habit);
    this.habits.update((list) => [...list, habit]);
    return habit;
  }

  /** Aceita o pedido: vira um hábito meu, com o mesmo nome e emoji. */
  async accept(inv: DuoInvite): Promise<void> {
    const store = this.need();
    if (this.habits().length >= MAX_HABITS) throw new Error(`Dá pra ter até ${MAX_HABITS} hábitos.`);
    const e = inv.entry;
    const room = roomForOneMore(this.asks()[inv.other]?.mine ?? []);
    if (!room) throw new Error('Vocês já têm duplas demais. Tira uma antes.');
    const mine = [...room, { ...e, state: 'aceito' as DuoState, mark: undefined }];
    await store.saveAsk(inv.other, mine);
    this.setMine(inv.other, mine);
    // A unidade vem do pedido; a meta não (cada um põe a sua).
    const unit = e.u ? cleanUnit(e.u) : e.unit;
    const habit: Habit = {
      id: randomId(), emoji: e.emoji, name: e.name, unit, usual: unit === 'min' ? 15 : defaultSteps(unit)[0],
      createdAt: new Date().toISOString(), duo: { with: inv.other, duoId: e.duoId },
    };
    if (e.u) habit.steps = defaultSteps(unit);
    await store.saveHabit(habit);
    this.habits.update((list) => [...list, habit]);
    await this.open(true);
  }

  async decline(inv: DuoInvite): Promise<void> {
    const store = this.need();
    const room = roomForOneMore(this.asks()[inv.other]?.mine ?? []);
    if (!room) {
      // Sem espaço na lista (6 duplas valendo): o "agora não" fica só neste aparelho; do outro lado segue "esperando".
      this.hideInvite(inv.entry.duoId);
      return;
    }
    const mine = [...room, { ...inv.entry, state: 'recusado' as DuoState }];
    await store.saveAsk(inv.other, mine);
    this.setMine(inv.other, mine);
  }

  /** Registra (ou corrige) o valor de um dia. 0 apaga. Devolve o valor anterior, pro Desfazer. */
  async log(habitId: string, value: number, day = this.today()): Promise<number> {
    const store = this.need();
    const week = isoWeek(day);
    const cur = this.weeks()[week] ?? { logs: {} };
    const before = cur.logs[day]?.[habitId] ?? 0;
    const dayLog = { ...(cur.logs[day] ?? {}) };
    if (cleanAmount(value) > 0) dayLog[habitId] = cleanAmount(value);
    else delete dayLog[habitId];
    const next: HabitWeek = { logs: pruneWeek({ ...cur.logs, [day]: dayLog }, new Set(this.habits().map((h) => h.id))) };
    this.weeks.update((w) => ({ ...w, [week]: next }));
    // Em fila: cada gravação sai depois da anterior e leva o estado mais novo da semana,
    // então toques seguidos não se atropelam nem voltam um valor velho.
    const save = this.saving.then(async () => {
      await store.saveWeek(week, this.weeks()[week] ?? next);
      const h = this.habits().find((x) => x.id === habitId);
      if (h?.duo && store.duo) await this.publishDays(store, h.duo.with, day);
    });
    this.saving = save.catch(() => undefined);
    try {
      await save;
    } catch (e) {
      // Só desfaz se nada mudou depois; senão a próxima gravação da fila já leva tudo.
      if (this.weeks()[week] === next) this.weeks.update((w) => ({ ...w, [week]: cur }));
      throw e;
    }
    return before;
  }
  private saving: Promise<unknown> = Promise.resolve();

  /** Os 7 bits de cada dupla com essa pessoa, na semana do dia. Só o "fez ou não": nem o valor, nem o nome. */
  private async publishDays(store: HabitStore, other: string, day: string): Promise<void> {
    const days = weekDays(day);
    const bits: HabitDays = {};
    for (const h of this.habits()) {
      if (h.duo?.with !== other) continue;
      bits[h.duo.duoId] = days.map((d) => (this.didMine(h.id, d) ? '1' : '0')).join('');
    }
    await store.saveDays(other, isoWeek(day), bits);
  }

  /** Sai da dupla: o hábito continua, só meu. */
  async leaveDuo(habitId: string): Promise<void> {
    const store = this.need();
    const h = this.habits().find((x) => x.id === habitId);
    if (!h?.duo) return;
    const { with: other, duoId } = h.duo;
    const gone = !this.people().some((p) => p.id === other);
    if (gone) {
      // Sem conexão não há o que avisar do outro lado (e as regras recusariam a escrita).
      const solo: Habit = { ...h };
      delete solo.duo;
      await store.saveHabit(solo);
      this.habits.update((list) => list.map((x) => (x.id === habitId ? solo : x)));
      return;
    }
    const mine = (this.asks()[other]?.mine ?? []).filter((e) => e.duoId !== duoId);
    await store.saveAsk(other, mine);
    this.setMine(other, mine);
    const solo: Habit = { ...h };
    delete solo.duo;
    await store.saveHabit(solo);
    this.habits.update((list) => list.map((x) => (x.id === habitId ? solo : x)));
    await this.publishDays(store, other, this.today()).catch(() => {});
  }

  async remove(habitId: string): Promise<void> {
    const store = this.need();
    if (this.habits().find((x) => x.id === habitId)?.duo) await this.leaveDuo(habitId);
    await store.deleteHabit(habitId);
    this.habits.update((list) => list.filter((x) => x.id !== habitId));
  }

  /** "Apagar só os hábitos": os meus e o que é meu em cada conexão. A conta e o resto do app ficam. */
  async wipe(): Promise<void> {
    const store = this.need();
    await store.wipe(this.people().map((p) => p.id), this.today());
    this.habits.set([]);
    this.weeks.set({});
    this.asks.set({});
    this.theirDays.set({});
  }

  private need(): HabitStore {
    const s = this.getStore();
    if (!s) throw new Error('Ainda abrindo sua conta. Tenta de novo em um instante.');
    return s;
  }
}
