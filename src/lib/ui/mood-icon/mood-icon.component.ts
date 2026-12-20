import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { Mood, MoodDef, moodDef } from '../mood';

/**
 * Ícone do humor: a foto escolhida pelo usuário ou, sem foto, o emoji.
 * A foto é sempre redonda. Quem desenha um fundo na cor do humor passa `photoSize` maior que `size`:
 * a foto ocupa quase o círculo todo e o fundo vira um aro na cor do humor.
 */
@Component({
  selector: 'mm-mood-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class.photo]': 'hasPhoto()',
    '[class.swap]': 'swapped()',
    '[style.width.px]': 'box()',
    '[style.height.px]': 'box()',
    '[style.font-size.px]': 'fontSize()',
  },
  template: `@if (look().photo; as src) { <img [src]="src" alt="" draggable="false" /> } @else { {{ look().emoji }} }`,
  styles: `
    :host {
      display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      line-height: 1; user-select: none;
      font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
    }
    :host(.photo) { border-radius: 50%; }
    /* O fio por dentro separa foto clara de fundo claro, sem mudar o tamanho. */
    img {
      width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block;
      outline: 1px solid color-mix(in srgb, var(--mm-text) 12%, transparent); outline-offset: -1px;
    }
    /* A foto chegou depois de o emoji já estar na tela: troca no mesmo lugar, suave. */
    :host(.swap) img { animation: swap 180ms var(--mm-ease); }
    @keyframes swap { from { opacity: 0; } }
  `,
})
export class MoodIconComponent {
  readonly mood = input.required<Mood>();
  /** Definição já resolvida (com nome/foto do usuário). Sem ela, usa o humor padrão. */
  readonly def = input<MoodDef | null>(null);
  readonly size = input(40);
  /** Lado da foto, quando ela deve ser maior que o emoji. Padrão: igual a `size`. */
  readonly photoSize = input<number | null>(null);
  protected readonly look = computed(() => this.def() ?? moodDef(this.mood()));
  protected readonly hasPhoto = computed(() => !!this.look().photo);
  protected readonly box = computed(() => (this.hasPhoto() ? (this.photoSize() ?? this.size()) : this.size()));
  protected readonly fontSize = computed(() => Math.round(this.size() * 0.85));
  /** Só anima quando a foto entra no lugar de um emoji que já estava aparecendo. Foto que veio junto entra direto. */
  protected readonly swapped = linkedSignal<boolean, boolean>({
    source: this.hasPhoto,
    computation: (has, before) => has && before !== undefined && !before.source,
  });
}
