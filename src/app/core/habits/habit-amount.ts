/**
 * Hábito com quantidade (21/12): unidade, meta por dia ou semana e botões de soma.
 * Tudo isso vai dentro do `sealed` do hábito (modelo: Shared/circulo/quantidade/modelo-dados.md).
 * Hábito antigo (min/vezes, sem meta nem botões) continua igual.
 */
import type { DayLog } from './habit-math';

/** Unidades prontas. A pessoa também pode escrever a sua (até 12 letras). */
export const UNIT_PRESETS = ['ml', 'L', 'g', 'kg', 'km', 'min', 'páginas', 'vezes'] as const;
/** Unidades do botão "Quantidade" (min e vezes têm botão próprio). */
export const QUANTITY_UNITS = ['ml', 'L', 'g', 'kg', 'km', 'páginas'] as const;
export const MAX_UNIT = 12;
/** Maior valor de um registro, meta ou botão. Cabe no degrau da semana cifrada (teste em habit-amount.spec). */
export const MAX_AMOUNT = 99_999;
export const MAX_STEPS = 3;

export interface HabitGoal {
  n: number;
  per: 'dia' | 'semana';
}

/** Controle, direção de texto (bidi) e largura zero: nada disso entra na unidade (revisão da Segurança, 21/12). */
// eslint-disable-next-line no-control-regex
export const BAD_UNIT_CHARS = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const BAD_ALL = new RegExp(BAD_UNIT_CHARS.source, 'g');

/** Tira os mesmos caracteres invisíveis de qualquer texto (nome do hábito). */
export function stripInvisible(t: string): string {
  return t.replace(BAD_ALL, '');
}

/** Unidade limpa: sem caractere invisível nem espaço sobrando, até 12 unidades UTF-16 sem cortar emoji. Vazia vira "vezes". */
export function cleanUnit(u: string): string {
  const flat = [...u].filter((c) => !BAD_UNIT_CHARS.test(c)).join('').replace(/\s+/g, ' ').trim();
  let out = '';
  for (const c of flat) {
    if (out.length + c.length > MAX_UNIT) break;
    out += c;
  }
  return out.trim() || 'vezes';
}

/** Valor limpo: de 0 a 99.999, no máximo 2 casas. Texto, NaN e negativo viram 0. */
export function cleanAmount(n: unknown): number {
  const v = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(MAX_AMOUNT, Math.round(v * 100) / 100);
}

/** Lê o que a pessoa digitou ("1,5", "1.250", "2000"). */
export function parseAmount(text: string): number {
  const t = text.trim().replace(/\s/g, '');
  // "1.250" (milhar) vira 1250; "1,5" e "1.5" viram 1,5.
  const normal = /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t.replace(',', '.');
  return cleanAmount(Number(normal));
}

const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
export function formatNumber(n: number): string {
  return fmt.format(n);
}

/** "1.250 ml", "1,5 L", "1 vez", "3 vezes", "10 min", "12 páginas". */
export function formatAmount(n: number, unit: string): string {
  if (unit === 'vezes') return n === 1 ? '1 vez' : `${formatNumber(n)} vezes`;
  if (unit === 'páginas' && n === 1) return '1 página';
  return `${formatNumber(n)} ${unit}`;
}

/** Botões de soma de cada unidade pronta. Unidade escrita: +1 e +5. */
export function defaultSteps(unit: string): number[] {
  switch (unit) {
    case 'ml': return [250, 500];
    case 'L': return [0.25, 0.5];
    case 'g': return [100, 250];
    case 'kg': return [0.1, 0.5];
    case 'km': return [1, 5];
    case 'min': return [5, 15];
    case 'páginas': return [5, 10];
    case 'vezes': return [1];
    default: return [1, 5];
  }
}

/** Meta sugerida ao escolher a unidade (a pessoa muda ou tira). */
export function defaultGoal(unit: string): HabitGoal | undefined {
  switch (unit) {
    case 'ml': return { n: 2000, per: 'dia' };
    case 'L': return { n: 2, per: 'dia' };
    case 'km': return { n: 10, per: 'semana' };
    case 'páginas': return { n: 10, per: 'dia' };
    default: return undefined;
  }
}

/** Botões limpos: até 3, maiores que 0, sem repetir, em ordem. */
export function cleanSteps(steps: readonly unknown[] | undefined): number[] {
  const out = [...new Set((steps ?? []).map(cleanAmount).filter((v) => v > 0))].sort((a, b) => a - b);
  return out.slice(0, MAX_STEPS);
}

export function cleanGoal(g: Partial<HabitGoal> | undefined): HabitGoal | undefined {
  const n = cleanAmount(g?.n);
  if (!n) return undefined;
  return { n, per: g?.per === 'semana' ? 'semana' : 'dia' };
}

export interface Progress {
  done: number;
  goal: number;
  per: 'dia' | 'semana';
  /** De 0 a 1 (para a barra e o anel). */
  ratio: number;
  met: boolean;
}

/** Progresso da meta: soma do dia (meta por dia) ou da semana (meta por semana). Sem meta: undefined. */
export function progressOf(
  habit: { id: string; goal?: HabitGoal },
  today: string,
  week: readonly string[],
  logsOf: (day: string) => DayLog,
): Progress | undefined {
  const g = habit.goal;
  if (!g || !(g.n > 0)) return undefined;
  const days = g.per === 'dia' ? [today] : week.filter((d) => d <= today);
  const done = cleanAmount(days.reduce((s, d) => s + (logsOf(d)[habit.id] ?? 0), 0));
  return { done, goal: g.n, per: g.per, ratio: Math.min(1, done / g.n), met: done >= g.n };
}

/** Soma um valor ao do dia, dentro dos limites. */
export function addAmount(current: number, add: number): number {
  return cleanAmount(Math.max(0, current + add));
}
