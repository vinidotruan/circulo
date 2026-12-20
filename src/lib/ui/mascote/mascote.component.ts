import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Estados do mascote do Círculo (Design, identidade 20/12): anel aberto e calmo, ou fechado e feliz. */
export type MascoteState = 'hoje' | 'acesa';

/**
 * O mascote do Círculo: o rosto redondo, o mesmo da landing. SVG inline, cores por --circ-*
 * (definidas em _circulo.scss). Decorativo: a fala ao lado é que diz o estado.
 */
@Component({
  selector: 'mm-mascote',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.acesa]': "state() === 'acesa'", '[style.--size.px]': 'size()', 'aria-hidden': 'true' },
  template: `
    @if (state() === 'acesa') {
      <svg class="circ circ--acesa" viewBox="0 0 48 48" [attr.width]="size()" [attr.height]="size()" focusable="false">
        <circle cx="24" cy="24" r="20.5" fill="none" stroke-width="5" style="stroke:var(--circ-ring)" />
        <circle cx="24" cy="24" r="17.5" style="fill:var(--circ-face)" />
        <circle cx="14.6" cy="27" r="2.4" style="fill:var(--circ-blush)" /><circle cx="33.4" cy="27" r="2.4" style="fill:var(--circ-blush)" />
        <path d="M15.4 22.4q2.6-3.2 5.2 0M27.4 22.4q2.6-3.2 5.2 0" fill="none" stroke-width="2.2" stroke-linecap="round" style="stroke:var(--circ-ink)" />
        <path d="M19.4 28.2q4.6 4.6 9.2 0" fill="none" stroke-width="2.2" stroke-linecap="round" style="stroke:var(--circ-ink)" />
      </svg>
    } @else {
      <svg class="circ circ--hoje" viewBox="0 0 48 48" [attr.width]="size()" [attr.height]="size()" focusable="false">
        <circle cx="24" cy="24" r="20.5" fill="none" stroke-width="5" style="stroke:var(--circ-track)" />
        <circle cx="24" cy="24" r="20.5" fill="none" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="78 22" transform="rotate(-48 24 24)" style="stroke:var(--circ-ring)" />
        <circle cx="24" cy="24" r="17.5" style="fill:var(--circ-face)" />
        <g class="circ-olhos">
          <ellipse cx="18" cy="21.5" rx="2.4" ry="3" style="fill:var(--circ-ink)" /><ellipse cx="30" cy="21.5" rx="2.4" ry="3" style="fill:var(--circ-ink)" />
          <circle cx="18.8" cy="20.4" r=".9" style="fill:var(--circ-face)" /><circle cx="30.8" cy="20.4" r=".9" style="fill:var(--circ-face)" />
        </g>
        <path d="M20.6 29.2q3.4 2.4 6.8 0" fill="none" stroke-width="2" stroke-linecap="round" style="stroke:var(--circ-ink)" />
      </svg>
    }
  `,
  styles: `
    :host { display: inline-flex; flex: none; inline-size: var(--size); block-size: var(--size); }
    svg { display: block; }
  `,
})
export class MascoteComponent {
  readonly state = input<MascoteState>('hoje');
  readonly size = input(48);
}
