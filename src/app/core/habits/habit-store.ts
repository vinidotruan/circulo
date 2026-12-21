/**
 * Onde a aba Hábitos guarda as coisas. Firestore: tudo cifrado (só `sealed`, `v` e `updatedAt` aparecem no banco).
 * Demo (sem Firebase): no aparelho, sem dupla.
 */
import { expireAtMs } from '../backend/firestore-backend';
import { rel } from '../caminho';
import { storage } from '../storage';
import { DuoEntry, Habit, HabitDays, HabitsAccess, HabitWeek, myDuoPaths } from './habit-types';

/** Os bits da dupla somem do banco sozinhos em 35 dias (TTL em `expireAt`). */
const DAYS_LIFE_MS = 35 * 86_400_000;

export interface HabitStore {
  readonly duo: boolean;
  loadHabits(): Promise<Habit[]>;
  saveHabit(h: Habit): Promise<void>;
  deleteHabit(id: string): Promise<void>;
  loadWeek(week: string): Promise<HabitWeek | undefined>;
  saveWeek(week: string, value: HabitWeek): Promise<void>;
  /** Linhas de dupla de uma conexão. `author`: eu ou a outra pessoa. */
  loadAsk(other: string, author: string): Promise<DuoEntry[]>;
  saveAsk(other: string, entries: DuoEntry[]): Promise<void>;
  loadDays(other: string, week: string): Promise<HabitDays | undefined>;
  saveDays(other: string, week: string, days: HabitDays): Promise<void>;
  /** Apaga só os hábitos: os meus documentos e o que é meu em cada conexão. */
  wipe(others: string[], today: string): Promise<void>;
  /** A conexão sumiu de fato no servidor (a outra pessoa saiu ou excluiu a conta). Na dúvida (offline), false. */
  connectionGone(other: string): Promise<boolean>;
}

const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

export class FirestoreHabitStore implements HabitStore {
  readonly duo = true;
  constructor(private readonly a: HabitsAccess) {}

  private ref(path: string) {
    return this.a.sdk.doc(this.a.db, path);
  }
  private mine = (rest: string) => `users/${this.a.uid}/${rest}`;
  private conn = (other: string, rest: string) => `connections/${pairId(this.a.uid, other)}/${rest}`;
  private sealedDoc(sealed: string) {
    return { sealed, v: 1, updatedAt: this.a.sdk.serverTimestamp() };
  }

  async connectionGone(other: string): Promise<boolean> {
    try {
      const snap = await this.a.sdk.getDocFromServer(this.ref(`connections/${pairId(this.a.uid, other)}`));
      return !snap.exists();
    } catch (e) {
      // Conexão apagada: as regras recusam a leitura. Sem rede: não dá para saber, então não mexe.
      return (e as { code?: string }).code === 'permission-denied';
    }
  }

  async loadHabits(): Promise<Habit[]> {
    const { collection, getDocs } = this.a.sdk;
    const snap = await getDocs(collection(this.a.db, 'users', this.a.uid, 'habits'));
    return snap.docs
      .map((d) => this.a.openMine<Habit>('habit', rel(d.ref.path), d.data()['sealed']))
      .filter((h): h is Habit => !!h);
  }

  async saveHabit(h: Habit): Promise<void> {
    const path = this.mine(`habits/${h.id}`);
    await this.a.track(this.a.sdk.setDoc(this.ref(path), this.sealedDoc(this.a.sealMine('habit', path, h))));
  }

  async deleteHabit(id: string): Promise<void> {
    await this.a.track(this.a.sdk.deleteDoc(this.ref(this.mine(`habits/${id}`))));
  }

  async loadWeek(week: string): Promise<HabitWeek | undefined> {
    const path = this.mine(`habitWeeks/${week}`);
    const snap = await this.a.sdk.getDoc(this.ref(path));
    return snap.exists() ? this.a.openMine<HabitWeek>('habitWeek', path, snap.data()['sealed']) : undefined;
  }

  async saveWeek(week: string, value: HabitWeek): Promise<void> {
    const path = this.mine(`habitWeeks/${week}`);
    await this.a.track(this.a.sdk.setDoc(this.ref(path), this.sealedDoc(this.a.sealMine('habitWeek', path, value))));
  }

