import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { PullRefreshComponent, Tab, TabBarComponent } from '../../lib/ui';
import { MascoteComponent } from '../../lib/ui/mascote/mascote.component';
import { DataService } from '../core/data.service';
import { refreshData } from '../core/refresh';
import { HabitsService } from '../core/habits/habits.service';
import { ToastService } from '../core/toast.service';

@Component({
  selector: 'mm-shell',
  imports: [RouterOutlet, TabBarComponent, PullRefreshComponent, MascoteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app mm-shell" [class.typing]="typing()" (focusin)="onFocus()" (focusout)="onBlur()">
      <!-- Puxar para recarregar só nas listas (Hoje, Pessoas e a página de cada pessoa, com o mural). -->
      <mm-pull-refresh [enabled]="pullable()" [action]="refresh" (failed)="toast.show('Não deu para atualizar agora. Tenta de novo daqui a pouco.')" />
      <main class="content" [class.wide]="active() === 'habitos'"><router-outlet /></main>
      <div class="toast" role="status" aria-live="polite">
        @if (toast.message(); as m) { <span class="pill" animate.leave="out">{{ m }}</span> }
      </div>
      <div class="tabs"><p class="brand" aria-hidden="true"><mm-mascote state="acesa" [size]="32" />Círculo</p><mm-tab-bar [tabs]="tabs()" [active]="active()" (activeChange)="go($event)" (reselect)="backToTop($event)" /></div>
    </div>
  `,
  styles: `
    .app { margin: 0 auto; min-height: var(--mm-screen-h); display: flex; flex-direction: column; position: relative; --mm-tabs-h: calc(72px + env(safe-area-inset-bottom)); }
    .app.typing { --mm-tabs-h: 0px; }
    .content { flex: 1; }
    /* Nome próprio na transição de tela (styles.scss): as abas e o aviso ficam parados enquanto o conteúdo troca. */
    .tabs {
      position: sticky; bottom: 0; view-transition-name: mm-tabs;
      /*
        A sombra de cima da barra é um degradê dentro desta caixa (26px a mais no topo), e não um box-shadow:
        no iPhone, quem tem nome na transição e sombra pra fora da caixa sai cortado durante o deslize.
        A faixa do degradê não pega toque, pra não cobrir o botão que fica logo acima.
      */
      --mm-shadow-up: none; margin-top: -26px; padding-top: 26px; pointer-events: none;
      background: var(--mm-shadow-up-fade) top / 100% 26px no-repeat;
    }
    .tabs mm-tab-bar { display: block; padding-bottom: env(safe-area-inset-bottom); background: var(--mm-surface); pointer-events: auto; }
    /* Indo pra uma tela sem abas (ou voltando dela), a barra desliza junto com a tela. Ver core/nav-transition.ts. */
    :host-context(html[data-mm-nav-tabs]) .tabs { view-transition-name: none; }
    /*
      Com o teclado aberto (campo de texto focado), a barra presa subiria junto: enquanto digita, ela fica solta no fim da página.
      Não dá pra usar display: none: a página encolheria na hora do foco e, rolada até o fim, a tela pulava
      e o iPhone deixava o campo atrás do teclado.
    */
    .app.typing .tabs { position: relative; }
    .toast {
      position: fixed; left: 50%; transform: translateX(-50%); z-index: 10; display: grid;
      bottom: calc(80px + env(safe-area-inset-bottom)); pointer-events: none; view-transition-name: mm-toast;
    }
    /*
      Com barra de ação na tela (Salvar, Compartilhar), o aviso sobe --mm-toast-lift (styles.scss) e não cobre o botão.
      Vai em "translate" pra não brigar com o "transform" da entrada e da saída.
    */
    .pill {
      grid-area: 1 / 1; padding: var(--mm-space-3) var(--mm-space-4); border-radius: var(--mm-radius-pill);
      background: var(--mm-text); color: var(--mm-bg); font-size: var(--mm-text-sm); font-weight: 700; width: max-content; max-width: calc(100vw - 2 * var(--mm-space-4)); box-sizing: border-box; text-align: center; text-wrap: balance;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16); animation: pop 200ms var(--mm-ease);
      translate: 0 calc(-1 * var(--mm-toast-lift, 0px)); transition: translate 200ms var(--mm-ease);
    }
    /* Saída mais curta que a entrada; o Angular só tira o aviso da tela quando ela termina. */
    .pill.out { animation: pop-out var(--mm-duration) var(--mm-ease) forwards; }
    .brand { display: none; }
    /* Desktop (Design, identidade 20/12). Até 599: coluna inteira; 600 a 999: coluna de 640 no meio. */
    @media (min-width: 600px) { .app { max-width: 640px; } }
    /* A partir de 1000: abas numa lateral fixa de 240 px e o conteúdo até 1040 px no espaço que sobra. */
    @media (min-width: 1000px) {
      .app { max-width: none; display: grid; grid-template-columns: 240px minmax(0, 1fr); align-items: start; --mm-tabs-h: 0px; }
      .content, mm-pull-refresh { grid-column: 2; grid-row: 1; }
      .content { inline-size: 100%; max-inline-size: calc(1040px + 2 * var(--mm-page-pad, 24px)); margin-inline: auto; padding-inline: calc(48px - var(--mm-page-pad, 24px)); box-sizing: border-box; }
      .tabs {
        grid-column: 1; grid-row: 1; position: sticky; top: 0; block-size: var(--mm-screen-h); margin: 0; padding: var(--mm-space-6) 0;
        box-sizing: border-box; background: var(--mm-surface); border-inline-end: var(--mm-border-width) solid var(--mm-border); pointer-events: auto;
      }
      .tabs mm-tab-bar { padding: 0; }
      .brand { display: flex; align-items: center; gap: var(--mm-space-3); margin: 0 0 var(--mm-space-6); padding: 0 var(--mm-space-5); font: var(--mm-weight-heading) 1.375rem/1 var(--mm-font-heading); color: var(--mm-text); }
      .toast { left: calc(50% + 120px); bottom: var(--mm-space-6); }
    }
    @keyframes pop { from { opacity: 0; transform: translateY(8px); } }
    @keyframes pop-out { to { opacity: 0; transform: translateY(8px); } }
  `,
})
export class ShellPage {
  protected readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly data = inject(DataService);
  private readonly habits = inject(HabitsService);

  /** Pessoas ganha um contador enquanto tem pedido de conexão esperando resposta. */
  protected readonly tabs = computed<Tab[]>(() => {
    const requests = this.data.incomingRequests().length;
    return [
      { id: 'habitos', label: 'Hábitos', icon: 'habitos' },
      {
        id: 'pessoas', label: 'Pessoas', icon: 'pessoas',
        badge: requests, badgeLabel: requests === 1 ? '1 pedido recebido' : `${requests} pedidos recebidos`,
      },
      { id: 'convidar', label: 'Adicionar', icon: 'adicionar' },
      { id: 'perfil', label: 'Perfil', icon: 'perfil' },
    ];
  });

  protected readonly active = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.section()),
    ),
    { initialValue: this.section() },
  );

  /** Telas de lista: nelas, puxar do topo recarrega. */
  protected readonly pullable = computed(() => (this.active() === 'habitos' || this.active() === 'pessoas') && !this.typing());
  protected readonly refresh = () => (this.active() === 'habitos' ? Promise.all([refreshData(this.data), this.habits.open(true)]).then(() => undefined) : refreshData(this.data));

  /** Tem campo de texto focado (teclado aberto no celular). */
  protected readonly typing = signal(false);
  private blurTimer?: ReturnType<typeof setTimeout>;

  protected onFocus(): void {
    // O botão tocado também recebe foco: sem isto ele cortaria a espera do onBlur.
    if (!isTextField(document.activeElement)) return;
    clearTimeout(this.blurTimer);
    this.typing.set(true);
  }

  /**
   * A barra só volta um pouco depois do campo perder o foco: se voltasse na hora,
   * o layout mudaria no meio do toque e o botão tocado (ex.: "Adicionar") perderia o clique.
   */
  protected onBlur(): void {
    clearTimeout(this.blurTimer);
    this.blurTimer = setTimeout(() => this.typing.set(isTextField(document.activeElement)), 300);
  }

  protected go(id: string): void {
    this.router.navigate(['/', id]);
  }

  /** Tocar na aba aberta volta pro começo dela: da página de alguém pra lista, ou pro topo da tela. */
  protected async backToTop(id: string): Promise<void> {
    await this.router.navigate(['/', id]);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  }

  private section(): string {
    return this.router.url.split('/')[1]?.split('?')[0] || 'habitos';
  }
}

const NOT_TEXT = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color']);
function isTextField(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !NOT_TEXT.has(el.type);
}
