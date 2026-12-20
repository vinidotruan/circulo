import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';

/** Desenhos de linha da barra (24x24, herdam a cor do texto). */
const ICONS = {
  // Rostinho sorrindo: marcar o humor
  humor: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M8.5 14.2c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8', 'M9 9.5v.6', 'M15 9.5v.6'],
  galeria: ['M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4Z', 'm4.5 17 4.6-4.6a1.5 1.5 0 0 1 2.1 0L18.5 19.5', 'M15.5 8.5v.01'],
  pessoas: ['M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z', 'M2.8 19.5c.3-3 2.8-5 6.2-5s5.9 2 6.2 5', 'M15.8 4.9a3.5 3.5 0 0 1 0 6.2', 'M18 14.9c1.9.8 3 2.5 3.2 4.6'],
  adicionar: ['M10 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z', 'M3.5 19.5c.3-3 2.9-5 6.5-5 1.5 0 2.8.3 3.9.9', 'M18.5 14v6', 'M15.5 17h6'],
  habitos: ['M5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-12A1.5 1.5 0 0 1 5.5 5Z', 'M4 9.5h16', 'M8.5 3v4', 'M15.5 3v4', 'm9 15 2 2 4-4'],
  perfil: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z', 'M6.3 18.9c.9-2.1 3-3.4 5.7-3.4s4.8 1.3 5.7 3.4'],
} as const;

export type TabIcon = keyof typeof ICONS;

export interface Tab {
  id: string;
  label: string;
  icon: TabIcon;
  /** Número pra chamar atenção (ex.: pedidos recebidos). 0 ou vazio não mostra nada. */
  badge?: number;
  /** O que o número quer dizer, pro leitor de tela (ex.: "2 pedidos novos"). */
  badgeLabel?: string;
}

export const DEFAULT_TABS: Tab[] = [
  { id: 'hoje', label: 'Hoje', icon: 'humor' },
  { id: 'galeria', label: 'Galeria', icon: 'galeria' },
  { id: 'pessoas', label: 'Pessoas', icon: 'pessoas' },
  { id: 'convidar', label: 'Convidar', icon: 'adicionar' },
];

@Component({
  selector: 'mm-tab-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Navegação principal">
      @for (t of tabs(); track t.id) {
        <button
          type="button"
          [class.on]="active() === t.id"
          [attr.aria-current]="active() === t.id ? 'page' : null"
          [attr.data-haptic]="active() === t.id ? null : ''"
          (click)="pick(t.id)"
        >
          <span class="icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              @for (d of icons[t.icon]; track $index) { <path [attr.d]="d" /> }
            </svg>
            @if (t.badge) {
              <span class="badge" aria-hidden="true">{{ t.badge > 9 ? '9+' : t.badge }}</span>
            }
          </span>
          <span class="label">{{ t.label }}</span>
          @if (t.badge) {
            <span class="mm-sr-only">, {{ t.badgeLabel ?? t.badge }}</span>
          }
        </button>
      }
    </nav>
  `,
  styles: `
    nav {
      display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr);
      gap: var(--mm-space-1); padding: var(--mm-space-2);
      border-top: var(--mm-border-width) solid var(--mm-card-border); background: var(--mm-surface);
      box-shadow: var(--mm-shadow-up);
    }
    button {
      position: relative; min-width: 0; min-height: 54px; padding: 0;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      background: none; border: 0; border-radius: var(--mm-radius-sm);
      font: inherit; color: var(--mm-text-muted); cursor: pointer;
      transition: color var(--mm-duration) var(--mm-ease);
    }
    .icon {
      position: relative; isolation: isolate; width: 60px; height: 32px; display: grid; place-items: center;
      transition: transform var(--mm-duration) var(--mm-ease);
    }
    /* A pílula atrás do ícone abre do meio pras pontas quando a aba fica ativa. */
    .icon::before {
      content: ''; position: absolute; inset: 0; z-index: -1; border-radius: var(--mm-radius-pill);
      background: var(--mm-primary); opacity: 0; transform: scaleX(0.4);
      transition: transform 240ms var(--mm-ease), opacity var(--mm-duration) var(--mm-ease);
    }
    .label { max-width: 100%; font-size: 0.75rem; line-height: 1.2; font-weight: var(--mm-weight-label); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (hover: hover) {
      button:hover:not(.on) { color: var(--mm-text); }
    }
    /* Fora da escala --mm-press de propósito: só o ícone (24 px) encolhe, e com 0,96 não dá pra ver. */
    button:active .icon { transform: scale(0.88); }
    button.on { color: var(--mm-text); }
    button.on .icon { color: var(--mm-on-primary); }
    button.on .icon::before { opacity: 1; transform: none; }
    button.on svg { animation: hop 180ms var(--mm-ease); }
    button.on .label { font-weight: 700; }
    .badge {
      position: absolute; top: -3px; left: calc(50% + 5px); box-sizing: border-box; min-width: 18px; height: 18px; padding: 0 5px;
      border-radius: 9px; background: var(--mm-primary-strong); color: var(--mm-surface); box-shadow: 0 0 0 2px var(--mm-surface);
      font-size: 0.6875rem; font-weight: 700; line-height: 18px; text-align: center; animation: pop 200ms var(--mm-ease);
    }
    /* Desktop: a barra vira a lista lateral do shell (itens de 44 px, ícone 22, pílula na linha toda). */
    @media (min-width: 1000px) {
      nav { grid-auto-flow: row; grid-auto-columns: auto; align-content: start; gap: var(--mm-space-1); padding: 0 var(--mm-space-3); border: 0; box-shadow: none; }
      button { flex-direction: row; justify-content: flex-start; gap: var(--mm-space-3); min-height: 44px; padding: 0 var(--mm-space-3); isolation: isolate; }
      button::before {
        content: ''; position: absolute; inset: 0; z-index: -1; border-radius: var(--mm-radius-pill);
        background: var(--mm-primary); opacity: 0; transform: scaleX(0.9); transition: transform 240ms var(--mm-ease), opacity var(--mm-duration) var(--mm-ease);
      }
      button.on::before { opacity: 1; transform: none; }
      button.on { color: var(--mm-on-primary); }
      .icon { position: static; width: 22px; height: 22px; }
      .icon::before { display: none; }
      .icon svg { width: 22px; height: 22px; }
      .label { font-size: 0.9375rem; }
      /* Selo na ponta direita da linha, centrado na altura (colado no ícone, encostava no texto). */
      .badge { top: calc(50% - 9px); left: auto; right: var(--mm-space-3); }
      button:active .icon { transform: none; }
      button:active { transform: scale(0.98); }
    }
    @keyframes hop { 40% { transform: translateY(-2px); } }
    @keyframes pop { from { opacity: 0; transform: scale(0.9); } }
  `,
})
export class TabBarComponent {
  readonly tabs = input<Tab[]>(DEFAULT_TABS);
  readonly active = model('hoje');
  /** Tocou na aba que já está aberta: o app volta pro começo dela. */
  readonly reselect = output<string>();

  protected readonly icons = ICONS;

  protected pick(id: string): void {
    if (this.active() === id) this.reselect.emit(id);
    else this.active.set(id);
  }
}
