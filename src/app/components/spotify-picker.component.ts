import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, linkedSignal, output, viewChild } from '@angular/core';
import { ButtonComponent, SkeletonComponent, SkeletonGroupComponent, SpotifyLogoComponent } from '../../lib/ui';
import { SpotifyLoginService, SpotifyNotice, SpotifyStep } from '../core/spotify/spotify-login.service';

const NOTICES: Record<SpotifyNotice, { title: string; text: string; retry: boolean }> = {
  cancelou: { title: 'O Spotify não foi conectado', text: 'Tudo bem. Você pode tentar de novo, escrever o nome da música ou colar o link.', retry: true },
  conta: { title: 'Sua conta ainda não foi liberada', text: 'O Spotify ainda não liberou a sua conta aqui. Você pode escrever o nome da música ou colar o link.', retry: false },
  vazia: { title: 'Ainda não tem lista', text: 'O Spotify ainda não tem músicas suficientes suas pra montar a lista. Você pode escrever o nome da música ou colar o link.', retry: false },
  internet: { title: 'Sem resposta do Spotify', text: 'Confere a internet e tenta de novo. Se preferir, escreve o nome da música.', retry: true },
  espera: { title: 'Muita gente pedindo agora', text: 'O Spotify pediu pra esperar um pouco. Tenta de novo daqui a alguns minutos, ou escreve o nome da música.', retry: true },
  erro: { title: 'Não deu pra entrar no Spotify', text: 'Tenta de novo. Se continuar, você pode escrever o nome da música ou colar o link.', retry: true },
};

