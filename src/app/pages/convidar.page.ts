import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonComponent, Relation, RELATION_LABEL } from '../../lib/ui';
import { InviteButtonsComponent } from '../components/invite-buttons.component';
import { normalizeUsername } from '../core/auth/auth.types';
import { DataService } from '../core/data.service';
import { HapticsService } from '../core/haptics.service';

@Component({
  selector: 'mm-convidar-page',
  imports: [ButtonComponent, InviteButtonsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!sentTo()) {
      <form class="mm-page" (submit)="submit($event)">
        <h1 class="mm-h1">Adicionar pessoa</h1>
        <p class="mm-muted">Manda um convite: a pessoa abre o link, cria a conta e vocês já ficam conectados.</p>
        <mm-invite-buttons [nickname]="nickname()" />
        <details class="nick">
          <summary>Dar um apelido pro convite (opcional)</summary>
          <label class="mm-sr-only" for="apelido">Apelido do convite</label>
          <input id="apelido" class="mm-input" placeholder="Pra lembrar pra quem foi" autocomplete="off" maxlength="40"
            [value]="nickname()" (input)="nickname.set($any($event.target).value)" (keydown.enter)="$event.preventDefault()" />
          <span class="mm-muted" style="font-size:var(--mm-text-xs)">Escreve antes de tocar em convidar. Só você vê.</span>
        </details>

        <h2 class="mm-h2">Já usa o Círculo?</h2>
        <p class="mm-muted">Manda um pedido pelo @. A pessoa aceita ou recusa no app.</p>

        <div class="mm-field">
          <label class="mm-label" for="username">@ da pessoa</label>
          <input id="username" class="mm-input" placeholder="@dany" autocomplete="off" autocapitalize="none"
            spellcheck="false" maxlength="21" [value]="username()"
            (input)="username.set($any($event.target).value); error.set('')" />
          <span class="mm-muted" style="font-size:var(--mm-text-xs)">É o mesmo @ que a pessoa usa pra entrar no app.</span>
        </div>

        <fieldset class="opts">
          <legend class="mm-label">Tipo de relação</legend>
          @for (o of options; track o.id) {
            <label class="opt" [class.on]="relation() === o.id">
              <input type="radio" data-haptic name="rel" [value]="o.id" [checked]="relation() === o.id" (change)="relation.set(o.id)" />
              <span>
                <strong>{{ o.title }}</strong>
                <span class="mm-muted">{{ o.desc }}</span>
              </span>
            </label>
          }
        </fieldset>

        <p class="mm-muted">Quando a pessoa aceitar, vocês ficam conectados: cada um vê o nome e a foto do outro e pode chamar para um hábito em dupla. Na dupla, os dois veem o hábito e em quais dias cada um fez, nunca quanto.</p>

        @if (error()) {
          <p class="error" role="alert" aria-live="assertive">{{ error() }}</p>
        }

        <mm-button size="lg" type="submit" variant="secondary" [block]="true" [loading]="busy()" [disabled]="!username().trim()">Enviar pedido</mm-button>
      </form>
    } @else {
      <div class="mm-page">
        <h1 class="mm-h1">Pedido enviado</h1>
        <p class="mm-muted">
          Você pediu pra se conectar com <strong>&#64;{{ sentTo() }}</strong> como <strong>{{ relationLabel(relation()) }}</strong>.
        </p>
        <p class="mm-muted">Quando a pessoa aceitar, vocês ficam conectados. Se recusar, o pedido some. Você acompanha em Pessoas.</p>
        <mm-button size="lg" [block]="true" (click)="router.navigate(['/pessoas'])">Ver em Pessoas</mm-button>
        <mm-button variant="ghost" [block]="true" (click)="again()">Adicionar outra pessoa</mm-button>
      </div>
    }
  `,
  styles: `
    .nick summary { line-height: var(--mm-touch); color: var(--mm-text-muted); font-size: var(--mm-text-sm); cursor: pointer; }
    .nick .mm-input { width: 100%; box-sizing: border-box; margin-bottom: var(--mm-space-2); }
    .opts { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .opts legend { padding: 0; margin-bottom: var(--mm-space-3); }
    .opt {
      display: flex; gap: var(--mm-space-3); align-items: flex-start; cursor: pointer;
      padding: var(--mm-space-4); border-radius: var(--mm-radius-md);
      border: var(--mm-border-width) solid var(--mm-card-border); background: var(--mm-surface); box-shadow: var(--mm-shadow-sm);
    }
    .opt.on { border-color: var(--mm-primary-strong); box-shadow: inset 0 0 0 1px var(--mm-primary-strong); }
    .opt input { width: 20px; height: 20px; margin: 2px 0 0; accent-color: var(--mm-primary-strong); }
    .opt > span { display: flex; flex-direction: column; gap: 2px; }
    .error { margin: 0; color: var(--mm-danger); font-size: var(--mm-text-sm); text-align: center; }
  `,
})
export class ConvidarPage {
  private readonly data = inject(DataService);
  protected readonly router = inject(Router);
  private readonly haptics = inject(HapticsService);

  protected readonly nickname = signal('');
  protected readonly username = signal('');
  protected readonly relation = signal<Relation>('amizade');
  protected readonly sentTo = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly options: { id: Relation; title: string; desc: string }[] = [
    { id: 'namoro', title: RELATION_LABEL.namoro, desc: 'Seu par: pra fazer hábitos a dois' },
    { id: 'amizade', title: RELATION_LABEL.amizade, desc: 'Amigo, família ou colega' },
  ];
  protected readonly relationLabel = (r: Relation) => RELATION_LABEL[r];

  protected async submit(ev: Event): Promise<void> {
    ev.preventDefault();
    const raw = this.username().trim();
    if (!raw || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const username = normalizeUsername(raw);
      await this.data.sendConnectionRequest(username, this.relation());
      this.haptics.success();
      this.sentTo.set(username);
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Não deu pra enviar o pedido agora. Tenta de novo?');
    } finally {
      this.busy.set(false);
    }
  }

  protected again(): void {
    this.username.set('');
    this.sentTo.set(null);
    this.error.set('');
  }
}
