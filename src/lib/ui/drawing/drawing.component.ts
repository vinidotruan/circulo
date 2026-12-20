import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { drawInTimings, DRAWING_INKS, DRAWING_PAPER, DRAWING_WIDTHS, parseDrawing, shakyPaths, strokePath } from './drawing';
import { shakyFrame } from './shaky-frame';

/** Mostra um desenho pronto no papel dele, sempre claro. Ocupa a largura que tiver. */
@Component({
  selector: 'mm-drawing',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.background]': 'paper' },
  template: `
    <svg viewBox="0 0 1000 1000" role="img" [attr.aria-label]="label()" [class.in]="drawIn()">
      @for (s of strokes(); track $index) {
        <path
          [attr.d]="s.d[s.d.length > 1 ? frame() : 0]"
          [attr.stroke]="s.color"
          [attr.stroke-width]="s.size"
          [attr.pathLength]="drawIn() ? 1 : null"
          [style.--d]="s.delay + 'ms'"
          [style.--t]="s.dur + 'ms'"
        />
      }
    </svg>
  `,
  styles: `
    :host { display: block; aspect-ratio: 1; border-radius: var(--mm-radius-sm); border: var(--mm-border-width) solid var(--mm-border); overflow: hidden; }
    svg { display: block; width: 100%; height: 100%; fill: none; stroke-linecap: round; stroke-linejoin: round; }
    /* Desenho que se desenha: cada traço nasce do começo ao fim, um depois do outro. Com menos movimento,
       a regra global tira a animação e o traço fica inteiro (o tracejado de tamanho 1 cobre a linha toda). */
    .in path { stroke-dasharray: 1; animation: mm-draw-in var(--t) cubic-bezier(0.4, 0, 0.2, 1) var(--d) both; }
    @keyframes mm-draw-in { 0% { stroke-dashoffset: 1; opacity: 0; } 1% { opacity: 1; } 100% { stroke-dashoffset: 0; } }
  `,
})
export class DrawingComponent {
  readonly value = input.required<string>();
  readonly label = input('Desenho');
  /** Desenho que a pessoa recebeu: na primeira vez que ela vê, ele se desenha traço por traço. */
  readonly draw = input(false);
  protected readonly drawIn = computed(() => this.draw() && firstView(this.value()));
  protected readonly paper = DRAWING_PAPER;
  /** `d` tem uma linha no traço normal e as versões que se alternam no tremidinho. */
  protected readonly strokes = computed(() =>
    {
      const strokes = parseDrawing(this.value()) ?? [];
      const times = drawInTimings(strokes);
      return strokes.map((s, i) => {
        const size = DRAWING_WIDTHS[s.width].size;
        return { d: s.shaky ? shakyPaths(s.points, size) : [strokePath(s.points)], color: DRAWING_INKS[s.ink].color, size, ...times[i] };
      });
    },
  );
  private readonly shaky = computed(() => this.strokes().some((s) => s.d.length > 1));
  protected readonly frame = shakyFrame(this.shaky);
}

const SEEN_KEY = 'mm-drawings-seen';
const SEEN_MAX = 60;

/** Marca o desenho como visto e diz se era a primeira vez. Guarda só uma impressão curta de cada um, nunca o desenho. */
export function firstView(value: string): boolean {
  let h = 5381;
  for (let i = 0; i < value.length; i++) h = (Math.imul(h, 33) ^ value.charCodeAt(i)) >>> 0;
  const id = `${h.toString(36)}.${value.length}`;
  try {
    const seen: string[] = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    if (seen.includes(id)) return false;
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, id].slice(-SEEN_MAX)));
    return true;
  } catch {
    // Sem onde guardar (navegação privada): melhor aparecer pronto do que se desenhar toda vez.
    return false;
  }
}
