import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Mood, moodColor, MoodDef, moodDef, moodNod } from '../mood';
import { MoodIconComponent } from '../mood-icon/mood-icon.component';

@Component({
  selector: 'mm-mood-card',
  imports: [MoodIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--mood]': 'moodVar()' },
  template: `
    <button type="button" class="card" [attr.data-haptic]="selected() ? null : ''" [class.on]="selected()" [class.wiggle]="tapped()" [class.sim]="nod() === 'sim'" [class.nao]="nod() === 'nao'" [attr.aria-pressed]="selected()" (click)="tap()">
      <mm-mood-icon [mood]="mood()" [def]="def()" [size]="48" (animationend)="tapped.set(false)" (animationcancel)="tapped.set(false)" />
      <span class="burst" aria-hidden="true">@for (i of dots; track i) { <i [style.--i]="i"></i> }</span>
      <span class="label">{{ label() }}</span>
    </button>
  `,
  styles: `
    :host { display: block; }
    /* As bolinhas passam um pouco do cartão: ele fica por cima dos vizinhos enquanto elas voam. */
    :host:has(.wiggle) { position: relative; z-index: 1; }
    .card {
      position: relative; width: 100%; display: flex; flex-direction: column; align-items: center; gap: var(--mm-space-2);
      padding: var(--mm-space-4) var(--mm-space-1) var(--mm-space-3);
      border-radius: var(--mm-radius-md); border: var(--mm-border-width) solid var(--mm-card-border);
      background: var(--mm-surface); color: var(--mm-text); box-shadow: var(--mm-shadow-sm);
      font: inherit; cursor: pointer;
      transition: transform var(--mm-duration) var(--mm-ease), background var(--mm-duration) var(--mm-ease),
        border-color var(--mm-duration), box-shadow var(--mm-duration) var(--mm-ease);
    }
    .card mm-mood-icon { color: var(--mood); }
    /* Com foto no lugar do emoji, o aro guarda a cor do humor. */
    .card mm-mood-icon.photo { box-shadow: 0 0 0 2px var(--mm-surface), 0 0 0 4px var(--mood); }
    .card.on mm-mood-icon.photo { box-shadow: 0 0 0 2px var(--mood); }
    @media (hover: hover) {
      .card:hover { border-color: var(--mood); }
    }
    .card:active { transform: scale(var(--mm-press)); }
    .card.on {
      background: color-mix(in srgb, var(--mood) var(--mm-mood-mix), var(--mm-bg));
      border-color: var(--mood);
      color: var(--mm-on-mood);
      box-shadow: var(--mm-shadow-md);
      transform: translateY(-2px);
    }
    .card.on:active { transform: scale(var(--mm-press)); }
    .card.on mm-mood-icon { color: var(--mm-on-mood); }
    /*
      A carinha mexe só quando a pessoa toca nela, não toda vez que a tela abre. Humor bom balança a cabeça
      dizendo "sim", humor ruim dizendo "não" (MOOD_NOD em mood.ts); o criado pelo usuário rebola.
      O giro é em 3D, com o eixo no "pescoço" (75% da altura) e uma leve inclinação: parece cabeça, não a carinha deslizando.
      Movimento reduzido: sem balanço (regra geral do styles.scss).
    */
    .card.on.wiggle mm-mood-icon { animation: wiggle 420ms var(--mm-ease); }
    /*
      Explosão de bolinhas: 8 em volta da carinha, saem do meio e somem. Uma sim, outra não, na cor forte do tema
      e num tom escuro do humor (o humor puro é pastel e sumiria no fundo). 420 ms, para caber até no rebolado mais curto.
    */
    .burst { position: absolute; left: 50%; top: calc(var(--mm-space-4) + 24px); width: 0; height: 0; pointer-events: none; }
    .burst i {
      position: absolute; width: 8px; height: 8px; margin: -4px; border-radius: 50%; opacity: 0;
      background: color-mix(in oklab, var(--mood), var(--mm-text) 35%);
    }
    .burst i:nth-child(odd) { width: 6px; height: 6px; margin: -3px; background: var(--mm-primary-strong); }
    .card.on.wiggle .burst i { animation: mm-burst 420ms var(--mm-ease) both; }
    @keyframes mm-burst {
      0% { opacity: 1; transform: rotate(calc(var(--i) * 45deg + 22.5deg)) translateY(-30px) scale(1); }
      100% { opacity: 0; transform: rotate(calc(var(--i) * 45deg + 22.5deg)) translateY(-54px) scale(0.3); }
    }
    .card.on.wiggle.sim mm-mood-icon { animation: mm-sim 560ms var(--mm-ease); transform-origin: 50% 75%; }
    .card.on.wiggle.nao mm-mood-icon { animation: mm-nao 560ms var(--mm-ease); transform-origin: 50% 75%; }
    @keyframes mm-sim {
      14% { transform: perspective(160px) scale(1.14); }
      32% { transform: perspective(160px) scale(1.14) translateY(3px) rotateX(-30deg); }
      52% { transform: perspective(160px) scale(1.12) translateY(-1px) rotateX(16deg); }
      72% { transform: perspective(160px) scale(1.08) translateY(2px) rotateX(-14deg); }
      88% { transform: perspective(160px) scale(1.02) rotateX(4deg); }
    }
    @keyframes mm-nao {
      14% { transform: perspective(160px) scale(1.14); }
      30% { transform: perspective(160px) scale(1.14) translateX(-3px) rotateY(-32deg) rotate(-5deg); }
      50% { transform: perspective(160px) scale(1.12) translateX(3px) rotateY(28deg) rotate(4deg); }
      70% { transform: perspective(160px) scale(1.08) translateX(-2px) rotateY(-14deg) rotate(-2deg); }
      86% { transform: perspective(160px) scale(1.03) rotateY(6deg); }
    }
    @keyframes wiggle {
      20% { transform: scale(1.18) rotate(-9deg); }
      45% { transform: scale(1.14) rotate(8deg); }
      70% { transform: scale(1.06) rotate(-4deg); }
    }
    .label { font-size: var(--mm-text-xs); font-weight: var(--mm-weight-label); }
  `,
})
export class MoodCardComponent {
  readonly mood = input.required<Mood>();
  /** Definição já resolvida (nome/foto do usuário). */
  readonly def = input<MoodDef | null>(null);
  readonly selected = input(false);
  /** Nome customizado pelo usuário; padrão = nome do humor. */
  readonly customLabel = input<string | undefined>(undefined, { alias: 'label' });
  readonly pick = output<Mood>();

  /** Liga o balanço (ou a reboladinha) no toque; desliga quando ele acaba. */
  protected readonly tapped = signal(false);

  protected readonly label = computed(() => this.customLabel() ?? this.def()?.label ?? moodDef(this.mood()).label);
  protected readonly moodVar = computed(() => moodColor(this.mood()));
  protected readonly nod = computed(() => moodNod(this.mood()));
  protected readonly dots = [0, 1, 2, 3, 4, 5, 6, 7];

  protected tap(): void {
    this.tapped.set(true);
    this.pick.emit(this.mood());
  }
}
