/**
 * Desenho em traços, num texto só: `1;10,500,330,480,230;42,425,375`.
 * O primeiro número é a versão. Cada traço começa com a tinta (0 a 5) e a espessura (0 a 2), e segue com
 * os pontos (x, y, x, y…) num quadrado de 1000 por 1000. Não é imagem: fica pequeno, cabe no mesmo lugar
 * da foto do recado e o widget consegue redesenhar numa cor só.
 * Traço tremidinho: o primeiro ponto vem repetido (`1;10,500,330,500,330,480,230`). O papel nunca grava dois
 * pontos iguais seguidos, e pra quem não conhece a marca (versão antiga do app, widget) a linha é a normal.
 */
export interface DrawingStroke {
  /** Tinta, pela posição em DRAWING_INKS. */
  ink: number;
  /** Espessura, pela posição em DRAWING_WIDTHS. */
  width: number;
  points: readonly number[];
  /** Pincel tremidinho: a linha treme sem parar, pra quem faz e pra quem recebe. */
  shaky?: true;
}

/** Papel e tintas não mudam com o tema: quem manda e quem recebe veem o mesmo desenho. */
export const DRAWING_PAPER = '#FFFDF8';
export const DRAWING_INKS = [
  { name: 'Grafite', color: '#3D3A4E' },
  { name: 'Vermelho', color: '#D64545' },
  { name: 'Laranja', color: '#C27400' },
  { name: 'Verde', color: '#2E8B57' },
  { name: 'Azul', color: '#2F6FDB' },
  { name: 'Rosa', color: '#C2409A' },
] as const;
export const DRAWING_WIDTHS = [
  { name: 'fino', size: 12 },
  { name: 'médio', size: 26 },
  { name: 'grosso', size: 48 },
] as const;
export const DRAWING_SIDE = 1000;
/** O mesmo limite da foto do recado. */
export const DRAWING_MAX_CHARS = 32_000;
/** Distância mínima entre dois pontos: menos que isto o olho não vê, e o desenho só fica mais pesado. */
export const DRAWING_STEP = 10;

const FORMAT = /^1(?:;[0-5][0-2](?:,\d{1,4},\d{1,4})+)+$/;

export const encodeDrawing = (strokes: readonly DrawingStroke[]): string =>
  strokes.length ? ['1', ...strokes.map((s) => [`${s.ink}${s.width}`, ...(s.shaky ? s.points.slice(0, 2) : []), ...s.points].join(','))].join(';') : '';

/** Os traços, ou null se não for um desenho: vem de outra pessoa, então nada fora do formato passa. */
export function parseDrawing(value: unknown): DrawingStroke[] | null {
  if (typeof value !== 'string' || value.length > DRAWING_MAX_CHARS || !FORMAT.test(value)) return null;
  const strokes = value.split(';').slice(1).map((part): DrawingStroke => {
    const [head, ...rest] = part.split(',');
    const points = rest.map(Number);
    const shaky = points.length > 2 && points[0] === points[2] && points[1] === points[3];
    return { ink: +head[0], width: +head[1], points: shaky ? points.slice(2) : points, ...(shaky ? { shaky } : {}) };
  });
  return strokes.every((s) => s.points.every((n) => n <= DRAWING_SIDE)) ? strokes : null;
}

export const isDrawing = (value: unknown): value is string => parseDrawing(value) !== null;

/** Passa pelo meio de cada par de pontos: a linha sai redonda. Os widgets do Android e do iPhone fazem a mesma conta. */
export function strokePath(p: readonly number[]): string {
  let d = `M${p[0]} ${p[1]}`;
  let [x, y] = p;
  for (let i = 2; i + 1 < p.length; i += 2) {
    d += `Q${x} ${y} ${(x + p[i]) / 2} ${(y + p[i + 1]) / 2}`;
    [x, y] = [p[i], p[i + 1]];
  }
  // Um ponto só também aparece: a ponta redonda desenha a bolinha.
  return `${d}L${x} ${y + 0.01}`;
}