  async loadAsk(other: string, author: string): Promise<DuoEntry[]> {
    const path = this.conn(other, `habitAsk/${author}`);
    const snap = await this.a.sdk.getDoc(this.ref(path));
    const sealed = snap.exists() ? snap.data()['sealed'] : undefined;
    return (typeof sealed === 'string' && this.a.openFrom<DuoEntry[]>(other, 'habitAsk', path, author, sealed)) || [];
  }

  async saveAsk(other: string, entries: DuoEntry[]): Promise<void> {
    const path = this.conn(other, `habitAsk/${this.a.uid}`);
    if (!entries.length) {
      await this.a.track(this.a.sdk.deleteDoc(this.ref(path)));
      return;
    }
    await this.a.track(this.a.sdk.setDoc(this.ref(path), this.sealedDoc(this.a.sealFor(other, 'habitAsk', path, entries))));
  }

  async loadDays(other: string, week: string): Promise<HabitDays | undefined> {
    const path = this.conn(other, `habitDays/${other}_${week}`);
    const snap = await this.a.sdk.getDoc(this.ref(path));
    const sealed = snap.exists() ? snap.data()['sealed'] : undefined;
    return typeof sealed === 'string' ? this.a.openFrom<HabitDays>(other, 'habitDay', path, other, sealed) : undefined;
  }

  async saveDays(other: string, week: string, days: HabitDays): Promise<void> {
    const path = this.conn(other, `habitDays/${this.a.uid}_${week}`);
    const sealed = this.a.sealFor(other, 'habitDay', path, days);
    const expireAt = this.a.sdk.Timestamp.fromMillis(expireAtMs(DAYS_LIFE_MS));
    await this.a.track(this.a.sdk.setDoc(this.ref(path), { ...this.sealedDoc(sealed), expireAt }));
  }

  async wipe(others: string[], today: string): Promise<void> {
    const { collection, getDocs, writeBatch } = this.a.sdk;
    const own = await Promise.all(['habits', 'habitWeeks'].map((name) => getDocs(collection(this.a.db, 'users', this.a.uid, name))));
    const refs = [
      ...own.flatMap((s) => s.docs.map((d) => d.ref)),
      ...others.flatMap((o) => myDuoPaths(pairId(this.a.uid, o), this.a.uid, today).map((p) => this.ref(p))),
    ];
    // Lotes de 400: abaixo do limite de 500 escritas por lote.
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(this.a.db);
      refs.slice(i, i + 400).forEach((r) => batch.delete(r));
      await this.a.track(batch.commit());
    }
  }
}

/** Demo: tudo neste aparelho. Sem dupla (não tem outra pessoa de verdade). */
export class LocalHabitStore implements HabitStore {
  readonly duo = false;
  constructor(private readonly key: string) {}

  private read(): { habits: Habit[]; weeks: Record<string, HabitWeek> } {
    return storage.get(this.key, { habits: [], weeks: {} });
  }
  private write(f: (s: { habits: Habit[]; weeks: Record<string, HabitWeek> }) => void): void {
    const s = this.read();
    f(s);
    storage.set(this.key, s);
  }

  async loadHabits(): Promise<Habit[]> {
    return this.read().habits;
  }
  async saveHabit(h: Habit): Promise<void> {
    this.write((s) => (s.habits = [...s.habits.filter((x) => x.id !== h.id), h]));
  }
  async deleteHabit(id: string): Promise<void> {
    this.write((s) => (s.habits = s.habits.filter((x) => x.id !== id)));
  }
  async loadWeek(week: string): Promise<HabitWeek | undefined> {
    return this.read().weeks[week];
  }
  async saveWeek(week: string, value: HabitWeek): Promise<void> {
    this.write((s) => (s.weeks[week] = value));
  }
  async loadAsk(): Promise<DuoEntry[]> {
    return [];
  }
  async saveAsk(): Promise<void> {}
  async loadDays(): Promise<HabitDays | undefined> {
    return undefined;
  }
  async saveDays(): Promise<void> {}
  async connectionGone(): Promise<boolean> {
    return false;
  }
  async wipe(): Promise<void> {
    storage.remove(this.key);
  }
}

/** Chave da demo no aparelho, por conta. */
export const localHabitsKey = (uid: string) => `mm-habitos-${uid}`;
