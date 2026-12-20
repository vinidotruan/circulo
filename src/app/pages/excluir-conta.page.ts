import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonComponent, SkeletonComponent, SkeletonGroupComponent } from '../../lib/ui';
import { AuthService } from '../core/auth/auth.service';
import { AuthError } from '../core/auth/auth.types';
import { DataService } from '../core/data.service';

/**
 * Excluir a conta. Abre sem login: é também o link público que a Play Store pede,
 * pra quem já desinstalou o app.
 */
@Component({
  selector: 'mm-excluir-conta-page',
  imports: [ButtonComponent, RouterLink, SkeletonComponent, SkeletonGroupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mm-page wrap">
      @if (done()) {
        <h1 class="mm-h1">Conta excluída</h1>
        <p role="status">Seu login e seus dados no Círculo foram apagados.</p>
        <a routerLink="/entrar">Ir pra tela inicial</a>
      } @else {
        <div style="display:flex;align-items:center;gap:12px">
          @if (auth.signedIn()) {
            <a class="mm-back" routerLink="/perfil" aria-label="Voltar pro Perfil">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            </a>
          }
          <h1 class="mm-h1">Excluir conta do Círculo</h1>
        </div>

        <section>
          <h2 class="mm-h2">O que é apagado na hora</h2>
          <ul>
            <li>Seu login, seu nome e seu @ (que fica livre pra outra pessoa usar)</li>
            <li>Seu humor compartilhado, suas barrinhas (inclusive as íntimas) e suas coisinhas de casal</li>
            <li>Seus recados e fotos nos murais, sua foto de perfil e as fotos dos seus humores</li>
            <li>Suas conexões, pedidos, convites e bloqueios</li>
            <li>A sua chave e o código de recuperação, que param de funcionar</li>
          </ul>
          <h2 class="mm-h2">O que continua guardado</h2>
          <ul>
            <li>Denúncias que você fez ou recebeu, trancadas: só a moderação abre</li>
            <li>Recados que outras pessoas escreveram, que são delas</li>
            <li>Seu nome na lista de quem bloqueou você, que só essa pessoa abre</li>
          </ul>
        </section>

        @if (!auth.ready()) {
          <!-- Ainda não sei se tem alguém na conta: o desenho do formulário em bloco. -->
          <div class="wait" aria-busy="true">
            <mm-skeleton-group label="Carregando">
              <p><mm-skeleton width="90%" /></p>
              <p class="field"><mm-skeleton width="13em" /></p>
              <mm-skeleton shape="block" height="48px" />
              <mm-skeleton shape="pill" height="52px" />
            </mm-skeleton-group>
          </div>
        } @else if (auth.user()) {
          <form (submit)="$event.preventDefault(); remove(senha.value)">
            <p>Você está na conta <strong>{{ '@' + auth.user()!.username }}</strong>. <strong>Não tem como desfazer.</strong></p>
            <input type="text" class="mm-sr-only" autocomplete="username" tabindex="-1" aria-hidden="true" readonly [value]="auth.user()!.username" />
            <label class="field">
              <span>Digite sua senha pra confirmar</span>
              <input #senha class="mm-input" type="password" autocomplete="current-password" maxlength="64" required [disabled]="busy()" />
            </label>
            <p class="err" role="alert">{{ error() }}</p>
            <mm-button type="submit" size="lg" [block]="true" [loading]="busy()">Excluir minha conta pra sempre</mm-button>
          </form>
        } @else {
          <p>Entre na conta que você quer excluir. Dá pra fazer por aqui mesmo, sem o aplicativo.</p>
          <a routerLink="/entrar" [queryParams]="{ volta: '/excluir-conta' }">Entrar pra excluir a conta</a>
        }
      }
    </main>
  `,
  styles: `
    .wrap { max-width: 480px; margin: 0 auto; box-sizing: border-box; }
    ul { margin: var(--mm-space-2) 0 var(--mm-space-4); padding-left: 1.25rem; display: flex; flex-direction: column; gap: var(--mm-space-2); font-size: var(--mm-text-sm); }
    p { margin: 0; }
    a:not(.mm-back) { display: inline-flex; align-items: center; min-height: var(--mm-touch); font-weight: 700; color: var(--mm-primary-strong); }
    form, .wait { display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .field { display: flex; flex-direction: column; gap: var(--mm-space-2); font-weight: var(--mm-weight-label); font-size: var(--mm-text-sm); }
    .err { color: var(--mm-danger); font-size: var(--mm-text-sm); }
    .err:empty { display: none; }
  `,
})
export class ExcluirContaPage {
  protected readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal('');

  constructor() {
    // Rota sem guard: é aqui que a sessão salva é restaurada.
    void this.auth.whenReady();
  }

  protected async remove(password: string): Promise<void> {
    if (this.busy() || !password) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.data.deleteAccount(password);
      this.done.set(true);
    } catch (e) {
      console.warn('[conta] excluir', e);
      this.error.set(e instanceof AuthError ? e.message : 'Não deu pra excluir tudo agora. Confere a internet e tenta de novo.');
    } finally {
      this.busy.set(false);
    }
  }
}
