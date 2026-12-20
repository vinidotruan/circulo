import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { pending, SkeletonComponent } from '../skeleton/skeleton.component';

let nextId = 0;

/** "O que eu quero hoje": uma barrinha de menos ↔ mais (carinho, comida, conversa…). */
@Component({
  selector: 'mm-want-slider',
  imports: [SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.--mm-v]': 'value() / 100',
    // Soltar pode acontecer fora da barrinha (mouse arrastado para longe): escuta na janela.
    '(window:pointerup)': 'release()',
    '(window:pointercancel)': 'release()',
  },
  template: `
    <label class="label" [attr.for]="id">{{ label() }}</label>
    @if (loading()) {
      <!-- O nome e as pontas já são conhecidos; só a posição da barrinha ainda não chegou. -->
      <div class="wait"><mm-skeleton shape="pill" height="8px" /></div>
    } @else {
      <div class="track" [class.held]="held()" [class.drag]="dragging()">
      <input
        [id]="id"
        type="range"
        data-haptic
        min="0"
        max="100"
        [class.arrive]="state.late()"
        [step]="step()"
        [value]="value()"
        [disabled]="disabled()"
        [attr.aria-valuetext]="valueText()"
        (input)="value.set(+$any($event.target).value)"
        (pointerdown)="held.set(true)"
        (pointermove)="dragging.set(held())"
        (blur)="release()"
      />
      <!-- O leitor de tela já ouve o aria-valuetext; o balão é só para quem vê. -->
      <span class="bub" aria-hidden="true">{{ valueText() }}</span>
      </div>
    }
    <div class="ends" aria-hidden="true">
      <span>{{ low() }}</span><span>{{ high() }}</span>
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--mm-space-1); }
    .label { font-weight: var(--mm-weight-label); font-size: var(--mm-text-md); }
    .ends { display: flex; justify-content: space-between; font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    input[type='range'] {
      -webkit-appearance: none; appearance: none; width: 100%; height: var(--mm-touch);
      background: transparent; margin: 0; cursor: pointer;
    }
    /* A cor do preenchimento fica mais forte quanto mais a pessoa quer. Começa em 55% da forte
       (nunca no pastel puro, que some na trilha) e chega na forte no fim. Ao arrastar, segue o dedo;
       num toque que pula, desliza (o --mm-v é registrado em styles.scss). */
    .track {
      position: relative;
      --tint: color-mix(in oklab, var(--mm-primary-strong) calc(55% + var(--mm-v) * 45%), var(--mm-primary));
      transition: --mm-v 320ms var(--mm-ease);
    }
    .track.drag { transition: none; }
    input[type='range']::-webkit-slider-runnable-track {
      height: 8px; border-radius: var(--mm-radius-pill);
      background: linear-gradient(to right, var(--tint) calc(var(--mm-v) * 100%), var(--mm-surface-raised) calc(var(--mm-v) * 100%));
    }
    input[type='range']::-moz-range-track { height: 8px; border-radius: var(--mm-radius-pill); background: var(--mm-surface-raised); }
    input[type='range']::-moz-range-progress { height: 8px; border-radius: var(--mm-radius-pill); background: var(--tint); }
    /* Bolinha: ao segurar, cresce com mola; ao soltar, volta reto. */
    input[type='range']::-webkit-slider-thumb {
      -webkit-appearance: none; width: 26px; height: 26px; margin-top: -9px; border-radius: 50%;
      background: var(--mm-thumb); border: 0; box-shadow: 0 2px 8px color-mix(in srgb, var(--mm-text) 25%, transparent);
      transition: transform 200ms var(--mm-ease);
    }
    input[type='range']::-moz-range-thumb {
      width: 26px; height: 26px; border-radius: 50%; background: var(--mm-thumb); border: 0;
      box-shadow: 0 2px 8px color-mix(in srgb, var(--mm-text) 25%, transparent);
      transition: transform 200ms var(--mm-ease);
    }
    .held input[type='range']::-webkit-slider-thumb { transform: scale(1.22); transition: transform 420ms var(--mm-spring); }
    .held input[type='range']::-moz-range-thumb { transform: scale(1.22); transition: transform 420ms var(--mm-spring); }
    /* A regra geral de movimento reduzido (styles.scss) não alcança a bolinha nativa: desliga aqui. */
    @media (prefers-reduced-motion: reduce) {
      /* Uma regra para cada: num seletor em lista, o pseudo que o navegador não conhece derruba a regra toda. */
      input[type='range']::-webkit-slider-thumb { transition: none !important; }
      input[type='range']::-moz-range-thumb { transition: none !important; }
    }
    /* Balão com a palavra em cima da bolinha, só enquanto segura (ou no foco pelo teclado). */
    .bub {
      position: absolute; bottom: calc(50% + 20px); left: calc(13px + var(--mm-v) * (100% - 26px));
      translate: -50% 0; scale: 0.9; transform-origin: 50% 100%; opacity: 0; pointer-events: none;
      padding: 4px 10px; border-radius: 10px; white-space: nowrap;
      background: var(--mm-text); color: var(--mm-bg);
      font-weight: var(--mm-weight-label); font-size: var(--mm-text-sm);
      transition: opacity 120ms var(--mm-ease), scale 200ms var(--mm-ease);
    }
    .bub::after {
      content: ''; position: absolute; left: 50%; top: 100%; translate: -50% -1px;
      border: 5px solid transparent; border-top-color: var(--mm-text);
    }
    .held .bub, .track:has(input:focus-visible) .bub {
      opacity: 1; scale: 1; transition: opacity 180ms var(--mm-ease), scale 300ms var(--mm-spring);
    }
    input[type='range']:disabled { opacity: 0.55; cursor: not-allowed; }
    .wait { height: var(--mm-touch); display: flex; align-items: center; }
    .wait mm-skeleton { width: 100%; }
    .arrive { animation: arrive 180ms var(--mm-ease); }
    @keyframes arrive { from { opacity: 0; } }
  `,
})
export class WantSliderComponent {
  readonly label = input.required<string>();
  readonly low = input('Menos');
  readonly high = input('Mais');
  readonly value = model(50);
  readonly step = input(5);
  readonly disabled = input(false);
  /** O valor ainda não chegou: fica a trilha em bloco, sem a bolinha, e não dá pra mexer. */
  readonly loading = input(false);
  protected readonly state = pending(() => !this.loading());

  protected readonly id = `mm-want-${nextId++}`;
  /** Dedo (ou mouse) na barrinha: a bolinha cresce e o balão aparece. */
  protected readonly held = signal(false);
  /** Arrastando: o preenchimento segue o dedo sem atraso. Num toque sem arrastar, ele desliza até o ponto. */
  protected readonly dragging = signal(false);

  protected release(): void {
    this.held.set(false);
    this.dragging.set(false);
  }
  protected readonly valueText = computed(() => {
    const v = this.value();
    if (v <= 20) return `Bem ${this.low().toLowerCase()}`;
    if (v >= 80) return `Bem ${this.high().toLowerCase()}`;
    if (v < 45) return this.low();
    if (v > 55) return this.high();
    return 'No meio';
  });
}
