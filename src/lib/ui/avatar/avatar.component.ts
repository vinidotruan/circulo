import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';

/**
 * Foto de perfil, redonda. Sem foto, carregando ou com a foto quebrada: a inicial do nome.
 * É menor que o humor de propósito: quem manda no cartão é a carinha do dia.
 */
@Component({
  selector: 'mm-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // A marca de foto nova fica no próprio avatar: ele é lido desde o início, mesmo sem foto.
  // Se ficasse só no <img>, a primeira foto (de nenhuma para uma) não animava.
  host: { role: 'img', '[attr.aria-label]': 'label()', '[style.--s.px]': 'size()', '[class.fresh]': 'fresh()' },
  // O @for com uma foto só recria o <img> quando a foto troca: assim a entrada com desfoque toca de novo.
  template: `@if (shown(); as src) {
    @for (s of [src]; track s) { <img [src]="s" alt="" draggable="false" (error)="broken.set(true)" /> }
  } @else {
    {{ initial() }}
  }`,
  styles: `
    :host {
      width: var(--s); height: var(--s); flex-shrink: 0; border-radius: 50%; overflow: hidden;
      display: inline-grid; place-items: center; line-height: 1; user-select: none;
      background: var(--mm-primary); color: var(--mm-on-primary);
      font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: calc(var(--s) * 0.44);
    }
    /* O fio por dentro separa foto clara de fundo claro, sem mudar o tamanho. */
    img {
      width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 50%;
      outline: 1px solid color-mix(in srgb, var(--mm-text) 12%, transparent); outline-offset: -1px;
    }
    /* Foto nova (a pessoa trocou, ou chegou a do par): o borrado some enquanto ela aparece. Abrir a tela não anima. */
    :host(.fresh) img { animation: mm-photo-in 320ms var(--mm-ease) both; }
    @keyframes mm-photo-in { from { filter: blur(6px); opacity: 0; transform: scale(0.96); } }
  `,
})
export class AvatarComponent {
  readonly name = input.required<string>();
  readonly photo = input<string | null>(null);
  readonly size = input(28);
  protected readonly broken = linkedSignal({ source: this.photo, computation: () => false });
  protected readonly shown = computed(() => (this.broken() ? null : this.photo()));
  /** A foto mudou depois que o avatar já estava na tela. */
  protected readonly fresh = linkedSignal<string | null, boolean>({
    source: this.photo,
    computation: (src, prev) => prev !== undefined && !!src && src !== prev.source,
  });
  /** Pega o primeiro caractere inteiro: nome que começa com emoji não vira um pedaço dele. */
  protected readonly initial = computed(() => ([...this.name().trim()][0] ?? '?').toUpperCase());
  protected readonly label = computed(() => (this.shown() ? `Foto de perfil de ${this.name()}` : `${this.name()}, sem foto de perfil`));
}