/** Janela do login do Spotify: esperando, a lista das mais ouvidas, ou o que deu errado e a saída. */
@Component({
  selector: 'mm-spotify-picker',
  imports: [ButtonComponent, SkeletonComponent, SkeletonGroupComponent, SpotifyLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg aria-labelledby="spotify-titulo" (close)="login.close()">
      <header>
        <h2 class="mm-h2" id="spotify-titulo" tabindex="-1">{{ title() }}</h2>
        <mm-spotify-logo />
      </header>
      @switch (shown()) {
        @case ('entrando') {
          <p class="mm-muted" role="status">Entra na sua conta na tela do Spotify. Depois você volta pra cá.</p>
          <mm-button variant="ghost" (click)="dlg.close()">Cancelar</mm-button>
        }
        @case ('lendo') {
          <mm-skeleton-group label="Buscando suas músicas">
            @for (i of [1, 2, 3, 4]; track i) {
              <div class="song"><span class="cover"><mm-skeleton shape="block" width="48px" height="48px" /></span><span class="text"><mm-skeleton width="9em" /><mm-skeleton width="6em" /></span></div>
            }
          </mm-skeleton-group>
        }
        @case ('lista') {
          <p class="mm-muted">Toca na sua favorita. Só ela fica guardada, quando você salvar.</p>
          <ul>
            @for (s of login.songs(); track s.id) {
              <li>
                <button type="button" class="song" data-haptic (click)="choose(s.id)">
                  <span class="cover" aria-hidden="true">
                    @if (s.cover) {
                      <img [src]="s.cover" alt="" width="48" height="48" loading="lazy" referrerpolicy="no-referrer" (error)="$any($event.target).hidden = true" />
                    }
                  </span>
                  <span class="text"><span class="name">{{ s.name }}</span><span class="artist">{{ s.artists }}</span></span>
                </button>
              </li>
            }
          </ul>
          <footer>
            <a href="https://open.spotify.com/" target="_blank" rel="noopener noreferrer">Abrir o Spotify</a>
            <mm-button variant="ghost" (click)="dlg.close()">Fechar</mm-button>
          </footer>
        }
        @case ('aviso') {
          <p role="alert">{{ notice().text }}</p>
          <div class="mm-row">
            @if (notice().retry) {
              <mm-button (click)="retry.emit()">Tentar de novo</mm-button>
            }
            <mm-button [variant]="notice().retry ? 'secondary' : 'primary'" (click)="dlg.close(); write.emit()">Escrever ou colar o link</mm-button>
          </div>
        }
      }
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box; width: min(440px, calc(100vw - 32px)); max-height: calc(var(--mm-screen-h) - 32px); overflow: auto;
      padding: var(--mm-space-5); border: var(--mm-border-width) solid var(--mm-card-border); border-radius: var(--mm-radius-md);
      background: var(--mm-surface); color: var(--mm-text); box-shadow: var(--mm-shadow-md);
      /* O mesmo movimento do mm-report-dialog. */
      opacity: 0; transform: translateY(8px) scale(0.95);
      transition: opacity var(--mm-duration) var(--mm-ease), transform var(--mm-duration) var(--mm-ease),
        overlay var(--mm-duration) allow-discrete, display var(--mm-duration) allow-discrete;
    }
    dialog[open] { display: flex; flex-direction: column; gap: var(--mm-space-3); opacity: 1; transform: none; transition-duration: 200ms; }
    dialog:focus-visible, h2:focus-visible { outline: none; }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0);
      transition: background-color var(--mm-duration) var(--mm-ease), overlay var(--mm-duration) allow-discrete, display var(--mm-duration) allow-discrete;
    }
    dialog[open]::backdrop { background: rgba(0, 0, 0, 0.5); transition-duration: 200ms; }
    @starting-style {
      dialog[open] { opacity: 0; transform: translateY(8px) scale(0.95); }
      dialog[open]::backdrop { background: rgba(0, 0, 0, 0); }
    }
    header { display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-4); }
    h2, p { margin: 0; }
    p { font-size: var(--mm-text-sm); }
    ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; }
    .song {
      display: flex; align-items: center; gap: var(--mm-space-3); box-sizing: border-box; width: 100%; padding: var(--mm-space-2) 0;
      border: 0; background: none; color: inherit; font: inherit; text-align: left; border-radius: var(--mm-radius-sm);
    }
    button.song { cursor: pointer; transition: transform var(--mm-duration) var(--mm-ease); }
    button.song:active { transform: scale(var(--mm-press-wide)); }
    .cover { flex-shrink: 0; width: 48px; height: 48px; border-radius: 4px; overflow: hidden; background: var(--mm-surface-raised); }
    .cover img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .text { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
    .name { font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); line-height: 1.3; }
    .artist { font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    footer { display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-3); }
    footer a { display: inline-flex; align-items: center; min-height: var(--mm-touch); font-size: var(--mm-text-sm); font-weight: 700; color: var(--mm-primary-strong); }
  `,
})
export class SpotifyPickerComponent {
  protected readonly login = inject(SpotifyLoginService);
  /** Id da música escolhida. */
  readonly picked = output<string>();
  readonly retry = output<void>();
  /** A pessoa prefere escrever ou colar o link. */
  readonly write = output<void>();

  /** O último passo fica na janela enquanto ela fecha, senão o conteúdo some antes da caixa. */
  protected readonly shown = linkedSignal<SpotifyStep, SpotifyStep>({
    source: this.login.step,
    computation: (s, prev) => (s === 'fechado' ? (prev?.value ?? s) : s),
  });
  protected readonly notice = computed(() => NOTICES[this.login.notice()]);
  protected readonly title = computed(() => {
    switch (this.shown()) {
      case 'lista': return 'Suas mais ouvidas';
      case 'lendo': return 'Buscando suas músicas';
      case 'aviso': return this.notice().title;
      default: return 'Abrindo o Spotify';
    }
  });
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const step = this.login.step();
      const el = this.dialog().nativeElement;
      if (step === 'fechado') {
        if (el.open) el.close();
        return;
      }
      if (!el.open) el.showModal();
      // A cada passo o que estava em foco some da tela: o título novo é lido e a lista começa do alto.
      el.querySelector('h2')?.focus();
      el.scrollTop = 0;
    });
  }

  protected choose(id: string): void {
    this.dialog().nativeElement.close();
    this.picked.emit(id);
  }
}
