import { ChangeDetectionStrategy, Component, effect, ElementRef, inject, linkedSignal, viewChild } from '@angular/core';
import { ButtonComponent } from '../../lib/ui';
import { AskService, Question } from '../core/ask.service';

/** A caixa do AskService. Uma só, no app inteiro. */
@Component({
  selector: 'mm-ask-dialog',
  imports: [ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg role="alertdialog" aria-label="Confirmar" aria-describedby="pergunta" (close)="ask.answer(false)">
      <p id="pergunta">{{ shown()?.text }}</p>
      <div class="actions">
        <mm-button variant="secondary" (click)="ask.answer(false)">Cancelar</mm-button>
        <mm-button (click)="ask.answer(true)">{{ shown()?.yes }}</mm-button>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box; width: min(400px, calc(100vw - 32px)); max-height: calc(var(--mm-screen-h) - 32px); overflow: auto;
      padding: var(--mm-space-5); border: var(--mm-border-width) solid var(--mm-card-border); border-radius: var(--mm-radius-md);
      background: var(--mm-surface); color: var(--mm-text); box-shadow: var(--mm-shadow-md);
    }
    dialog:focus-visible { outline: none; }
    dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
    p { margin: 0 0 var(--mm-space-4); }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--mm-space-3); }
  `,
})
export class AskDialogComponent {
  protected readonly ask = inject(AskService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  /** O texto fica até a caixa fechar, senão ela encolhe na saída. */
  protected readonly shown = linkedSignal<Question | null, Question | null>({
    source: this.ask.question,
    computation: (q, prev) => q ?? prev?.value ?? null,
  });

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (!this.ask.question()) el.close();
      else if (!el.open) el.showModal();
    });
  }
}
