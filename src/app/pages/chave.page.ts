import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { ButtonComponent, SkeletonComponent, SkeletonGroupComponent } from '../../lib/ui';
import { returnPath } from '../core/auth/auth.guard';
import { AuthService } from '../core/auth/auth.service';
import { NEW_ACCOUNT } from '../core/auth/auth.types';
import { testRecoveryCode } from '../core/config';
import { DataService } from '../core/data.service';
import { FreshKey, KeysService } from '../core/e2e/keys.service';
import { HapticsService } from '../core/haptics.service';
import { ToastService } from '../core/toast.service';

/**
 * A chave da conta. Três situações:
 *   conta sem chave (nova, ou de antes da cifragem)  mostra o código uma vez; "Já guardei" segue direto, sem conferir
 *   conta com chave, aparelho sem                    pede o código, ou recomeça do zero
 *   ?trocar=1, vindo do Perfil                       código novo, mesma chave
 */
@Component({
  selector: 'mm-chave-page',
  imports: [ButtonComponent, RouterLink, SkeletonComponent, SkeletonGroupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mm-page wrap">
      @if (fresh(); as f) {
        <div class="hero" aria-hidden="true">😊<span class="badge">🔑</span></div>
        <h1 class="mm-h1 center">Sua chavinha 🔑</h1>
        <p class="center">Este código abre a sua conta se você trocar de celular ou entrar por outro aparelho.</p>
        <ol class="code" aria-label="Código de recuperação">
          @for (g of groups(); track $index) { <li>{{ g }}</li> }
        </ol>
        <p class="mm-muted center">Guarda num cantinho seu: no gerenciador de senhas ou num papel. É só seu, ninguém do Círculo vai pedir.</p>
        @if (changing()) {
          <p class="mm-muted center">O código antigo para de funcionar quando você terminar.</p>
        }
        @if (onSite) {
          <p class="mm-muted center">Aqui no site, a chave fica guardada neste navegador. Em computador dos outros, sai da conta quando terminar.</p>
        }
        <div class="pair">
          <mm-button variant="secondary" size="lg" [block]="true" (click)="copy(f.code)">Copiar código</mm-button>
          <mm-button variant="secondary" size="lg" [block]="true" (click)="download(f.code)">Baixar código</mm-button>
        </div>
        <p class="err" role="alert">{{ error() }}</p>
        <mm-button size="lg" [block]="true" [loading]="busy()" (click)="finish()">Já guardei</mm-button>
        @if (!changing()) {
          <p class="mm-muted center">Precisa de outro? Dá pra gerar no Perfil quando quiser.</p>
        }
      } @else if (restarting()) {
        <h1 class="mm-h1">Começar do zero</h1>
        <p>Sem o código, o que você escreveu até hoje não abre mais. <strong>Não tem como desfazer.</strong></p>
        <ul>
          <li>Some: seus humores, barrinhas, coisinhas, recados e fotos.</li>
          <li>Fica: seu &#64;, sua senha e as pessoas conectadas.</li>
          <li>Cada pessoa recebe um aviso de que a sua chave mudou.</li>
        </ul>
        <form (submit)="$event.preventDefault(); restart(nome.value)">
          <label class="field">
            <span>Seu nome, pra quem tá conectado com você</span>
            <input #nome class="mm-input" autocomplete="name" maxlength="40" required [disabled]="busy()" />
          </label>
          <p class="err" role="alert">{{ error() }}</p>
          <mm-button type="submit" size="lg" [block]="true" [loading]="busy()">Começar do zero</mm-button>
        </form>
        <mm-button variant="ghost" [block]="true" [disabled]="busy()" (click)="back()">Voltar, vou procurar o código</mm-button>
      } @else if (keys.state() === 'locked') {
        <h1 class="mm-h1">Digita o seu código</h1>
        @if (keys.replaced()) {
          <p>A chave desta conta mudou em outro aparelho. Usa o código que apareceu lá: 8 partes de 4 letras e números.</p>
        } @else {
          <p>É a primeira vez desta conta neste aparelho. O código apareceu quando você criou a chave, e tem 8 partes de 4 letras e números.</p>
        }
        <form (submit)="$event.preventDefault(); unlock(codigo.value)">
          <label class="field">
            <span>Código de recuperação</span>
            <input #codigo class="mm-input part" maxlength="60" placeholder="XXXX-XXXX-…" autocomplete="off" autocapitalize="characters" spellcheck="false" required [disabled]="busy()" />
          </label>
          <p class="err" role="alert">{{ error() }}</p>
          <mm-button type="submit" size="lg" [block]="true" [loading]="busy()">Abrir minha conta</mm-button>
        </form>
        <mm-button variant="ghost" [block]="true" [disabled]="busy()" (click)="restarting.set(true); error.set('')">Perdi o código</mm-button>
      } @else if (keys.state() === 'unreachable' || error()) {
        <h1 class="mm-h1">Sem conexão</h1>
        <p role="alert">{{ error() || 'Não deu pra conferir a sua chave. Vê a internet e tenta de novo?' }}</p>
        <mm-button size="lg" [block]="true" [loading]="busy()" (click)="retry()">Tentar de novo</mm-button>
      } @else {
        <div class="wait" aria-busy="true">
          <mm-skeleton-group label="Preparando a sua chave">
            <p><mm-skeleton width="70%" /></p>
            <mm-skeleton shape="block" height="120px" />
            <mm-skeleton shape="pill" height="52px" />
          </mm-skeleton-group>
        </div>
      }

      @if (changing()) {
        <a class="out" routerLink="/perfil">Deixar o código como está</a>
      } @else {
        <button type="button" class="out" [disabled]="busy()" (click)="leave()">Sair da conta</button>
      }
      @if (copied()) { <p class="mm-muted center" role="status">{{ copied() }}</p> }
    </main>
  `,
  styles: `
    .wrap { max-width: 480px; margin: 0 auto; box-sizing: border-box; }
    p { margin: 0; }
    form, .wait { display: flex; flex-direction: column; gap: var(--mm-space-3); }
    ul { margin: 0; padding-left: 1.25rem; display: flex; flex-direction: column; gap: var(--mm-space-2); font-size: var(--mm-text-sm); }
    /* Carinha alegre segurando a chavinha: o código é um presente, não um alerta. */
    .hero {
      position: relative; align-self: center; display: grid; place-items: center; width: 96px; height: 96px; margin-top: var(--mm-space-2);
      border-radius: 50%; background: var(--mm-mood-alegre); font-size: 50px; line-height: 1;
    }
    .badge {
      position: absolute; right: -6px; bottom: -4px; display: grid; place-items: center; width: 40px; height: 40px;
      border-radius: 50%; background: var(--mm-surface); box-shadow: var(--mm-shadow-md); font-size: 22px;
    }
    @media (prefers-reduced-motion: no-preference) {
      .hero { animation: mm-hero-in 420ms var(--mm-ease) both; }
      .badge { animation: mm-badge-in 420ms 220ms var(--mm-ease) both; }
    }
    @keyframes mm-hero-in { from { opacity: 0; transform: scale(0.85); } }
    @keyframes mm-badge-in { from { opacity: 0; transform: rotate(-30deg) scale(0.6); } }
    /* Bilhetinho tracejado: blocos de 4 fáceis de copiar à mão. */
    .code {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--mm-space-3); margin: 0; padding: var(--mm-space-4) var(--mm-space-3); list-style: none;
      border-radius: var(--mm-radius-md); border: 2px dashed color-mix(in srgb, var(--mm-text-muted) 40%, transparent);
      background: color-mix(in srgb, var(--mm-surface-raised) 55%, transparent);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 1.125rem; font-weight: 700; letter-spacing: 0.06em; text-align: center;
      user-select: all; -webkit-user-select: all;
    }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: var(--mm-space-3); }
    .field { display: flex; flex-direction: column; gap: var(--mm-space-2); min-width: 0; font-weight: var(--mm-weight-label); font-size: var(--mm-text-sm); }
    .part { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; text-transform: uppercase; }
    .err { color: var(--mm-danger); font-size: var(--mm-text-sm); }
    .err:empty { display: none; }
    .center { text-align: center; }
    .out {
      align-self: center; display: inline-flex; align-items: center; min-height: var(--mm-touch); padding: 0 var(--mm-space-3); border: 0; background: none;
      color: var(--mm-text-muted); font: inherit; font-size: var(--mm-text-sm); font-weight: 700; cursor: pointer;
    }
  `,
})
export class ChavePage {
  /** Pra onde a pessoa ia quando o guard a trouxe pra cá. */
  readonly volta = input<string>();
  /** Veio do Perfil pedir um código novo. */
  readonly trocar = input<string>();

  protected readonly keys = inject(KeysService);
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);
  private readonly router = inject(Router);
  protected readonly onSite = Capacitor.getPlatform() === 'web';

  protected readonly changing = computed(() => this.trocar() === '1' && this.keys.state() === 'ready' && !this.auth.isDemo);
  protected readonly fresh = signal<FreshKey | null>(null);
  protected readonly groups = computed(() => this.fresh()?.code.split('-') ?? []);
  protected readonly restarting = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly copied = signal('');
  /** Só no staging: o código fixo de teste, pra pular a tela (ver `testRecoveryCode`). Em produção é sempre undefined. */
  private readonly testCode = testRecoveryCode();
  private triedTestCode = false;

  constructor() {
    effect(() => {
      const state = this.keys.state();
      const changing = this.changing();
      untracked(() => {
        if (changing) void this.make(() => this.keys.newCode());
        else if (state === 'new') void this.make(() => this.keys.create());
        else if (state === 'ready' && !this.busy()) void this.go();
        else if (state === 'locked' && this.testCode && !this.triedTestCode) void this.tryTestCode(this.testCode);
      });
    });
  }

  private async make(create: () => Promise<FreshKey>): Promise<void> {
    if (this.fresh() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.fresh.set(await create());
    } catch (e) {
      console.warn('[chave] criar', e);
      this.error.set('Não deu pra preparar a sua chave. Vê a internet e tenta de novo?');
    } finally {
      this.busy.set(false);
    }
    // Staging: o código é o fixo de teste, então não há o que guardar nem conferir.
    const fresh = this.fresh();
    if (fresh && this.testCode && fresh.code === this.testCode) await this.confirmTestCode(fresh);
  }

  /** Só no staging: guarda a chave nova sem pedir pra pessoa conferir o código. Se falhar, a tela normal aparece. */
  private async confirmTestCode(fresh: FreshKey): Promise<void> {
    this.busy.set(true);
    try {
      await fresh.confirm();
      await this.go();
    } catch (e) {
      console.warn('[chave] guardar (teste)', e);
      if (this.keys.state() === 'locked' && !this.restarting()) this.fresh.set(null);
    } finally {
      this.busy.set(false);
    }
  }

  /** Só no staging: tenta abrir com o código fixo uma vez. Conta antiga com código aleatório cai na tela normal. */
  private async tryTestCode(code: string): Promise<void> {
    if (this.busy()) return;
    this.triedTestCode = true;
    this.busy.set(true);
    try {
      if (await this.keys.unlock(code)) await this.go();
    } catch (e) {
      console.warn('[chave] destrancar (teste)', e);
    } finally {
      this.busy.set(false);
    }
  }

  /** Pedido do Ruan (18/12): confia na pessoa. Sem digitar partes do código de volta. */
  protected async finish(): Promise<void> {
    const fresh = this.fresh();
    if (!fresh || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const changing = this.changing();
    try {
      await fresh.confirm();
    } catch (e) {
      console.warn('[chave] guardar', e);
      // Outro aparelho criou primeiro: este código não vale, e a tela passa a pedir o de lá.
      if (this.keys.state() === 'locked' && !this.restarting()) this.fresh.set(null);
      this.error.set(e instanceof Error && !('code' in e) ? e.message : 'Não deu pra guardar agora. Vê a internet e tenta de novo?');
      this.busy.set(false);
      return;
    }
    this.haptics.success();
    this.toast.show(changing ? 'Código novo valendo' : 'Tudo trancado');
    await this.go();
    this.busy.set(false);
  }

  protected async unlock(code: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (await this.keys.unlock(code)) {
        this.haptics.success();
        await this.go();
      } else this.error.set('Esse código não abre esta conta. Confere as letras?');
    } catch (e) {
      console.warn('[chave] destrancar', e);
      this.error.set('Não deu pra conferir agora. Vê a internet e tenta de novo?');
    } finally {
      this.busy.set(false);
    }
  }

  protected async restart(name: string): Promise<void> {
    const clean = name.trim();
    if (!clean) return;
    await this.make(() => this.keys.create(clean));
  }

  protected back(): void {
    this.restarting.set(false);
    this.error.set('');
  }

  protected async retry(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    await this.keys.retry();
    this.busy.set(false);
    if (this.changing()) await this.make(() => this.keys.newCode());
    else if (this.keys.state() === 'new') await this.make(() => this.keys.create());
    else if (this.keys.state() === 'ready') await this.go();
  }

  protected async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.copied.set('Código copiado. Cola num lugar seguro.');
    } catch {
      this.copied.set('Não deu pra copiar aqui. Seleciona o código e copia.');
    }
  }

  /** No app abre o compartilhar (Notas, gerenciador de senhas, Arquivos); no site baixa um .txt. */
  protected async download(code: string): Promise<void> {
    const text = `Código de recuperação do Círculo: ${code}\nEle abre a sua conta em outro aparelho. Guarda só pra você.`;
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title: 'Código do Círculo', text, dialogTitle: 'Guardar código' });
        return;
      }
      const url = URL.createObjectURL(new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: 'codigo-circulo.txt' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.copied.set('Arquivo baixado. Guarda num lugar seguro.');
    } catch (e) {
      // Fechar o compartilhar sem escolher não é erro.
      if (!/cancel/i.test(String((e as Error)?.message ?? e))) this.copied.set('Não deu pra baixar aqui. Copia o código.');
    }
  }

  protected async leave(): Promise<void> {
    await this.data.signOut(true);
    await this.router.navigateByUrl('/entrar');
  }

  private go(): Promise<boolean> {
    // Conta nova que chegou por convite: o aviso segue pra tela do convite, que aceita sem pedir outro toque.
    const fresh = history.state?.[NEW_ACCOUNT];
    return this.router.navigateByUrl(this.trocar() === '1' ? '/perfil' : returnPath(this.volta()), { replaceUrl: true, state: fresh ? { [NEW_ACCOUNT]: fresh } : undefined });
  }
}

