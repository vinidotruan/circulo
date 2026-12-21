import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { returnPath } from '../core/auth/auth.guard';
import { AuthService } from '../core/auth/auth.service';
import { AuthError, AuthUser, NEW_ACCOUNT } from '../core/auth/auth.types';
import { APP_CONFIG, DemoAccount, PRIVACY_URL } from '../core/config';
import { KeysService } from '../core/e2e/keys.service';
import { parseInvite } from '../core/invite.service';
import { ThemeService } from '../core/theme.service';
import { MascoteComponent } from '../../lib/ui/mascote/mascote.component';

@Component({
  selector: 'mm-login-page',
  imports: [MascoteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="wrap">
      <div class="hero">
        <div class="cats" aria-hidden="true">
          <mm-mascote state="acesa" [size]="72" />
        </div>
        <h1 class="title">Círculo</h1>
        @if (!invite) { <p class="tag">Hábitos em poucos toques, sozinho ou em dupla.</p> }
      </div>

      @if (invite) {
        <section class="invite" role="note" aria-label="Convite">
          <strong>Você recebeu um convite{{ invite.relation ? ' de ' + invite.relation : '' }}</strong>
          @if (mode() === 'entrar') {
            <span>Entra na sua conta pra ver de quem é e aceitar.</span>
          } @else if (invite.relation) {
            <span>Criando a conta por aqui, você já aceita: vocês ficam conectados: cada um vê o nome e a foto do outro e pode chamar para um hábito em dupla. Na dupla, os dois veem o hábito e em quais dias cada um fez, nunca quanto.</span>
          } @else {
            <span>Cria a conta pra ver de quem é e aceitar.</span>
          }
        </section>
      }

      <form #form class="actions" (submit)="$event.preventDefault(); submit(form)">
        <div class="seg" [class.criar]="mode() === 'criar'" role="group" aria-label="Entrar ou criar conta">
          <button type="button" [attr.aria-pressed]="mode() === 'entrar'" [attr.data-haptic]="mode() === 'entrar' ? null : ''" (click)="setMode('entrar')">Entrar</button>
          <button type="button" [attr.aria-pressed]="mode() === 'criar'" [attr.data-haptic]="mode() === 'criar' ? null : ''" (click)="setMode('criar')">Criar conta</button>
        </div>
        @if (!auth.isDemo) { <p class="same">Uma conta só pro Círculo e o Moodômetro: quem já tem conta lá entra com o mesmo usuário e senha.</p> }

        <label class="field">
          <span>Usuário</span>
          <input class="mm-input" name="username" autocomplete="username" autocapitalize="none"
            spellcheck="false" maxlength="21" required />
        </label>
        @if (mode() === 'criar') {
          <div class="reveal" animate.enter="opening" animate.leave="closing">
            <label class="field">
              <span>Seu nome</span>
              <input class="mm-input" name="name" autocomplete="name" maxlength="40" required />
            </label>
          </div>
        }
        <label class="field">
          <span>Senha@if (mode() === 'criar') { <small> · 8 letras ou mais</small> }</span>
          <input class="mm-input" type="password" name="password" maxlength="64" required
            [attr.autocomplete]="mode() === 'criar' ? 'new-password' : 'current-password'" />
        </label>

        @if (mode() === 'criar') {
          <div class="reveal" animate.enter="opening" animate.leave="closing">
            <div class="age-wrap">
              <label class="age">
                <input type="checkbox" name="maior" [checked]="maior()" (change)="setMaior($any($event.target).checked)"
                  [attr.aria-invalid]="faltaIdade() ? 'true' : null" [attr.aria-describedby]="faltaIdade() ? 'login-erro' : null" />
                <span>Tenho 18 anos ou mais</span>
              </label>
            </div>
          </div>
        }

        <button type="submit" class="btn primary" [disabled]="busy()">
          @if (busy()) { <span class="spinner" aria-hidden="true"></span> }
          {{ mode() === 'criar' ? (invite?.relation ? 'Criar conta e aceitar' : 'Criar conta') : 'Entrar' }}
        </button>
        @if (invite && mode() === 'criar') {
          <button type="button" class="theme have" [disabled]="busy()" (click)="setMode('entrar')">Já tenho conta</button>
        }

        <p id="login-erro" class="error" role="alert" aria-live="assertive">{{ error() }}</p>

        @if (demoAccounts.length) {
          <div class="demo" role="group" aria-label="Contas demo">
            <strong>Contas demo:</strong> toque pra entrar.
            @for (a of demoAccounts; track a.username) {
              <button type="button" class="quick" [disabled]="busy()" (click)="enterDemo(a)">
                <strong>{{ a.name }}</strong> {{ a.hint }}
              </button>
            }
          </div>
        }

        @if (auth.isDemo) {
          <p class="demo">
            <strong>Modo demo:</strong> a conta fica só neste navegador. Nada vai pra internet.
          </p>
        }
      </form>

      <footer class="foot">
        <button type="button" class="theme mode" (click)="theme.toggle()"
          [attr.aria-label]="theme.dark() ? 'Usar tema claro' : 'Usar tema escuro'" [title]="theme.dark() ? 'Usar tema claro' : 'Usar tema escuro'">
          @if (theme.dark()) {
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <circle cx="12" cy="12" r="4.2" />
              <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
            </svg>
          } @else {
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
              <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
            </svg>
          }
        </button>
        <a class="theme" [href]="privacyUrl" target="_blank" rel="noopener">Segurança e privacidade</a>
      </footer>
    </main>
  `,
  styles: `
    :host { display: block; min-height: var(--mm-screen-h); }
    .wrap {
      min-height: var(--mm-screen-h); box-sizing: border-box; max-width: 420px; margin: 0 auto;
      padding: var(--mm-space-8) var(--mm-space-6) var(--mm-space-6);
      display: flex; flex-direction: column; gap: var(--mm-space-8);
    }
    /*
      O respiro do topo depende só da altura da tela, não do tamanho do formulário: trocar entre
      Entrar e Criar conta não move o que está em cima do toque. A sobra vai pro rodapé (.foot).
    */
    .hero {
      display: flex; flex-direction: column; align-items: center; text-align: center; gap: var(--mm-space-3);
      padding-top: clamp(0px, (var(--mm-screen-h) - 800px) * 0.35, 96px);
    }
    .cats { display: flex; align-items: flex-end; gap: var(--mm-space-2); margin-bottom: var(--mm-space-2); }
    .title { margin: 0; font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: 2.5rem; line-height: 1; }
    .tag { margin: 0; color: var(--mm-text-muted); max-width: 30ch; }
    .invite {
      display: flex; flex-direction: column; gap: var(--mm-space-2); padding: var(--mm-space-4); border-radius: var(--mm-radius-md);
      border: var(--mm-border-width) solid var(--mm-primary-strong); background: var(--mm-surface); font-size: var(--mm-text-sm); line-height: 1.45;
    }
    .invite strong { font-size: var(--mm-text-md); }
    .have { align-self: center; justify-content: center; font-weight: 700; color: var(--mm-text) !important; }
    .actions { display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: var(--mm-space-2);
      min-height: 52px; border-radius: var(--mm-radius-pill); font: inherit; font-weight: 700; font-size: var(--mm-text-md);
      cursor: pointer; border: var(--mm-border-width) solid transparent;
      transition: transform var(--mm-duration) var(--mm-ease), opacity var(--mm-duration);
    }
    .btn:active:not(:disabled) { transform: scale(var(--mm-press-wide)); }
    .btn:disabled { opacity: 0.6; cursor: progress; }
    .primary { background: var(--mm-primary); color: var(--mm-on-primary); box-shadow: var(--mm-shadow-md); }
    .field { display: flex; flex-direction: column; gap: var(--mm-space-2); font-weight: var(--mm-weight-label); font-size: var(--mm-text-sm); }
    .field small { font-weight: 400; color: var(--mm-text-muted); }
    .seg {
      position: relative; isolation: isolate; display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px;
      border-radius: var(--mm-radius-pill); background: var(--mm-surface-raised);
    }
    /* A parte clara é uma peça só, que desliza de um lado pro outro. */
    .seg::before {
      content: ''; position: absolute; z-index: -1; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 6px);
      border-radius: var(--mm-radius-pill); background: var(--mm-surface); box-shadow: var(--mm-shadow-sm);
      transition: transform 200ms var(--mm-ease);
    }
    .seg.criar::before { transform: translateX(calc(100% + 4px)); }
    .seg button {
      min-height: var(--mm-touch); border: 0; border-radius: var(--mm-radius-pill); background: transparent;
      color: var(--mm-text-muted); font: inherit; font-weight: var(--mm-weight-label); font-size: var(--mm-text-sm); cursor: pointer;
      transition: color var(--mm-duration) var(--mm-ease);
    }
    .seg button[aria-pressed='true'] { color: var(--mm-text); font-weight: 700; }
    /* "Seu nome" abre empurrando o resto pra baixo, em vez de aparecer de estalo. O recorte vale só durante o movimento. */
    .reveal { display: grid; grid-template-rows: 1fr; }
    .reveal > .field, .reveal > .age-wrap { min-height: 0; }
    .reveal.opening { animation: reveal 200ms var(--mm-ease); }
    .reveal.closing { animation: conceal var(--mm-duration) var(--mm-ease) forwards; }
    .reveal.opening > .field, .reveal.closing > .field, .reveal.opening > .age-wrap, .reveal.closing > .age-wrap { clip-path: inset(0 -8px); }
    @keyframes reveal { from { grid-template-rows: 0fr; margin-top: calc(-1 * var(--mm-space-3)); opacity: 0; } }
    @keyframes conceal { to { grid-template-rows: 0fr; margin-top: calc(-1 * var(--mm-space-3)); opacity: 0; } }
    /* Caixa dos 18 anos: a linha toda é o alvo de toque; o texto quebra e a caixa não encolhe. */
    .age {
      display: flex; align-items: center; gap: var(--mm-space-3); min-height: var(--mm-touch); cursor: pointer;
      font-size: var(--mm-text-md); color: var(--mm-text); overflow-wrap: anywhere;
    }
    .age input { width: 24px; height: 24px; flex-shrink: 0; margin: 0; cursor: pointer; accent-color: var(--mm-primary-strong); }
    .age input[aria-invalid='true'] { outline: 2px solid var(--mm-danger); outline-offset: 2px; }
    .age input:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 2px; }
    .error { min-height: 1.2em; margin: 0; color: var(--mm-danger); font-size: var(--mm-text-sm); text-align: center; }
    .demo {
      margin: 0; padding: var(--mm-space-3); border-radius: var(--mm-radius-md);
      background: var(--mm-surface-raised);
      font-size: var(--mm-text-xs); color: var(--mm-text-muted);
    }
    .demo strong { color: var(--mm-text); }
    .quick {
      display: block; width: 100%; min-height: var(--mm-touch); padding: var(--mm-space-2) 0; border: 0; background: transparent;
      color: inherit; font: inherit; text-align: left; cursor: pointer;
    }
    .same { margin: 0; font-size: 0.8125rem; line-height: 1.4; color: var(--mm-text-muted); text-align: center; }
    .foot { display: flex; flex-direction: column; align-items: center; margin-top: auto; }
    .theme {
      display: inline-flex; align-items: center; min-height: var(--mm-touch); padding: 0 var(--mm-space-4); border-radius: var(--mm-radius-pill);
      background: transparent; border: 0; color: var(--mm-text-muted); font: inherit; font-size: var(--mm-text-sm); cursor: pointer;
    }
    .theme.mode { width: var(--mm-touch); padding: 0; justify-content: center; }
    .theme.mode:focus-visible { outline: 2px solid var(--mm-primary, currentColor); outline-offset: 2px; }
    .spinner {
      width: 16px; height: 16px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent;
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `,
})
export class LoginPage {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly keys = inject(KeysService);
  private readonly router = inject(Router);
  protected readonly privacyUrl = PRIVACY_URL;

  /** Chegou por um link de convite: o endereço guarda isso, então recarregar ou trocar Criar/Entrar não perde. */
  private readonly volta = this.router.parseUrl(this.router.url).queryParams['volta'];
  protected readonly invite = parseInvite(this.router, this.volta);
  // Quem recebe convite quase sempre ainda não tem conta.
  protected readonly mode = signal<'entrar' | 'criar'>(this.invite ? 'criar' : 'entrar');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  // Só a trava na tela: nada do aceite é guardado nem enviado.
  protected readonly maior = signal(false);
  protected readonly faltaIdade = signal(false);

  protected readonly demoAccounts = APP_CONFIG.demoAccounts ?? [];

  protected setMode(m: 'entrar' | 'criar'): void {
    this.mode.set(m);
    this.error.set('');
    this.maior.set(false);
    this.faltaIdade.set(false);
  }

  protected setMaior(v: boolean): void {
    this.maior.set(v);
    if (v && this.faltaIdade()) {
      this.faltaIdade.set(false);
      this.error.set('');
    }
  }

  protected async submit(form: HTMLFormElement): Promise<void> {
    if (this.mode() === 'criar' && !this.maior()) {
      this.faltaIdade.set(true);
      this.error.set('Pra criar a conta, marque que você tem 18 anos ou mais.');
      (form.elements.namedItem('maior') as HTMLInputElement | null)?.focus();
      return;
    }
    const f = new FormData(form);
    const [username, password, name] = ['username', 'password', 'name'].map((k) => String(f.get(k) ?? ''));
    const criar = this.mode() === 'criar';
    await this.enter(() => (criar ? this.auth.signUp(username, name, password) : this.auth.signIn(username, password)), criar);
  }

  protected enterDemo(a: DemoAccount): Promise<void> {
    return this.enter(async () => {
      const user = await this.auth.signIn(a.username, a.password);
      // Conta de teste abre em um toque: o código dela não é segredo.
      if ((await this.keys.whenReady()) === 'locked') await this.keys.unlock(a.code);
      return user;
    });
  }

  private async enter(login: () => Promise<AuthUser>, created = false): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const { uid } = await login();
      await this.router.navigateByUrl(returnPath(this.volta), {
        replaceUrl: true,
        // O cadastro com o aviso do convite na tela vale como aceite, só pra esta conta.
        state: created && this.invite?.relation ? { [NEW_ACCOUNT]: uid } : undefined,
      });
    } catch (e) {
      this.error.set(e instanceof AuthError ? e.message : 'Não deu pra entrar agora.');
    } finally {
      this.busy.set(false);
    }
  }
}
