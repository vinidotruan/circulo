import { ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { ButtonComponent } from '../../lib/ui';
import { DataService, errorText, REPORT_MAX_DETAILS, REPORT_REASONS, ReportReason } from '../core/data.service';

export interface ReportTarget {
  personId: string;
  personName: string;
  /** Recado denunciado. Sem ele, a denúncia é sobre a pessoa. */
  postId?: string;
}

/** Denunciar uma pessoa ou um recado, com a opção de já bloquear. */
@Component({
  selector: 'mm-report-dialog',
  imports: [ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg aria-labelledby="denuncia-titulo" (close)="closed.emit()">
      @if (shown(); as t) {
        <form (submit)="$event.preventDefault(); send(t)">
          <h2 class="mm-h2" id="denuncia-titulo">Denunciar {{ t.postId ? 'recado de ' : '' }}{{ t.personName }}</h2>
          <p class="mm-muted">
            {{ t.personName }} não fica sabendo, e só a moderação abre a denúncia.{{ copies(t) }}
          </p>
          <fieldset [disabled]="busy()">
            <legend>Qual é o motivo?</legend>
            @for (r of reasons; track r.id) {
              <label class="opt">
                <input type="radio" data-haptic name="motivo" [value]="r.id" [checked]="reason() === r.id" (change)="reason.set(r.id)" />
                {{ r.label }}
              </label>
            }
          </fieldset>
          <label class="details">
            <span>Quer contar mais? (opcional)</span>
            <textarea class="mm-input" rows="3" [attr.maxlength]="max" [value]="details()" [disabled]="busy()" (input)="details.set($any($event.target).value)"></textarea>
          </label>
          <label class="opt">
            <input type="checkbox" data-haptic [checked]="block()" [disabled]="busy()" (change)="block.set($any($event.target).checked)" />
            Bloquear {{ t.personName }} também
          </label>
          <p class="err" role="alert">{{ error() }}</p>
          <div class="mm-row">
            <mm-button type="submit" [loading]="busy()" [disabled]="!reason()">Enviar denúncia</mm-button>
            <mm-button variant="ghost" [disabled]="busy()" (click)="dlg.close()">Cancelar</mm-button>
          </div>
        </form>
      }
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box; width: min(440px, calc(100vw - 32px)); max-height: calc(var(--mm-screen-h) - 32px); overflow: auto;
      padding: var(--mm-space-5); border: var(--mm-border-width) solid var(--mm-card-border); border-radius: var(--mm-radius-md);
      background: var(--mm-surface); color: var(--mm-text); box-shadow: var(--mm-shadow-md);
      /* Fechado é o estado de saída: some descendo um pouco. display e overlay esperam o movimento acabar. */
      opacity: 0; transform: translateY(8px) scale(0.95);
      transition: opacity var(--mm-duration) var(--mm-ease), transform var(--mm-duration) var(--mm-ease),
        overlay var(--mm-duration) allow-discrete, display var(--mm-duration) allow-discrete;
    }
    dialog[open] { opacity: 1; transform: none; transition-duration: 200ms; }
    /* Ao abrir, o foco cai na caixa inteira: o anel em volta dela não ajuda ninguém. */
    dialog:focus-visible { outline: none; }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0);
      transition: background-color var(--mm-duration) var(--mm-ease), overlay var(--mm-duration) allow-discrete, display var(--mm-duration) allow-discrete;
    }
    dialog[open]::backdrop { background: rgba(0, 0, 0, 0.5); transition-duration: 200ms; }
    /* De onde o diálogo vem ao abrir (nunca do tamanho zero). */
    @starting-style {
      dialog[open] { opacity: 0; transform: translateY(8px) scale(0.95); }
      dialog[open]::backdrop { background: rgba(0, 0, 0, 0); }
    }
    form { display: flex; flex-direction: column; gap: var(--mm-space-3); }
    fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    legend { padding: 0; font-weight: 700; font-size: var(--mm-text-sm); }
    .opt { display: flex; align-items: center; gap: var(--mm-space-3); min-height: var(--mm-touch); font-size: var(--mm-text-sm); cursor: pointer; }
    .opt input { width: 20px; height: 20px; flex-shrink: 0; margin: 0; accent-color: var(--mm-primary-strong); }
    .details { display: flex; flex-direction: column; gap: var(--mm-space-2); font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); }
    textarea { resize: none; }
    .err { margin: 0; color: var(--mm-danger); font-size: var(--mm-text-sm); }
    .err:empty { display: none; }
  `,
})
export class ReportDialogComponent {
  /** O que vai junto, dito antes de enviar. */
  protected copies(t: ReportTarget): string {
    const p = this.data.person(t.personId);
    const what = t.postId ? 'do recado' : [p?.photo && 'da foto de perfil', p?.moodPhoto && 'da foto do humor'].filter(Boolean).join(' e ');
    return what ? ` Uma cópia ${what} vai junto, pra quem for analisar.` : '';
  }

  /** null = fechado. */
  readonly target = input<ReportTarget | null>(null);
  /** O último alvo fica no diálogo enquanto ele fecha, senão o conteúdo some antes da caixa. */
  protected readonly shown = linkedSignal<ReportTarget | null, ReportTarget | null>({
    source: this.target,
    computation: (t, prev) => t ?? prev?.value ?? null,
  });
  readonly closed = output<void>();
  /** Denúncia enviada; `blocked` diz se a pessoa também foi bloqueada. */
  readonly sent = output<{ blocked: boolean }>();

  protected readonly data = inject(DataService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly reasons = REPORT_REASONS;
  protected readonly max = REPORT_MAX_DETAILS;
  protected readonly reason = signal<ReportReason | null>(null);
  protected readonly details = signal('');
  protected readonly block = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** Se a denúncia foi e só o bloqueio falhou, tentar de novo não manda a denúncia duas vezes. */
  private reported = false;

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.target()) {
        this.reason.set(null);
        this.details.set('');
        this.block.set(true);
        this.error.set('');
        this.reported = false;
        if (!el.open) el.showModal();
      } else if (el.open) el.close();
    });
  }

  protected async send(t: ReportTarget): Promise<void> {
    const reason = this.reason();
    if (!reason || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (!this.reported) await this.data.report({ ...t, reason, details: this.details() });
      this.reported = true;
      const blocked = this.block();
      if (blocked) await this.data.blockPerson(t.personId, t.personName);
      this.sent.emit({ blocked });
      this.dialog().nativeElement.close();
    } catch (e) {
      console.warn('[denúncia]', e);
      this.error.set(this.reported ? 'A denúncia foi enviada, mas não deu pra bloquear. Tenta de novo?' : errorText(e, 'Não deu pra enviar agora. Tenta de novo?'));
    } finally {
      this.busy.set(false);
    }
  }
}
