import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/** Quanto puxar (já com a resistência) para soltar e recarregar. É também onde o ponteiro chega no "alegre". */
export const PULL_TRIGGER = 80;
/** Onde o medidor fica parado enquanto recarrega. */
const PULL_HOLD = 92;
/** Mais que isso o medidor não desce, por mais que o dedo desça. */
const PULL_MAX = 140;
/** Quanto esperar a resposta antes de desistir e avisar com calma. */
export const PULL_TIMEOUT_MS = 8000;
/** Depois de chegar, o ponteiro para no "alegre" por este tempo antes de o medidor sair. */
const SETTLE_MS = 320;
/** Saída mais curta que a entrada (docs/design.md, Movimento). */
const LEAVE_MS = 180;
/** Recarregando: quanto leva a ida do 😢 ao 😊 (e a volta leva o mesmo). */
const SWING_MS = 900;
/** Chegou: quanto leva para terminar o caminho até o 😊. */
const ARRIVE_MS = 240;

/**
 * Onde o toque nunca vira "puxar": desenho, barrinhas, campos de texto e o que o próprio componente
 * pedir com `data-no-pull`. Quem rola para o lado (novidades) sai sozinho: o gesto só conta se começar
 * mais para baixo do que para o lado.
 */
const NO_PULL = '.paper, input, textarea, select, [contenteditable], [role="slider"], mm-want-slider, mm-drawing-pad, [data-no-pull]';

/** Os seis humores na ordem do medidor da abertura (src/index.html), da esquerda para a direita. */
const DIAL = [
  { mood: 'choroso', emoji: '😢', angle: -62.5 },
  { mood: 'cansado', emoji: '😴', angle: -37.5 },
  { mood: 'irritado', emoji: '😠', angle: -12.5 },
  { mood: 'alegre', emoji: '😊', angle: 12.5 },
  { mood: 'carente', emoji: '🥺', angle: 37.5 },
  { mood: 'animado', emoji: '🤩', angle: 62.5 },
] as const;
const START_ANGLE = DIAL[0].angle;
const HAPPY_INDEX = 3;
const HAPPY_ANGLE = DIAL[HAPPY_INDEX].angle;

type PullState = 'idle' | 'pull' | 'refreshing' | 'done' | 'leaving';

/** Resistência: no começo segue o dedo pela metade; passou do ponto, fica cada vez mais duro. */
export function resist(dy: number): number {
  const d = Math.max(0, dy) * 0.55;
  const past = d <= PULL_TRIGGER ? d : PULL_TRIGGER + (d - PULL_TRIGGER) * 0.35;
  return Math.min(PULL_MAX, past);
}

/** Ângulo do ponteiro para quanto já puxou: sai do "choroso" e chega no "alegre" no ponto de soltar. */
export function pullAngle(dist: number): number {
  const p = Math.min(1, dist / PULL_TRIGGER);
  return START_ANGLE + (HAPPY_ANGLE - START_ANGLE) * p;
}

/** 0 triste, 1 feliz: quanto o rosto já sorri para quanto já puxou. Feliz no ponto de soltar. */
export function pullMood(dist: number): number {
  return Math.max(0, Math.min(1, dist / PULL_TRIGGER));
}

/**
 * O rosto para o humor `p` (0 triste, 1 feliz): a boca vira de cabeça para baixo, os olhos caem um pouco
 * e a lagriminha só aparece no começo (some antes da metade).
 */
export function face(p: number): { mouth: string; eye: number; tear: number } {
  const k = Math.max(0, Math.min(1, p));
  const corner = +(88 - 6 * k).toFixed(2);
  return {
    mouth: `M38 ${corner}Q64 ${+(60 + 52 * k).toFixed(2)} 90 ${corner}`,
    eye: +(7.1 - 1.6 * (1 - k)).toFixed(2),
    tear: +Math.max(0, 1 - 2.2 * k).toFixed(3),
  };
}

