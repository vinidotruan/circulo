import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { FireState } from './foguinho';

/** Rosto do foguinho em cada estado: feliz aceso, olhando em volta esperando, dormindo pausado ou apagado. */
const MOUTH: Record<FireState | 'acendeu', string> = {
  acesa: 'M27 46q5 5 10 0',
  acendeu: 'M27 46q5 5 10 0',
  hoje: 'M28 47q4 3 8 0',
  retomar: 'M28 47q4 3 8 0',
  pausada: 'M28 48q4 2 8 0',
  apagada: 'M28 48q4 2 8 0',
  nova: 'M28 48q4 2 8 0',
};
const ASLEEP = new Set<FireState>(['pausada', 'apagada', 'nova']);
const LIT_MS = 700;

/**
 * O foguinho com olhos (mascote do mural). Só desenha: a conta dos dias fica em `streak()`.
 * Treme de leve aceso, olha em volta esperando o dia de hoje, dorme pausado ou apagado. Movimento reduzido: parado.
 */
@Component({
  selector: 'mm-foguinho',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [class]="'chama ' + look()" [attr.width]="size()" [attr.height]="size()" viewBox="0 0 64 64" aria-hidden="true">
      <path class="f1" d="M32 4c4 12 18 18 18 34a18 18 0 0 1-36 0c0-9 5-14 8-18 1 6 4 9 7 9-2-9-1-17 3-25z" />
      <path class="f2" d="M32 22c4 7 13 11 13 22a13 13 0 0 1-26 0c0-6 3-9 6-12 1 3 3 5 5 5-1-6 0-11 2-15z" />
      @if (asleep()) {
        <path class="fechado" d="M21 38q4 3 8 0M35 38q4 3 8 0" />
      } @else {
        <g class="olhos">
          <ellipse class="esc" cx="25" cy="37" rx="4.6" ry="5.4" /><ellipse class="esc" cx="39" cy="37" rx="4.6" ry="5.4" />
          <g class="pup"><circle cx="25" cy="38" r="2.5" /><circle cx="39" cy="38" r="2.5" /></g>
        </g>
      }
      <path class="bc" [attr.d]="mouth()" />
    </svg>
  `,
  styles: `
    :host { display: inline-flex; flex: none; }
    .chama { transform-origin: 50% 90%; overflow: visible; }
    .f1 { fill: var(--mm-fogo-1, #fab387); }
    .f2 { fill: var(--mm-fogo-2, #f9e2af); }
    .esc { fill: #fff; }
    .pup { fill: #2b2135; }
    .bc, .fechado { fill: none; stroke: #2b2135; stroke-width: 2.4; stroke-linecap: round; }
    .olhos { transform-origin: 32px 37px; animation: pisca 4s infinite; }
    .acesa, .hoje, .retomar { animation: treme 1.4s ease-in-out infinite; }
    .acesa .pup, .acendeu .pup { animation: olha 5s ease-in-out infinite; }
    .hoje .pup, .retomar .pup { animation: procura 3s ease-in-out infinite; }
    .pausada path.f1, .pausada path.f2, .apagada path.f1, .apagada path.f2, .nova path.f1, .nova path.f2 { fill: var(--mm-text-muted); opacity: 0.5; }
    .pausada .bc, .pausada .fechado, .apagada .bc, .apagada .fechado, .nova .bc, .nova .fechado { stroke: var(--mm-surface); }
    .acendeu { animation: acende ${LIT_MS}ms var(--mm-ease), treme 1.4s ease-in-out ${LIT_MS}ms infinite; }
    @keyframes treme { 0%, 100% { transform: scale(1, 1) rotate(0); } 33% { transform: scale(0.94, 1.06) rotate(-3deg); } 66% { transform: scale(1.04, 0.96) rotate(3deg); } }
    @keyframes pisca { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
    @keyframes olha { 0%, 30% { transform: translate(0, 0); } 40%, 60% { transform: translate(1.6px, 0.4px); } 70%, 90% { transform: translate(-1.6px, 0.4px); } }
    @keyframes procura { 0%, 100% { transform: translate(-1.4px, -1.2px); } 50% { transform: translate(1.4px, -1.2px); } }
    @keyframes acende { 0% { transform: scale(0.3); } 60% { transform: scale(1.35); } 100% { transform: scale(1); } }
    @media (prefers-reduced-motion: reduce) { .chama, .chama * { animation: none !important; } }
  `,
})
export class FoguinhoComponent {
  readonly state = input<FireState>('nova');
  readonly size = input(28);
  /** Acabou de acender (passou de outro estado pra acesa enquanto a tela estava aberta). */
  private readonly lit = signal(false);
  protected readonly look = computed(() => (this.lit() ? 'acendeu' : this.state()));
  protected readonly asleep = computed(() => ASLEEP.has(this.state()));
  protected readonly mouth = computed(() => MOUTH[this.look()]);

  constructor() {
    let before: FireState | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
    effect(() => {
      const now = this.state();
      if (before !== null && before !== 'acesa' && now === 'acesa') {
        untracked(() => this.lit.set(true));
        clearTimeout(timer);
        timer = setTimeout(() => this.lit.set(false), LIT_MS + 100);
      }
      before = now;
    });
  }
}
