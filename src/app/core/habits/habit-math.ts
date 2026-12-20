/**
 * Contas da aba Hábitos, feitas no aparelho. O banco só guarda cifra; aqui saem o dia, a semana,
 * os pontos e os "dias juntos". Estudo: Shared/noite-2026-12-19/circulo/dev/algoritmo.png
 *
 * - O dia é o do calendário local e vira às 4h: o que for salvo de madrugada conta no dia anterior.
 * - A dupla compara a mesma data (AAAA-MM-DD), não o mesmo instante: fusos diferentes não quebram nada.
 * - "Dias juntos" é um total que só cresce. Dia sem registro não soma e não zera.
 * - Pontos da semana: +1 por hábito registrado no dia (no máximo 1 por hábito por dia) e +1 quando a dupla também fez.
 */

/** Até essa hora (local), o registro conta no dia anterior. */
export const DAY_CUTOFF_HOUR = 4;
/** Registro atrasado: até quantos dias para trás ainda dá pra marcar. */
export const BACKFILL_DAYS = 2;
/** Semanas que o banco guarda dos bits da dupla (TTL de 35 dias). */
export const WEEKS_KEPT = 5;
/** Cabe no tamanho fixo da cifra da semana (4096) com folga: teste em habit-math.spec. */
export const MAX_HABITS = 12;

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Meio-dia do dia: andar de um em um sem tropeçar no horário de verão. */
const noon = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/** O dia do hábito para um instante (ms), com a virada às 4h. */
export function habitDay(ms: number): string {
  const d = new Date(ms);
  if (d.getHours() < DAY_CUTOFF_HOUR) d.setDate(d.getDate() - 1);
  return keyOf(d);
}

export function addDays(key: string, n: number): string {
  const d = noon(key);
  d.setDate(d.getDate() + n);
  return keyOf(d);
}

/** Semana ISO (segunda a domingo) do dia, no formato AAAA-Wss. */
export function isoWeek(key: string): string {
  const d = noon(key);
  // Quinta-feira da mesma semana decide o ano ISO.
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const year = d.getFullYear();
  const dayOfYear = Math.round((d.getTime() - new Date(year, 0, 1, 12).getTime()) / 86_400_000);
  const week = Math.floor(dayOfYear / 7) + 1;
  return `${year}-W${pad(week)}`;
}

/** Os 7 dias (segunda a domingo) da semana do dia dado. */
export function weekDays(key: string): string[] {
  const monday = addDays(key, -((noon(key).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Semanas ISO que contêm os dias de `from` até `to` (inclusive), da mais antiga para a mais nova. */
export function weeksBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const w = isoWeek(k);
    if (out[out.length - 1] !== w) out.push(w);
  }
  return out;
}

/** Pode marcar esse dia agora? Hoje e até 2 dias para trás. */
export function canLog(day: string, today: string): boolean {
  return day <= today && day >= addDays(today, -BACKFILL_DAYS);
}

/** Registros de um dia: hábito → valor (minutos ou vezes). */
export type DayLog = Readonly<Record<string, number>>;

/**
 * Tira da semana o registro de hábito apagado e o dia vazio. Assim a semana cifrada fica no
 * máximo com 12 hábitos × 7 dias e cabe no degrau de 4096 B (teste em habit-math.spec).
 */
export function pruneWeek(logs: Readonly<Record<string, DayLog>>, keep: ReadonlySet<string>): Record<string, DayLog> {
  const out: Record<string, DayLog> = {};
  for (const [day, log] of Object.entries(logs)) {
    const kept = Object.fromEntries(Object.entries(log).filter(([id, v]) => keep.has(id) && v > 0));
    if (Object.keys(kept).length) out[day] = kept;
  }
  return out;
}

/** Os 7 bits da dupla numa semana, como texto de 0 e 1 (segunda primeiro). */
export function weekBits(days: readonly string[], did: (day: string) => boolean): string {
  return days.map((d) => (did(d) ? '1' : '0')).join('');
}

export interface PointsInput {
  /** Dia → registros (hábito → valor), só os meus. */
  logs: Readonly<Record<string, DayLog>>;
  /** Dias da semana a somar. */
  days: readonly string[];
  /** Hábito → dias em que a dupla desse hábito também fez. */
  duoDays?: Readonly<Record<string, ReadonlySet<string>>>;
}

/** Pontos da semana: +1 por hábito registrado no dia; +1 se a dupla também fez naquele dia. */
export function weekPoints({ logs, days, duoDays = {} }: PointsInput): number {
  let points = 0;
  for (const day of days) {
    for (const [habit, value] of Object.entries(logs[day] ?? {})) {
      if (!(value > 0)) continue;
      points += 1;
      if (duoDays[habit]?.has(day)) points += 1;
    }
  }
  return points;
}

/** Dias em que os dois fizeram, entre os dias dados. */
export function togetherDays(mine: ReadonlySet<string>, theirs: ReadonlySet<string>, days: Iterable<string>): string[] {
  return [...days].filter((d) => mine.has(d) && theirs.has(d));
}

/**
 * Marco dos "dias juntos": o total até o fim de uma semana fechada. Os bits somem do banco em 35 dias,
 * então cada um guarda o seu marco (cifrado para o par) e os dois ficam com o maior.
 */
export interface Checkpoint {
  /** Última semana já somada (AAAA-Wss). '' = nenhuma. */
  until: string;
  total: number;
}
export const EMPTY_CHECKPOINT: Checkpoint = { until: '', total: 0 };

/** Fica com o marco mais adiantado; no empate de semana, com o maior total. */
export function mergeCheckpoints(a: Checkpoint, b: Checkpoint): Checkpoint {
  if (a.until !== b.until) return a.until > b.until ? a : b;
  return a.total >= b.total ? a : b;
}

/**
 * Total de dias juntos: marco + dias juntos nas semanas depois dele.
 * `together` são os dias (AAAA-MM-DD) em que os dois fizeram e que ainda estão no banco.
 */
export function totalTogether(cp: Checkpoint, together: Iterable<string>): number {
  let n = cp.total;
  for (const d of new Set(together)) if (!cp.until || isoWeek(d) > cp.until) n += 1;
  return n;
}

/**
 * Avança o marco até a semana que já não muda (mais de 2 semanas atrás), pra o total sobreviver ao TTL.
 * Só fecha semanas inteiras: registro atrasado nunca cai numa semana já fechada.
 */
export function advanceCheckpoint(cp: Checkpoint, together: Iterable<string>, today: string): Checkpoint {
  const closeUntil = isoWeek(addDays(today, -14));
  if (cp.until && cp.until >= closeUntil) return cp;
  let total = cp.total;
  for (const d of new Set(together)) {
    const w = isoWeek(d);
    if ((!cp.until || w > cp.until) && w <= closeUntil) total += 1;
  }
  return { until: closeUntil, total };
}
