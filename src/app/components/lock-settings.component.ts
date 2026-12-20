import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ButtonComponent } from '../../lib/ui';
import { HapticsService } from '../core/haptics.service';
import { ToastService } from '../core/toast.service';
import { WidgetService } from '../core/widget.service';

type Ask = 'recado' | 'desenho' | 'papel';

const WARNING: Readonly<Record<Ask, { title: string; text: string; yes: string }>> = {
  recado: {
    title: 'Mostrar recado com o celular bloqueado?',
    text: 'Qualquer pessoa que pegar seu celular vai ler o último recado sem desbloquear.',
    yes: 'Mostrar',
  },
  desenho: {
    title: 'Mostrar desenho com o celular bloqueado?',
    text: 'Qualquer pessoa que pegar seu celular vai ver o último desenho sem desbloquear.',
    yes: 'Mostrar',
  },
  papel: {
    title: 'Usar o desenho na tela de bloqueio?',
    text: 'Isso troca o papel de parede atual da sua tela de bloqueio. O Círculo não guarda o antigo: para voltar, escolha de novo nos ajustes do celular. O desenho continua lá mesmo se ele for apagado ou se você sair do app, e qualquer pessoa que pegar o celular vê.',
    yes: 'Trocar',
  },
};

/** Perfil, "Tela de bloqueio": só existe nos apps. Recado e desenho começam desligados, e ligar passa por um aviso. */
@Component({
  selector: 'mm-lock-settings',
  imports: [ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 class="mm-h2" id="bloqueio-titulo">Tela de bloqueio</h2>
    <div class="box" role="group" aria-labelledby="bloqueio-titulo">
      @if (widget.android) {
        <button type="button" role="switch" data-haptic [attr.aria-checked]="widget.lockCard()" [disabled]="busy()" (click)="toggleCard()">
          <span>Humor do par<small>Um aviso sem som com o humor de hoje. Muda quando você abre o app e some à meia-noite.</small></span>
          <span class="track" aria-hidden="true"></span>
        </button>
      } @else {
        <div class="row"><span>Humor do par<small>Sempre aparece, se você puser o widget na tela de bloqueio.</small></span></div>
      }
      @if (extras()) {
        <button type="button" role="switch" data-haptic [attr.aria-checked]="widget.lockNote()" (click)="toggle('recado')">
          <span>Recado do mural<small>{{ widget.lockNote() ? 'Aparece sem desbloquear' : 'Desligado' }}</small></span>
          <span class="track" aria-hidden="true"></span>
        </button>
        <button type="button" role="switch" data-haptic [attr.aria-checked]="widget.lockDrawing()" (click)="toggle('desenho')">
          <span>Desenho<small>{{ widget.lockDrawing() ? 'Aparece sem desbloquear' : 'Desligado' }}</small></span>
          <span class="track" aria-hidden="true"></span>
        </button>
      }
      @if (widget.android && widget.hasDrawing()) {
        <button type="button" (click)="open('papel')">
          <span>Último desenho como papel de parede<small>Só na tela de bloqueio. Não troca sozinho quando chega outro.</small></span>
        </button>
      }
    </div>

    <dialog #dlg aria-labelledby="bloqueio-aviso" aria-describedby="bloqueio-texto">
      <h2 class="mm-h2" id="bloqueio-aviso">{{ warning().title }}</h2>
      <p id="bloqueio-texto">{{ warning().text }}</p>
      <div class="actions">
        <mm-button variant="secondary" [disabled]="busy()" (click)="dlg.close()">Agora não</mm-button>
        <mm-button [loading]="busy()" (click)="accept()">{{ warning().yes }}</mm-button>
      </div>
    </dialog>
  `,
  styles: `
    :host { display: contents; }
    .box {
      overflow: hidden; border-radius: var(--mm-radius-md); border: var(--mm-border-width) solid var(--mm-card-border);
      background: var(--mm-surface); box-shadow: var(--mm-shadow-sm);
    }
    .box > * {
      box-sizing: border-box; width: 100%; min-height: 56px; padding: var(--mm-space-2) var(--mm-space-4);
      display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-3);
      border: 0; background: none; color: var(--mm-text); font: inherit; font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); text-align: left;
    }
    .box > * + * { border-top: 1px solid var(--mm-card-border); }
    .box button { cursor: pointer; }
    .box button:focus-visible { outline-offset: -3px; }
    small { display: block; font-size: 0.75rem; font-weight: 400; color: var(--mm-text-muted); }
    .track {
      position: relative; width: 46px; height: 28px; flex-shrink: 0; border-radius: var(--mm-radius-pill);
      background: var(--mm-text-muted); transition: background var(--mm-duration) var(--mm-ease);
    }
    .track::after {
      content: ''; position: absolute; top: 4px; left: 4px; width: 20px; height: 20px; border-radius: 50%;
      background: var(--mm-surface); transition: transform 220ms var(--mm-ease);
    }
    [aria-checked='true'] .track { background: var(--mm-primary-strong); }
    [aria-checked='true'] .track::after { transform: translateX(18px); }
    dialog {
      box-sizing: border-box; width: min(400px, calc(100vw - 32px)); max-height: calc(var(--mm-screen-h) - 32px); overflow: auto;
      padding: var(--mm-space-5); border: var(--mm-border-width) solid var(--mm-card-border); border-radius: var(--mm-radius-md);
      background: var(--mm-surface); color: var(--mm-text); box-shadow: var(--mm-shadow-md);
    }
    dialog:focus-visible { outline: none; }
    dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
    dialog h2 { margin: 0; }
    dialog p { margin: var(--mm-space-3) 0 var(--mm-space-4); font-size: var(--mm-text-sm); }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--mm-space-3); }
  `,
})
export class LockSettingsComponent {
  protected readonly widget = inject(WidgetService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly busy = signal(false);
  private readonly ask = signal<Ask>('recado');
  protected readonly warning = computed(() => WARNING[this.ask()]);
  /** No Android sem widget de bloqueio, recado e desenho só têm onde aparecer com o aviso ligado. */
  protected readonly extras = computed(() => this.widget.lockWidget() || this.widget.lockCard());

  protected async toggleCard(): Promise<void> {
    if (this.widget.lockCard()) return this.widget.lockCard.set(false);
    this.busy.set(true);
    try {
      if (!(await this.widget.turnCardOn())) this.toast.show('Pra mostrar, deixe o Círculo mandar avisos nos ajustes do celular.');
    } catch {
      this.toast.show('Não deu pra ligar agora. Tenta de novo?');
    } finally {
      this.busy.set(false);
    }
  }

  /** Desligar é direto; ligar pergunta antes. */
  protected toggle(what: 'recado' | 'desenho'): void {
    const on = what === 'recado' ? this.widget.lockNote : this.widget.lockDrawing;
    if (on()) on.set(false);
    else this.open(what);
  }

  protected open(what: Ask): void {
    this.ask.set(what);
    this.dialog().nativeElement.showModal();
  }

  protected async accept(): Promise<void> {
    const what = this.ask();
    if (what === 'recado') this.widget.lockNote.set(true);
    if (what === 'desenho') this.widget.lockDrawing.set(true);
    if (what === 'papel') {
      this.busy.set(true);
      try {
        await this.widget.useDrawingAsWallpaper();
        this.haptics.success();
        this.toast.show('Pronto: o desenho está na tela de bloqueio.');
      } catch {
        this.toast.show('Não deu pra trocar o papel de parede neste celular.');
      } finally {
        this.busy.set(false);
      }
    }
    this.dialog().nativeElement.close();
  }
}
