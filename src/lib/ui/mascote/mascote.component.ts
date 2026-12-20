import { afterNextRender, ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, untracked } from '@angular/core';

/**
 * Estados do mascote do Círculo (Design, identidade 20/12):
 * hoje (anel aberto), acesa (anel fechado), comemora (tudo feito hoje), espera (arco curto girando, carregando).
 */
export type MascoteState = 'hoje' | 'acesa' | 'comemora' | 'espera';

/** Curvas do app (--mm-ease e --mm-spring), repetidas aqui porque Web Animations não lê variável CSS. */
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const SPRING = 'linear(0, 0.38 10%, 0.79 22%, 1.04 36%, 1.09 45%, 1.06 58%, 1.01 72%, 1)';
const RING: Record<MascoteState, string> = { hoje: '78 22', espera: '30 70', acesa: '100 0', comemora: '100 0' };
const FACE: Record<MascoteState, 'hoje' | 'acesa' | 'comemora'> = { hoje: 'hoje', espera: 'hoje', acesa: 'acesa', comemora: 'comemora' };

/**
 * O mascote do Círculo: o rosto redondo, o mesmo da landing. SVG inline, cores por --circ-* (_circulo.scss).
 * Decorativo: a fala ao lado é que diz o estado. As animações seguem a tabela da seção 4 de identidade/LEIA.md:
 * o template já mostra o estado final e as animações vão do estado antigo para ele (fill: backwards), então
 * desfazer ou trocar de novo no meio nunca deixa o desenho preso num quadro velho.
 */
