import { ChangeDetectionStrategy, Component, input, OnDestroy, output, signal } from '@angular/core';

/** Quanto tempo segurar. Curto o bastante para não cansar, longo o bastante para não ser sem querer. */
export const HOLD_MS = 1500;

/**
 * Botão de ação sem volta que se confirma segurando: a cor enche da esquerda para a direita e, cheia, a ação vale.
 * Evita o toque sem querer sem abrir mais uma janela.
 * - Toque curto: só avisa "Segure até encher" (também para o leitor de tela).
 * - Teclado ou leitor de tela sem segurar (clique sem dedo, `detail` 0): emite `fallback`, e a tela pergunta do jeito
 *   de sempre (AskService). Ninguém fica sem conseguir.
 * - Movimento reduzido: a cor enche em 3 degraus, sem deslizar.
 */
@Component({
  selector: 'mm-hold-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.block]': 'block()' },
  template: `
    <button
      type="button"
      class="hold"
      [class.held]="holding()"
      [disabled]="disabled()"
      [style.--hold]="ms + 'ms'"
      (pointerdown)="start($event)"
      (pointerup)="stop()"
      (pointerleave)="stop()"
      (pointercancel)="stop()"
      (contextmenu)="$event.preventDefault()"
      (click)="click($event)"
    >
      <span>{{ label() }}</span>
      <span class="fill" aria-hidden="true">{{ label() }}</span>
    </button>
    <span class="hint" role="status">{{ hint() ? 'Segure até encher' : '' }}</span>
  `,
  styles: `
    :host { display: inline-flex; flex-direction: column; align-items: center; gap: var(--mm-space-1); }
    :host(.block) { display: flex; }
    :host(.block) .hold { width: 100%; }
    .hold {
      position: relative; overflow: hidden; isolation: isolate;
      display: inline-flex; align-items: center; justify-content: center;
      min-height: var(--mm-touch); padding: 0 var(--mm-space-5);
      border-radius: var(--mm-radius-pill); border: var(--mm-border-width) solid transparent;
      background: color-mix(in srgb, var(--mm-danger) 10%, transparent); color: var(--mm-danger);
      font: inherit; font-weight: 700; font-size: var(--mm-text-sm); cursor: pointer;
      -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: manipulation;
      transition: transform var(--mm-duration) var(--mm-ease);
    }
    .hold.held { transform: scale(var(--mm-press-wide)); }
    .hold:disabled { opacity: 0.55; cursor: not-allowed; }
    /* O mesmo texto, na cor do fundo, por cima da cor forte: a parte cheia aparece com o texto invertido. */
    .fill {
      position: absolute; inset: 0; display: grid; place-items: center;
      background: var(--mm-danger); color: var(--mm-bg);
      clip-path: inset(0 100% 0 0); transition: clip-path 200ms var(--mm-ease);
    }
    .held .fill { clip-path: inset(0 0 0 0); transition: clip-path var(--hold) linear; }
    .hint { min-height: 1lh; font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    @media (prefers-reduced-motion: reduce) {
      /* A regra geral tira toda transição; aqui a cor enche em degraus, para a pessoa ainda ver que está indo. */
      .held .fill { transition: clip-path var(--hold) steps(3, jump-start) !important; }
    }
  `,
})
export class HoldButtonComponent implements OnDestroy {
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly block = input(false);
  /** Segurou até encher. */
  readonly confirmed = output<void>();
  /** Clique sem segurar vindo do teclado ou do leitor de tela: a tela confirma do jeito de sempre. */
  readonly fallback = output<void>();

  protected readonly ms = HOLD_MS;
  protected readonly holding = signal(false);
  protected readonly hint = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected start(e: PointerEvent): void {
    if (this.disabled() || e.button !== 0) return;
    this.hint.set(false);
    this.holding.set(true);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.holding.set(false);
      this.confirmed.emit();
    }, HOLD_MS);
  }

  protected stop(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.holding.set(false);
    this.hint.set(true);
  }

  /** Clique de dedo ou mouse não conta: vale o tempo segurado. Clique sem ponteiro (teclado, leitor de tela) pergunta. */
  protected click(e: MouseEvent): void {
    if (e.detail === 0) this.fallback.emit();
  }

  ngOnDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
