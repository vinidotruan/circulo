import { ChangeDetectionStrategy, Component, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonComponent, MoodIconComponent, RELATION_LABEL } from '../../lib/ui';
import { AuthService } from '../core/auth/auth.service';
import { NEW_ACCOUNT } from '../core/auth/auth.types';
import { DataService, InvitePreview } from '../core/data.service';
import { HapticsService } from '../core/haptics.service';
import { ToastService } from '../core/toast.service';

/**
 * Abre pelo link do convite: #/convite/<código>. Exige login (o guard manda pro cadastro e volta).
 * Quem acabou de criar a conta por este link já aceitou lá, com o aviso na tela: aqui só conecta, sem outro botão.
 */
@Component({
  selector: 'mm-convite-page',
  imports: [ButtonComponent, MoodIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="wrap">
      @if (state() === 'loading') {
        <p class="mm-muted" role="status">{{ isNew ? 'Conectando vocês…' : 'Abrindo convite…' }}</p>
      } @else if (state() === 'offline') {
        <h1 class="mm-h1">Não deu pra abrir o convite</h1>
        <p class="mm-muted">{{ ready }}Confere a internet e tenta de novo.</p>
        <mm-button size="lg" [block]="true" (click)="open()">Tentar de novo</mm-button>
        <mm-button variant="ghost" [block]="true" (click)="router.navigate(['/habitos'])">Ir pro app</mm-button>
      } @else if (invite(); as inv) {
        <mm-mood-icon mood="animado" [size]="64" style="color: var(--mm-primary)" />
        @if (inv.mine) {
          <h1 class="mm-h1">Esse convite é seu</h1>
          <p class="mm-muted">Manda o link pra outra pessoa abrir.</p>
        } @else if (inv.connected) {
          <h1 class="mm-h1">Vocês já estão conectados</h1>
          <p class="mm-muted">Você e {{ inv.fromName }} já se veem no app.</p>
          <mm-button size="lg" [block]="true" (click)="router.navigate(['/pessoas'])">Ver {{ inv.fromName }}</mm-button>
        } @else if (inv.used) {
          <h1 class="mm-h1">Convite já usado</h1>
          <p class="mm-muted">{{ ready }}Cada link serve pra uma pessoa só. Pede um link novo pra {{ inv.fromName }}.</p>
        } @else if (inv.expired) {
          <h1 class="mm-h1">Convite expirado</h1>
          <p class="mm-muted">{{ ready }}Pede um link novo pra {{ inv.fromName }}.</p>
        } @else {
          <h1 class="mm-h1">{{ inv.fromName }} te convidou</h1>
          <p class="mm-muted">
            Como <strong>{{ label(inv) }}</strong>. Aceitando, vocês ficam conectados: cada um vê o nome e a foto do outro e pode chamar para um hábito em dupla. Na dupla, os dois veem o hábito e em quais dias cada um fez, nunca quanto.
          </p>
          <mm-button size="lg" [block]="true" [loading]="state() === 'accepting'" (click)="accept()">Aceitar convite</mm-button>
          <p class="error" role="alert">{{ error() }}</p>
        }
        <mm-button variant="ghost" [block]="true" (click)="router.navigate(['/habitos'])">{{ inv.mine || inv.connected || inv.used || inv.expired ? 'Ir pro app' : 'Agora não' }}</mm-button>
      } @else {
        <h1 class="mm-h1">Convite não encontrado</h1>
        <p class="mm-muted">{{ ready }}Ele pode ter sido cancelado, ou o link não veio inteiro. Pede um link novo.</p>
        <mm-button variant="secondary" [block]="true" (click)="router.navigate(['/habitos'])">Ir pro app</mm-button>
      }
    </main>
  `,
  styles: `
    .wrap {
      min-height: var(--mm-screen-h); box-sizing: border-box; max-width: 420px; margin: 0 auto; padding: var(--mm-space-8) var(--mm-space-6);
      display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: var(--mm-space-4);
    }
    mm-button { align-self: stretch; }
    .error { margin: 0; color: var(--mm-danger); font-size: var(--mm-text-sm); }
    .error:empty { display: none; }
  `,
})
export class ConvitePage implements OnInit {
  readonly code = input.required<string>();
  /** A relação escrita no link, que é a que a pessoa leu no cadastro. */
  readonly r = input<string>();
  private readonly data = inject(DataService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);
  protected readonly router = inject(Router);

  protected readonly state = signal<'loading' | 'ready' | 'accepting' | 'offline'>('loading');
  protected readonly invite = signal<InvitePreview | null>(null);
  // Esta tela fica fora do menu, onde moram os avisos que sobem: o erro aparece aqui mesmo.
  protected readonly error = signal('');

  /** Vem do cadastro, no histórico desta aba, e só vale pra conta criada ali: um link não consegue fingir isso. */
  protected readonly isNew = !!history.state?.[NEW_ACCOUNT] && history.state[NEW_ACCOUNT] === inject(AuthService).user()?.uid;
  protected readonly ready = this.isNew ? 'Sua conta tá pronta. ' : '';

  ngOnInit(): void {
    void this.open();
  }

  protected async open(): Promise<void> {
    this.state.set('loading');
    let inv: InvitePreview | null;
    try {
      inv = await this.data.readInvite(this.code());
    } catch {
      this.state.set('offline');
      return;
    }
    this.invite.set(inv);
    // Só aceita sozinho o que o aviso do cadastro disse: se o banco diz outra relação, a pessoa confirma aqui.
    if (this.isNew && inv && !inv.mine && !inv.connected && !inv.used && !inv.expired && inv.relation === this.r()) await this.accept();
    else this.state.set('ready');
  }

  protected label(inv: InvitePreview): string {
    return RELATION_LABEL[inv.relation].toLowerCase();
  }

  protected async accept(): Promise<void> {
    if (this.state() !== 'loading') this.state.set('accepting');
    this.error.set('');
    try {
      const personId = await this.data.acceptInvite(this.code());
      this.haptics.success();
      this.toast.show('Conectados!');
      await this.router.navigate(['/pessoas', personId], { replaceUrl: true });
    } catch (e) {
      this.error.set((e as Error).message || 'Não deu pra aceitar agora. Tenta de novo?');
      this.state.set('ready');
    }
  }
}