/** Quanto do anel em volta do rosto está cheio (0 a 100): enche puxando e fecha no ponto de soltar. */
export function ringFill(dist: number): number {
  return +(pullMood(dist) * 100).toFixed(1);
}

/** Vai e volta, devagar nas pontas: 0 → 1 → 0 a cada 2 `SWING_MS`. */
function swing(ms: number): number {
  const k = (ms / SWING_MS) % 2;
  const t = k < 1 ? k : 2 - k;
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** A carinha mais perto do ponteiro acende, como na abertura. */
export function litIndex(angle: number): number {
  let best = 0;
  DIAL.forEach((d, i) => { if (Math.abs(d.angle - angle) < Math.abs(DIAL[best].angle - angle)) best = i; });
  return best;
}

/** Recarrega com prazo: passou de `ms` sem resposta, conta como falha. */
export function withTimeout(task: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    task.then(
      () => { clearTimeout(timer); resolve(); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/**
 * Puxar para recarregar, com o medidor da abertura como indicador.
 *
 * - Só arma com a página no topo e o toque fora de desenho, barrinha e campo (ver NO_PULL).
 * - Puxando, o ponteiro anda do "choroso" ao "alegre", a carinha embaixo dele acende, o rosto sai de triste
 *   (boca para baixo e lagriminha) para sorrindo e o anel em volta enche. No "alegre", soltar recarrega.
 * - Recarregando, ponteiro e rosto vão do 😢 ao 😊 e voltam, e o anel vira um arco que gira. As carinhas depois
 *   do 😊 ficam apagadas. Chegou: termina no 😊 sorrindo, o anel fecha e o medidor sai. Falhou ou passou
 *   de 8 s: sai e o `failed` avisa quem usa (o shell mostra o aviso).
 * - O cartão é de vidro: a tela atrás aparece embaçada.
 * - Enquanto está ligado, o "puxar" do próprio navegador (Chrome no Android) fica desligado.
 * - Movimento reduzido: o medidor aparece parado no "alegre" sorrindo, com o anel inteiro, sem girar nem deslizar.
 */
@Component({
  selector: 'mm-pull-refresh',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class]': 'state()',
    '[class.ready]': 'ready()',
    '[style.--mm-pull]': 'shown()',
    '[style.--mm-pull-angle]': 'angle() + "deg"',
    '[style.--mm-pull-ring]': 'ring()',
  },
  template: `
    <div class="card">
      <div class="dial">
        @for (d of dial; track d.mood; let i = $index) {
          <i [class.on]="lit() === i" [class.off]="i > happy" [style.--a]="d.angle + 'deg'" [style.--c]="'var(--mm-mood-' + d.mood + ')'"><b>{{ d.emoji }}</b></i>
        }
        <svg width="128" height="128" viewBox="0 0 128 128">
          <path class="n" d="M64-11l5 8H59z" />
          <circle class="ring" cx="64" cy="64" r="73" pathLength="100" />
          <circle cx="64" cy="64" r="64" />
          <g><circle cx="40.8" cy="49.5" [attr.r]="look().eye" /><circle cx="87.2" cy="49.5" [attr.r]="look().eye" /></g>
          <path class="t" d="M36 62q-6 10 0 14q6-4 0-14z" [style.opacity]="look().tear" />
          <path class="s" [attr.d]="look().mouth" />
        </svg>
      </div>
    </div>
  `,
  styles: `
    /* O cartão desce de cima, por cima da tela; a tela não se mexe (a barra de Salvar presa embaixo não pula). */
    :host {
      position: fixed; left: 50%; top: env(safe-area-inset-top); z-index: 9; pointer-events: none;
      translate: -50% calc(var(--mm-pull, 0) * 1px - 100%);
      transition: translate 200ms var(--mm-ease), opacity ${LEAVE_MS}ms var(--mm-ease);
      visibility: hidden;
    }
    :host(:not(.idle)) { visibility: visible; }
    :host(.pull) { transition: none; }
    .card {
      position: relative; width: 104px; height: 84px; box-sizing: border-box;
      border-radius: 28px; box-shadow: var(--mm-shadow-md);
      /* Vidro: a superfície do tema um pouco transparente, e o que está atrás embaçado. */
      background: color-mix(in srgb, var(--mm-surface) 55%, transparent);
      -webkit-backdrop-filter: blur(14px) saturate(1.4); backdrop-filter: blur(14px) saturate(1.4);
      border: var(--mm-border-width, 1px) solid var(--mm-card-border);
      transition: scale ${LEAVE_MS}ms var(--mm-ease);
    }
    :host(.leaving) { opacity: 0; }
    :host(.leaving) .card { scale: 0.9; }

    /*
      O medidor da abertura (src/index.html) em 0,4 do tamanho, com as cores do tema. Desenhado em 128px como lá
      e reduzido em volta do centro do rosto: o que se vê (bolinhas + rosto) fica com 88 × 74px, no meio do cartão.
    */
    .dial { position: absolute; left: -13px; top: -12px; width: 128px; height: 128px; scale: 0.4; transform-origin: 64px 64px; }
    svg { position: relative; z-index: 1; display: block; overflow: visible; rotate: var(--mm-pull-angle); }
    svg circle { fill: var(--mm-primary); }
    svg g circle { fill: var(--mm-on-primary); }
    .n { fill: var(--mm-text); stroke: var(--mm-text); stroke-width: 3; stroke-linejoin: round; }
    .s { fill: none; stroke: var(--mm-on-primary); stroke-width: 7; stroke-linecap: round; }
    .t { fill: var(--mm-mood-choroso); stroke: var(--mm-on-primary); stroke-width: 2; }
    /* O anel em volta do rosto: enche puxando (--mm-pull-ring, 0 a 100), começa no alto. */
    .ring {
      fill: none; stroke: var(--mm-pull-ring-color, var(--mm-primary)); stroke-width: 6; stroke-linecap: round; opacity: 0.85;
      stroke-dasharray: var(--mm-pull-ring, 0) 100; transform-origin: 64px 64px; transform: rotate(-90deg);
    }
    i { position: absolute; left: 45px; top: 45px; width: 38px; height: 38px; rotate: var(--a); }
    b {
      display: grid; place-items: center; width: 100%; height: 100%; border-radius: 50%; background: var(--c);
      font: 400 21px/1 "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
      opacity: 0.55; transform: translateY(-102px) rotate(calc(var(--a) * -1));
      transition: opacity 120ms var(--mm-ease), scale 160ms var(--mm-ease);
    }
    .on b { opacity: 1; }
    /* Depois do "alegre" o caminho não vai: essas carinhas ficam apagadas. */
    .off b { opacity: 0.18; }
    /* No ponto de soltar, o "alegre" cresce um pouco: dá pra saber sem olhar o número. */
    :host(.ready) .on b, :host(.done) .on b { scale: 1.15; }

    /* Recarregando: o ponteiro e o rosto vão e voltam pelo código; o anel vira um arco que gira. */
    :host(.refreshing) .ring { stroke-dasharray: 30 100; animation: mm-pull-spin 800ms linear infinite; }
    @keyframes mm-pull-spin { from { transform: rotate(-90deg); } to { transform: rotate(270deg); } }

    /* Movimento reduzido: aparece e some no lugar, parado no "alegre". */
    @media (prefers-reduced-motion: reduce) {
      :host { translate: -50% 12px; opacity: 0; transition: none !important; }
      :host(.pull) { opacity: min(1, calc(var(--mm-pull, 0) / ${PULL_TRIGGER})); }
      :host(.refreshing), :host(.done) { opacity: 1; }
      :host(.leaving) { opacity: 0; }
      svg { rotate: ${HAPPY_ANGLE}deg !important; animation: none !important; transition: none !important; }
      .ring { stroke-dasharray: 100 100 !important; animation: none !important; }
      .card, b { transition: none !important; }
      :host(.leaving) .card { scale: none; }
    }
  `,
})
export class PullRefreshComponent {
  /** Liga o gesto. Desligado, a tela se comporta como sempre (e o "puxar" do navegador volta). */
  readonly enabled = input(true);
  /** O que recarregar. Resolve quando os dados chegaram; rejeita se falhar. */
  readonly action = input.required<() => Promise<void>>();
  readonly timeoutMs = input(PULL_TIMEOUT_MS);
  /** Não deu (erro ou passou do prazo). Quem usa mostra um aviso calmo. */
  readonly failed = output<void>();
  /** Chegou. */
  readonly refreshed = output<void>();

  protected readonly dial = DIAL;
  protected readonly state = signal<PullState>('idle');
  private readonly doc = inject(DOCUMENT);
  private readonly dist = signal(0);

  /** Até onde o cartão desce: segue o dedo puxando e fica parado recarregando. */
  protected readonly shown = computed(() => {
    const s = this.state();
    if (s === 'pull') return this.dist();
    return s === 'refreshing' || s === 'done' || s === 'leaving' ? PULL_HOLD : 0;
  });
  protected readonly ready = computed(() => this.state() === 'pull' && this.dist() >= PULL_TRIGGER);
  protected readonly happy = HAPPY_INDEX;
  /** Movimento reduzido: tudo parado no "alegre" sorrindo. */
  private readonly still = !!this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  /** Recarregando e chegando: onde está o vai e volta (0 triste, 1 feliz), andado quadro a quadro. */
  private readonly swingAt = signal(0);
  /** 0 triste, 1 feliz. Puxando, segue o dedo; recarregando, vai e volta; chegou, feliz. */
  protected readonly mood = computed(() => {
    if (this.still) return 1;
    const s = this.state();
    if (s === 'pull') return pullMood(this.dist());
    if (s === 'refreshing' || s === 'done') return this.swingAt();
    return s === 'leaving' ? 1 : 0;
  });
  protected readonly angle = computed(() => START_ANGLE + (HAPPY_ANGLE - START_ANGLE) * this.mood());
  protected readonly look = computed(() => face(this.mood()));
  /** O anel: enche puxando, gira recarregando (pelo CSS) e fecha inteiro quando chega. */
  protected readonly ring = computed(() => {
    const s = this.state();
    if (this.still || s === 'done' || s === 'leaving') return 100;
    return s === 'pull' ? ringFill(this.dist()) : 0;
  });
  protected readonly lit = computed(() => litIndex(this.angle()));

  private start: { x: number; y: number } | null = null;
  private decided = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private frame = 0;

  constructor() {
    const onStart = (e: TouchEvent) => this.onStart(e);
    const onMove = (e: TouchEvent) => this.onMove(e);
    const onEnd = () => this.onEnd();
    this.doc.addEventListener('touchstart', onStart, { passive: true });
    // Não passivo: só assim dá pra segurar a rolagem (e o "esticar" do iPhone) enquanto puxa.
    this.doc.addEventListener('touchmove', onMove, { passive: false });
    this.doc.addEventListener('touchend', onEnd, { passive: true });
    this.doc.addEventListener('touchcancel', onEnd, { passive: true });

    // O Chrome do Android tem o próprio "puxar para recarregar" (recarrega a página toda): fica desligado aqui.
    const root = this.doc.documentElement;
    effect(() => { root.style.overscrollBehaviorY = this.enabled() ? 'contain' : ''; });

    inject(DestroyRef).onDestroy(() => {
      this.doc.removeEventListener('touchstart', onStart);
      this.doc.removeEventListener('touchmove', onMove);
      this.doc.removeEventListener('touchend', onEnd);
      this.doc.removeEventListener('touchcancel', onEnd);
      root.style.overscrollBehaviorY = '';
      this.timers.forEach(clearTimeout);
      this.stopFrames();
    });
  }

  private onStart(e: TouchEvent): void {
    this.start = null;
    if (!this.enabled() || this.state() !== 'idle' || e.touches.length !== 1) return;
    if ((this.doc.defaultView?.scrollY ?? 0) > 0) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest(NO_PULL)) return;
    if (this.doc.querySelector('dialog[open], [aria-modal="true"]')) return;
    if (target && insideScrolledBox(target)) return;
    const t = e.touches[0];
    this.start = { x: t.clientX, y: t.clientY };
    this.decided = false;
  }

  private onMove(e: TouchEvent): void {
    if (!this.start) return;
    if (e.touches.length !== 1) return this.release();
    const t = e.touches[0];
    const dx = t.clientX - this.start.x;
    const dy = t.clientY - this.start.y;
    if (!this.decided) {
      if (Math.hypot(dx, dy) < 6) return;
      // Mais para o lado (novidades, carrossel) ou para cima (rolar a página): não é comigo.
      if (Math.abs(dx) > Math.abs(dy) || dy < 0) { this.start = null; return; }
      this.decided = true;
    }
    if (e.cancelable) e.preventDefault();
    this.dist.set(resist(dy));
    this.state.set('pull');
  }

  private onEnd(): void {
    if (!this.start) return;
    this.start = null;
    if (this.state() !== 'pull') return;
    if (this.dist() >= PULL_TRIGGER) this.refresh();
    else this.release();
  }

  /** Soltou antes do ponto: o cartão volta para cima e nada acontece. */
  private release(): void {
    this.start = null;
    if (this.state() === 'pull') this.state.set('idle');
    this.dist.set(0);
  }

  private refresh(): void {
    this.state.set('refreshing');
    this.swingAt.set(0);
    this.frames((ms) => { this.swingAt.set(swing(ms)); return true; });
    let task: Promise<void>;
    try {
      task = Promise.resolve(this.action()());
    } catch (e) {
      task = Promise.reject(e);
    }
    withTimeout(task, this.timeoutMs()).then(
      () => {
        this.state.set('done');
        this.refreshed.emit();
        this.arrive(() => this.later(SETTLE_MS, () => this.leave()));
      },
      () => {
        this.stopFrames();
        this.failed.emit();
        this.leave();
      },
    );
  }

  /** Termina o caminho até o 😊, de onde o vai e volta estiver, e chama `then`. */
  private arrive(then: () => void): void {
    const from = this.swingAt();
    if (this.still || from >= 1) { this.stopFrames(); this.swingAt.set(1); return then(); }
    this.frames((ms) => {
      const t = Math.min(1, ms / ARRIVE_MS);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.swingAt.set(from + (1 - from) * e);
      if (t < 1) return true;
      then();
      return false;
    });
  }

  /** Chama `step` a cada quadro com o tempo desde o começo, até ele devolver false. Um laço por vez. */
  private frames(step: (ms: number) => boolean): void {
    this.stopFrames();
    const win = this.doc.defaultView;
    if (this.still || !win) return;
    // Sem requestAnimationFrame (testes), um quadro a cada 16 ms.
    const next = (f: () => void) => ('requestAnimationFrame' in win ? win.requestAnimationFrame(f) : setTimeout(f, 16) as unknown as number);
    const t0 = Date.now();
    const tick = () => { this.frame = step(Date.now() - t0) ? next(tick) : 0; };
    this.frame = next(tick);
  }

  private stopFrames(): void {
    const win = this.doc.defaultView;
    if (this.frame && win) ('requestAnimationFrame' in win ? win.cancelAnimationFrame(this.frame) : clearTimeout(this.frame));
    this.frame = 0;
  }

  private leave(): void {
    this.stopFrames();
    this.state.set('leaving');
    this.later(LEAVE_MS, () => {
      this.state.set('idle');
      this.dist.set(0);
    });
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }
}

/** O toque começou dentro de uma caixa que rola sozinha e não está no topo: puxar ali é rolar a caixa. */
function insideScrolledBox(el: Element): boolean {
  for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
    if (n.scrollTop > 0) return true;
  }
  return false;
}
