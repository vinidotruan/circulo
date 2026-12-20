/**
 * Foguinho do mural: dias seguidos em que OS DOIS deixaram algo no mural (recado, foto, emoji ou desenho).
 * Só usa a data de cada recado e quem escreveu, nunca o conteúdo.
 *
 * - Um dia em branco por semana é perdoado: se os dois voltam no dia seguinte, a sequência continua.
 * - Pausa (viagem, doença): os dias pausados não contam nem quebram. Até 7 dias por vez.
 * - Sem culpa: quando apaga, o texto lembra o que vocês já fizeram juntos.
 */

export type FireState =
  /** Os dois já deixaram algo hoje. */
  | 'acesa'
  /** Vale até ontem; hoje ainda está aberto. */
  | 'hoje'
  /** Ontem ficou em branco, mas dá pra continuar hoje (o perdão da semana). */
  | 'retomar'
  | 'pausada'
  /** Já teve sequência e agora descansa. */
  | 'apagada'
  /** Nunca acendeu. */
  | 'nova';

export interface StreakPause {
  /** Início e fim da pausa (ms). */
  from: number;
  until: number;
}

export interface StreakInput {
  /** Quando eu deixei algo no mural com essa pessoa (ms). */
  mine: readonly number[];
  /** Quando a outra pessoa deixou (ms). */
  theirs: readonly number[];
  now: number;
  pause?: StreakPause | null;
}

export interface Streak {
  state: FireState;
  /** Dias seguidos contados (0 quando apagada ou nova). */
  days: number;
  /** A maior sequência que deu pra ver. */
  best: number;
  mineToday: boolean;
  theirsToday: boolean;
  /** Fim da pausa (ms), se está pausada agora. */
  pausedUntil: number | null;
}

/** Pausa mais longa. O mesmo limite (com folga de 1 h) está nas regras do banco. */
export const STREAK_PAUSE_MAX_DAYS = 7;
/** Pausar e retomar gravam o começo e o fim com a hora do servidor, que pode estar uns instantes à frente do relógio
 *  do aparelho: 1 minuto de folga nas duas pontas, senão a tela só muda no minuto seguinte. */
const CLOCK_SLACK_MS = 60_000;
/** Até onde olhar pra trás. Sequência maior que isso aparece com esse teto. */
export const STREAK_LOOKBACK_DAYS = 120;

const pad = (n: number) => String(n).padStart(2, '0');
/** Dia no fuso do aparelho, como texto que ordena certo (AAAA-MM-DD). */
export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** Meio-dia do dia, pra andar de um em um sem tropeçar no horário de verão. */
const noon = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};
const prevDay = (key: string) => {
  const d = new Date(noon(key));
  d.setDate(d.getDate() - 1);
  return dayKey(d.getTime());
};
/** Semana que começa na segunda: o perdão vale uma vez em cada. */
const weekOf = (key: string) => {
  const d = new Date(noon(key));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d.getTime());
};

export function streak({ mine, theirs, now, pause }: StreakInput): Streak {
  const M = new Set(mine.map(dayKey));
  const T = new Set(theirs.map(dayKey));
  const both = (d: string) => M.has(d) && T.has(d);
  const pFrom = pause ? dayKey(pause.from) : null;
  const pUntil = pause ? dayKey(pause.until) : null;
  const paused = (d: string) => !!pFrom && !!pUntil && d >= pFrom && d <= pUntil;
  const keys = [...M, ...T, ...(pFrom ? [pFrom] : [])].sort();
  const first = keys[0] ?? dayKey(now);

  /** Conta pra trás a partir de `start`. Pula dia pausado; perdoa um dia em branco por semana. */
  const chain = (start: string, used = new Set<string>()) => {
    let n = 0;
    for (let d = start; d >= first; ) {
      if (both(d)) { n++; d = prevDay(d); continue; }
      if (paused(d)) { d = prevDay(d); continue; }
      const before = prevDay(d);
      if (n > 0 && !used.has(weekOf(d)) && (both(before) || paused(before))) { used.add(weekOf(d)); d = before; continue; }
      break;
    }
    return { n, used };
  };

  const today = dayKey(now);
  const yesterday = prevDay(today);
  let best = 0;
  for (const d of new Set([...M].filter((k) => T.has(k)))) best = Math.max(best, chain(d).n);
  const base = { best, mineToday: M.has(today), theirsToday: T.has(today), pausedUntil: null };

  // Pausada vem antes: quem pausa depois de postar quer ver a pausa, com o dia de hoje já contado.
  if (pause && now >= pause.from - CLOCK_SLACK_MS && now < pause.until - CLOCK_SLACK_MS) return { ...base, state: 'pausada', days: chain(both(today) ? today : yesterday).n, pausedUntil: pause.until };
  if (both(today)) return { ...base, state: 'acesa', days: chain(today).n };
  const upToYesterday = chain(yesterday);
  if (upToYesterday.n > 0) return { ...base, state: 'hoje', days: upToYesterday.n };
  const beforeGap = chain(prevDay(yesterday));
  if (beforeGap.n > 0 && !beforeGap.used.has(weekOf(yesterday))) return { ...base, state: 'retomar', days: beforeGap.n };
  return { ...base, state: best > 0 ? 'apagada' : 'nova', days: 0 };
}

const dias = (n: number) => (n === 1 ? '1 dia' : `${n} dias`);
/** "1 dia seguido", "3 dias seguidos". */
const seguidos = (n: number) => `${dias(n)} ${n === 1 ? 'seguido' : 'seguidos'}`;
const shortDate = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

/** A frase embaixo do título do mural. Sem culpa: nada de "você perdeu" ou "falta você". */
export function streakLine(s: Streak, name: string): string {
  const who = name || 'A outra pessoa';
  switch (s.state) {
    case 'acesa':
      return s.days === 1 ? 'Primeiro dia com algo dos dois 💜' : `${seguidos(s.days)} com algo dos dois 💜`;
    case 'hoje':
      if (s.theirsToday) return `${who} já passou por aqui hoje 💜 ${seguidos(s.days)} até ontem.`;
      if (s.mineToday) return `Seu recado de hoje já está aqui. ${seguidos(s.days)} até ontem.`;
      return `${seguidos(s.days)} até ontem. Hoje tem espaço pra mais um.`;
    case 'retomar':
      return `Ontem ficou em branco, tudo bem: um recado de cada um hoje mantém a sequência de ${dias(s.days)}.`;
    case 'pausada':
      return `Foguinho pausado até ${shortDate(s.pausedUntil ?? 0)}. ${s.days ? `A sequência de ${dias(s.days)} espera vocês.` : 'Ele espera vocês.'}`;
    case 'apagada':
      return `O foguinho está descansando. Vocês já fizeram ${seguidos(s.best)} 💜 Um recado de cada um no mesmo dia acende de novo.`;
    default:
      return 'Um recado de cada um no mesmo dia acende o foguinho.';
  }
}
