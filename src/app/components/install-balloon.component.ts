import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ButtonComponent } from '../../lib/ui';
import { InstallService } from '../core/install.service';

/** O sorrisinho explica, num balão, como pôr o Círculo na tela de início. Regras de quando aparece: InstallService. */
@Component({
  selector: 'mm-install-balloon',
  imports: [ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (install.visible()) {
      <section class="wrap" aria-labelledby="instalar-titulo">
        <svg class="face" viewBox="0 0 128 128" width="44" height="44" aria-hidden="true">
          <circle cx="64" cy="64" r="64" fill="var(--mm-primary)" />
          <g fill="var(--mm-on-primary)"><circle cx="40.8" cy="49.5" r="7.1" /><circle cx="87.2" cy="49.5" r="7.1" /></g>
          <path d="M38.2 78.9a29.9 29.9 0 0 0 51.6 0" fill="none" stroke="var(--mm-on-primary)" stroke-width="7" />
        </svg>
        <div class="balloon">
          <h2 id="instalar-titulo">Me põe na sua {{ ios ? 'Tela de Início' : 'tela inicial' }}?</h2>
          <p>Fico lá igual um app e abro em tela cheia, sem a barra do navegador.</p>
          @if (install.oneTap()) {
            <mm-button (click)="install.install()">Adicionar</mm-button>
          } @else {
            <ol>
              @switch (install.way) {
                @case ('ios') {
                  <li>Toca em <b>Compartilhar</b> <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 6.5 12 3l4 3.5M8 10H6v11h12V10h-2" /></svg>. Se não achar, abre antes o menu <svg class="ico" viewBox="0 0 24 24" role="img" aria-label="de três linhas"><path d="M4 7h16M4 12h16M4 17h10" /></svg> ou <b aria-label="de três pontos">•••</b>, do lado do endereço.</li>
                  <li>Escolhe <b>Adicionar à Tela de Início</b>. Pode estar em <b>Ver Mais</b>.</li>
                  <li>Toca em <b>Adicionar</b>.</li>
                }
                @case ('android') {
                  <li>Abre o menu do navegador, o <b aria-label="botão de três pontos">⋮</b>.</li>
                  <li>Escolhe <b>Adicionar à tela inicial</b> ou <b>Instalar</b>.</li>
                  <li>Confirma, e pronto.</li>
                }
                @default {
                  <li>Aqui dentro não dá. Abre o menu e escolhe abrir no <b>{{ ios ? 'Safari' : 'Chrome' }}</b>.</li>
                  <li>Lá eu te mostro o resto.</li>
                }
              }
            </ol>
          }
          @if (install.way === 'ios') {
            <p class="note">Na primeira vez que abrir por lá, entra na sua conta de novo.</p>
          }
          <button type="button" class="close" aria-label="Fechar" (click)="install.dismiss()">
            <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      </section>
    }
  `,
  styles: `
    /* Sem balão, a caixa não existe: senão sobraria o respiro dela no meio da tela. */
    :host { display: contents; }
    .wrap { display: flex; align-items: flex-start; gap: var(--mm-space-4); }
    .face { flex-shrink: 0; margin-top: var(--mm-space-2); }
    .balloon {
      position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--mm-space-2);
      padding: var(--mm-space-4); border-radius: var(--mm-radius-md);
      background: var(--mm-surface-raised); font-size: var(--mm-text-sm);
      transform-origin: 0 30px; animation: balloon-in 240ms var(--mm-ease);
    }
    /* A pontinha do balão, saindo do lado do rosto. */
    .balloon::before {
      content: ''; position: absolute; left: -9px; top: 22px; width: 10px; height: 16px;
      background: inherit; clip-path: polygon(0 50%, 100% 0, 100% 100%);
    }
    h2 { margin: 0; padding-right: var(--mm-space-8); font: inherit; font-size: var(--mm-text-md); font-weight: 700; line-height: 1.3; }
    p { margin: 0; }
    ol { margin: 0; padding-left: 1.3em; display: flex; flex-direction: column; gap: var(--mm-space-1); }
    .note { color: var(--mm-text-muted); font-size: var(--mm-text-xs); }
    .ico {
      width: 18px; height: 18px; vertical-align: -3px; fill: none; stroke: currentColor;
      stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
    }
    .close {
      position: absolute; top: 2px; right: 2px; width: var(--mm-touch); height: var(--mm-touch);
      display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%;
      background: transparent; color: var(--mm-text-muted); cursor: pointer;
    }
    @keyframes balloon-in { from { opacity: 0; transform: scale(0.95); } }
  `,
})
export class InstallBalloonComponent {
  protected readonly install = inject(InstallService);
  protected readonly ios = this.install.way?.startsWith('ios') ?? false;
}
