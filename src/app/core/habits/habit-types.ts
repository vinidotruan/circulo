/**
 * Aba Hábitos: o que vai cifrado em cada documento. Modelo revisado pela Segurança:
 * Shared/noite-2026-12-19/circulo/dev/modelo-dados.md. No banco só ficam `sealed`, `v` e `updatedAt`.
 */
import type * as FS from 'firebase/firestore';
import type { PairKind, VaultKind } from '../e2e/e2e';
import { addDays, Checkpoint, DayLog, isoWeek, WEEKS_KEPT } from './habit-math';
import type { HabitGoal } from './habit-amount';

/**
 * O que a aba pega emprestado do FirestoreBackend: banco e cifra, sem chamar a libsodium direto.
 * `sealFor` recusa (erro) quando a chave da outra pessoa mudou ou não foi conferida.
 */
export interface HabitsAccess {
  uid: string;
  db: FS.Firestore;
  sdk: typeof FS;
  sealMine(kind: VaultKind, path: string, value: unknown): string;
  openMine<T>(kind: VaultKind, path: string, sealed: unknown): T | undefined;
  sealFor(other: string, kind: PairKind, path: string, value: unknown): string;
  openFrom<T>(other: string, kind: PairKind, path: string, author: string, sealed: string): T | undefined;
  track<T>(work: Promise<T>): Promise<T>;
}

/** 'min', 'vezes', uma das prontas (ml, L, g, kg, km, páginas) ou a escrita pela pessoa (até 12 letras). */
export type HabitUnit = string;

/** users/{uid}/habits/{id}: só eu leio. */
export interface Habit {
  id: string;
  emoji: string;
  /** Até 24 letras. */
  name: string;
  unit: HabitUnit;
  /** Valor de costume: o atalho do registro (minutos ou vezes). */
  usual: number;
  /** Meta opcional por dia ou semana (21/12). Não vai para a dupla. */
  goal?: HabitGoal;
  /** Botões de soma, até 3 (ex.: +250 e +500 ml). Sem eles: o jeito antigo (Feito / +1). */
  steps?: number[];
  createdAt: string;
  /** Feito em dupla com uma conexão. */
  duo?: { with: string; duoId: string };
}

/** users/{uid}/habitWeeks/{AAAA-Wss}: meus registros da semana (dia → hábito → valor). */
export interface HabitWeek {
  logs: Record<string, DayLog>;
}

export type DuoState = 'pedido' | 'aceito' | 'recusado';

/** Uma linha de connections/{id}/habitAsk/{uid}: o que eu digo à outra pessoa sobre cada dupla. */
export interface DuoEntry {
  duoId: string;
  emoji: string;
  name: string;
  /** Só 'min' ou 'vezes' (o app antigo recusa outra coisa). A unidade de quantidade vai em `u`. */
  unit: 'min' | 'vezes';
  /** Unidade de quantidade (ml, kg, a escrita...). Sem meta: a meta não vai para a dupla. */
  u?: string;
  /** Dia (AAAA-MM-DD) em que a dupla começou. */
  since: string;
  state: DuoState;
  /** Marco dos "dias juntos" (ver habit-math). */
  mark?: Checkpoint;
}

/** connections/{id}/habitDays/{uid}_{AAAA-Wss}: duoId → 7 bits (segunda primeiro). */
export type HabitDays = Record<string, string>;

/** Os documentos meus que a dupla tem numa conexão: o pedido e as semanas que ainda podem estar no banco. */
export function myDuoPaths(connId: string, uid: string, today: string): string[] {
  return [`connections/${connId}/habitAsk/${uid}`, ...recentWeeks(today).flatMap((w) => [
    `connections/${connId}/habitDays/${uid}_${w}`,
    `connections/${connId}/points/${uid}_${w}`,
  ])];
}

/** As semanas que ainda podem existir no banco (TTL de 35 dias, mais uma de folga), da mais nova pra mais antiga. */
export function recentWeeks(today: string, count = WEEKS_KEPT + 1): string[] {
  return Array.from({ length: count }, (_, i) => isoWeek(addDays(today, -7 * i)));
}

/**
 * Quantas linhas cabem no pedido de dupla (degrau de 2048 B) no pior caso: nome de 24 emojis + unidade de 12 + marco.
 * Conta também as recusadas (revisão da Segurança, 21/12); teste em habit-amount.spec.
 */
export const MAX_ASK_ENTRIES = 6;

/**
 * Cabe mais uma linha na lista? Abre espaço tirando as recusadas mais antigas (a outra pessoa já viu o "agora não").
 * Devolve a lista com espaço, ou null se só tem duplas valendo.
 */
export function roomForOneMore(list: readonly DuoEntry[]): DuoEntry[] | null {
  const out = [...list];
  while (out.length >= MAX_ASK_ENTRIES) {
    const i = out.findIndex((e) => e.state === 'recusado');
    if (i < 0) return null;
    out.splice(i, 1);
  }
  return out;
}

/** Id ao acaso de 22 letras (128 bits), no formato que a regra aceita. */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