@Component({
  selector: 'mm-mascote',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--size.px]': 'size()', 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 48 48" [attr.width]="size()" [attr.height]="size()" focusable="false" [class.gira]="state() === 'espera'">
      <circle cx="24" cy="24" r="20.5" fill="none" stroke-width="5" style="stroke:var(--circ-track)" />
      <circle class="anel" cx="24" cy="24" r="20.5" fill="none" stroke-width="5" stroke-linecap="round" pathLength="100"
        transform="rotate(-48 24 24)" style="stroke:var(--circ-ring)" [style.stroke-dasharray]="ring()" />
      <circle cx="24" cy="24" r="17.5" style="fill:var(--circ-face)" />
      <g class="rosto-hoje" [style.opacity]="face() === 'hoje' ? 1 : 0">
        <g class="circ-olhos">
          <ellipse cx="18" cy="21.5" rx="2.4" ry="3" style="fill:var(--circ-ink)" /><ellipse cx="30" cy="21.5" rx="2.4" ry="3" style="fill:var(--circ-ink)" />
          <circle cx="18.8" cy="20.4" r=".9" style="fill:var(--circ-face)" /><circle cx="30.8" cy="20.4" r=".9" style="fill:var(--circ-face)" />
        </g>
        <path d="M20.6 29.2q3.4 2.4 6.8 0" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--circ-ink)" />
      </g>
      <g class="rosto-feliz" [style.opacity]="face() === 'hoje' ? 0 : 1">
        <circle cx="14.6" cy="27" r="2.4" style="fill:var(--circ-blush)" /><circle cx="33.4" cy="27" r="2.4" style="fill:var(--circ-blush)" />
        <path d="M15.4 22.4q2.6-3.2 5.2 0M27.4 22.4q2.6-3.2 5.2 0" fill="none" stroke-width="2.2" stroke-linecap="round" style="stroke:var(--circ-ink)" />
        <path class="boca-acesa" [style.opacity]="face() === 'comemora' ? 0 : 1" d="M19.4 28.2q4.6 4.6 9.2 0" fill="none" stroke-width="2.2" stroke-linecap="round" style="stroke:var(--circ-ink)" />
        <path class="boca-comemora" [style.opacity]="face() === 'comemora' ? 1 : 0" d="M19 27.4h10q0 5.4-5 5.4t-5-5.4Z" style="fill:var(--circ-ink)" />
      </g>
      <g class="brilhos" style="fill:var(--circ-ring)">
        <path d="M-2-6q.7 3.3 4 4-3.3.7-4 4-.7-3.3-4-4 3.3-.7 4-4Z" /><path d="M50-4q.9 4.1 5 5-4.1.9-5 5-.9-4.1-5-5 4.1-.9 5-5Z" />
        <path d="M52 40q.6 2.4 3 3-2.4.6-3 3-.6-2.4-3-3 2.4-.6 3-3Z" /><path d="M-3 41q.8 3.2 4 4-3.2.8-4 4-.8-3.2-4-4 3.2-.8 4-4Z" />
      </g>
      <g class="faiscas" style="fill:var(--circ-ring)">
        @for (r of sparks; track $index) { <circle cx="24" cy="24" [attr.r]="r" /> }
      </g>
    </svg>
  `,
  styles: `
    :host { display: inline-flex; flex: none; inline-size: var(--size); block-size: var(--size); }
    svg { display: block; overflow: visible; }
    .brilhos path, .faiscas circle { opacity: 0; transform-box: fill-box; transform-origin: center; }
    .gira .anel { transform-box: view-box; transform-origin: 24px 24px; animation: mm-masc-gira 1.2s linear infinite; }
    @keyframes mm-masc-gira { from { transform: rotate(-48deg); } to { transform: rotate(312deg); } }
    /* Balança uma vez ao abrir a tela e para (nada se move sozinho por mais de 5 s). */
    :host(.balanca) svg { transform-origin: 50% 90%; animation: mm-masc-balanca 3.4s var(--mm-ease) 1; }
    @keyframes mm-masc-balanca { 0%, 100% { transform: none; } 12% { transform: rotate(-5deg); } 28% { transform: rotate(4deg); } 44% { transform: rotate(-2deg); } 58% { transform: none; } }
  `,
})
export class MascoteComponent {
  readonly state = input<MascoteState>('hoje');
  readonly size = input(48);
  /** Sobe a cada "Feito" que não troca o estado (já estava aceso): o mascote pula e solta faíscas. */
  readonly pulse = input(0);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly sparks = [3, 2, 3, 2, 3, 2];
  protected readonly ring = () => RING[this.state()];
  protected readonly face = () => FACE[this.state()];
  private prev: MascoteState | null = null;
  private prevPulse = 0;
  private running: Animation[] = [];

  constructor() {
    afterNextRender(() => {
      if (!reduced() && this.state() !== 'espera') this.host.classList.add('balanca');
    });
    effect(() => {
      const state = this.state();
      const pulse = this.pulse();
      untracked(() => {
        const prev = this.prev;
        const pulsed = prev !== null && pulse !== this.prevPulse;
        this.prev = state;
        this.prevPulse = pulse;
        if (prev === null || typeof Element.prototype.animate !== 'function') return;
        // Espera o template aplicar o estado novo: as animações vão do antigo para ele.
        setTimeout(() => this.react(prev, state, pulsed));
      });
    });
  }

  private react(from: MascoteState, to: MascoteState, pulsed: boolean): void {
    if (from === to && !pulsed) return;
    const q = (s: string) => this.host.querySelector(s);
    const all = (s: string) => Array.from(this.host.querySelectorAll(s));
    const closing = FACE[from] === 'hoje' && FACE[to] !== 'hoje';
    this.stop();

    if (reduced()) {
      // Só opacidade, 150 ms: o anel troca seco junto com o esmaecer.
      if (FACE[from] !== FACE[to]) this.play(q('svg'), { opacity: [0.4, 1] }, 150, 0, 'linear');
      return;
    }
    const svg = q('svg');
    if (closing) {
      this.play(q('.anel'), { strokeDasharray: [RING[from], RING[to]] }, 360, 120);
      this.play(q('.rosto-hoje'), [{ opacity: 1 }, { opacity: 1, offset: 0.81 }, { opacity: 0 }], 420, 0, 'linear');
      this.play(q('.rosto-feliz'), [{ opacity: 0 }, { opacity: 0, offset: 0.81 }, { opacity: 1 }], 520, 0, 'linear');
    }
    if (closing || (pulsed && from === to && FACE[to] !== 'hoje')) {
      this.play(svg, { transform: ['translateY(0)', 'translateY(-6px)', 'translateY(0)'] }, 300, closing ? 420 : 120);
      all('.faiscas circle').forEach((f, i) => {
        const a = ((i * 60 - 90) * Math.PI) / 180;
        const d = i % 2 ? 26 : 32;
        this.play(f, { opacity: [1, 1, 0], transform: ['translate(0,0) scale(0.4)', `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(1)`] }, 480, closing ? 240 : 0);
      });
    }
    if (to === 'comemora' && from !== 'comemora') {
      // Tudo feito hoje: depois da celebração do cartão, pula 1,12× com a mola e os 4 brilhos piscam uma vez.
      const after = closing ? 720 : 300;
      this.play(q('.boca-comemora'), [{ opacity: 0 }, { opacity: 0, offset: 0.99 }, { opacity: 1 }], after, 0, 'linear');
      this.play(q('.boca-acesa'), [{ opacity: 1 }, { opacity: 1, offset: 0.99 }, { opacity: 0 }], after, 0, 'linear');
      this.play(svg, { transform: ['scale(1)', 'scale(1.12)', 'scale(1)'] }, 480, after, SPRING);
      all('.brilhos path').forEach((b, i) =>
        this.play(b, { opacity: [0, 1, 0], transform: ['scale(0)', 'scale(1)', 'scale(0.6)'] }, 600, after + i * 60),
      );
    }
    if (!closing && FACE[from] !== FACE[to] && to !== 'comemora') {
      // Desfazer ou voltar: só troca de volta, sem festa.
      this.play(q('.anel'), { strokeDasharray: [RING[from], RING[to]] }, 160);
      this.play(svg, { opacity: [0.6, 1] }, 160);
    }
  }

  private play(el: Element | null, frames: Keyframe[] | PropertyIndexedKeyframes, ms: number, delay = 0, easing = EASE): void {
    if (el) this.running.push(el.animate(frames, { duration: ms, delay, easing, fill: 'backwards' }));
  }

  private stop(): void {
    this.running.forEach((a) => a.cancel());
    this.running = [];
  }
}

function reduced(): boolean {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
