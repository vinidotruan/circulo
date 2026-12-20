import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

/** Chip alternável: assuntos ("Trabalho", "Nós dois"), quem vê o humor etc. */
@Component({
  selector: 'mm-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="chip"
      data-haptic
      [class.on]="selected()"
      [class.wait]="waiting()"
      [attr.aria-pressed]="selected()"
      [disabled]="disabled()"
      (click)="selected.set(!selected())"
    >
      <ng-content />
    </button>
  `,
  styles: `
    :host { display: inline-flex; }
    .chip {
      min-height: var(--mm-touch); padding: 0 var(--mm-space-4);
      border-radius: var(--mm-radius-pill);
      border: 0;
      background: var(--mm-surface-raised); color: var(--mm-text);
      font: inherit; font-size: var(--mm-text-sm); font-weight: 600; cursor: pointer;
      transition: transform var(--mm-duration) var(--mm-ease), background var(--mm-duration) var(--mm-ease), color var(--mm-duration) var(--mm-ease);
    }
    @media (hover: hover) {
      .chip:hover:not(:disabled):not(.on) { background: color-mix(in srgb, var(--mm-surface-raised) 88%, var(--mm-text)); }
    }
    .chip:active:not(:disabled) { transform: scale(var(--mm-press)); }
    .chip.on { background: var(--mm-primary); color: var(--mm-on-primary); }
    .chip:disabled { opacity: 0.55; cursor: not-allowed; }
    /* Pessoa ainda na versão antiga do app: tracejado, pra se ver antes de postar que ela fica pra depois. */
    .chip.wait { background: transparent; border: 2px dashed color-mix(in srgb, var(--mm-text-muted) 60%, transparent); }
    .chip.wait.on { background: var(--mm-primary); color: var(--mm-on-primary); border-color: color-mix(in srgb, var(--mm-on-primary) 45%, var(--mm-primary)); }
  `,
})
export class ChipComponent {
  readonly selected = model(false);
  readonly disabled = input(false);
  /** A pessoa ainda não pode receber (versão antiga do app): o que for pra ela fica pra depois. */
  readonly waiting = input(false);
}