/** Quantas versões da mesma linha se alternam no tremidinho, e quanto tempo cada uma fica (7 trocas por segundo). */
export const SHAKY_FRAMES = 3;
export const SHAKY_MS = 140;
/** A cada quantos pontos do papel a linha muda de rumo. Menor que isto vira chiado, e não mão tremida. */
const SHAKY_WAVE = 45;

/** Sorteio que dá sempre o mesmo número, de -1 a 1: todo mundo vê o mesmo tremido. */
function noise(seed: number, n: number): number {
  let h = Math.imul(seed ^ Math.imul(n + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x7fffffff - 1;
}

/** As versões da linha tremida. `size` é a espessura: traço grosso precisa balançar mais pra aparecer. */
export function shakyPaths(p: readonly number[], size: number): string[] {
  const reach = 5 + size / 10;
  return Array.from({ length: SHAKY_FRAMES }, (_, frame) => {
    const seed = p[0] * 1009 + p[1] * 13 + frame * 7919;
    // O desvio muda aos poucos ao longo da linha, então ela continua redonda.
    const shift = (along: number, axis: number) => {
      const knot = Math.floor(along / SHAKY_WAVE), t = along / SHAKY_WAVE - knot;
      const a = noise(seed, knot * 2 + axis), b = noise(seed, knot * 2 + 2 + axis);
      return (a + (b - a) * t) * reach;
    };
    const out: number[] = [];
    let along = 0;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const fromX = p[Math.max(0, i - 2)], fromY = p[Math.max(1, i - 1)];
      const gap = Math.hypot(p[i] - fromX, p[i + 1] - fromY);
      // Traço rápido tem pontos longe um do outro: sem pontos no meio, a reta só andaria de lugar.
      const parts = Math.max(1, Math.ceil(gap / SHAKY_WAVE));
      for (let k = 1; k <= parts; k++) {
        const at = along + (gap * k) / parts;
        out.push(Math.round(fromX + ((p[i] - fromX) * k) / parts + shift(at, 0)), Math.round(fromY + ((p[i + 1] - fromY) * k) / parts + shift(at, 1)));
      }
      along += gap;
    }
    return strokePath(out);
  });
}

/** Desenho que se desenha: no máximo 1,5 s no total, traço por traço, cada um pelo tamanho dele. */
export const DRAW_IN_MAX_MS = 1500;
const DRAW_IN_MIN_MS = 500;
/** Quanto tempo leva cada ponto do papel percorrido (um coração do tamanho do papel dá uns 0,9 s). */
const DRAW_IN_MS_PER_UNIT = 0.35;

/** Começo e duração de cada traço, em ms. Traço curtinho (um ponto) ganha pelo menos 40 ms para não piscar. */
export function drawInTimings(strokes: readonly DrawingStroke[]): { delay: number; dur: number }[] {
  const lengths = strokes.map((s) => {
    let len = 0;
    for (let i = 2; i + 1 < s.points.length; i += 2) len += Math.hypot(s.points[i] - s.points[i - 2], s.points[i + 1] - s.points[i - 1]);
    return len;
  });
  const total = lengths.reduce((a, b) => a + b, 0);
  const minDur = 40;
  const budget = Math.min(DRAW_IN_MAX_MS, Math.max(DRAW_IN_MIN_MS, total * DRAW_IN_MS_PER_UNIT));
  // Os 40 ms de cada traço saem do mesmo orçamento: o total nunca passa do limite.
  const spare = Math.max(0, budget - minDur * strokes.length);
  const scale = strokes.length * minDur > budget ? budget / (strokes.length * minDur) : 1;
  let at = 0;
  return lengths.map((len) => {
    const dur = (minDur + (total ? (spare * len) / total : spare / strokes.length)) * scale;
    const out = { delay: Math.round(at), dur: Math.round(dur) };
    at += dur;
    return out;
  });
}
