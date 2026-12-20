import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonComponent, FeedComponent, pending, PersonCardComponent, Relation, RELATION_LABEL, SkeletonGroupComponent, together } from '../../lib/ui';
import { AskService } from '../core/ask.service';
import { ConnectionRequest, DataService, personMood, relativeTime } from '../core/data.service';
import { InviteButtonsComponent } from '../components/invite-buttons.component';
import { ReportDialogComponent, ReportTarget } from '../components/report-dialog.component';
import { HapticsService } from '../core/haptics.service';
import { ToastService } from '../core/toast.service';

@Component({
  selector: 'mm-pessoas-page',
  imports: [PersonCardComponent, FeedComponent, ButtonComponent, InviteButtonsComponent, ReportDialogComponent, SkeletonGroupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mm-page">
      <h1 class="mm-h1">Pessoas</h1>
      <p class="mm-muted">Quem pode fazer hábitos em dupla com você</p>

      @if (!shown()) {
        <!-- Ainda não sei quem são as pessoas (ou o resto vem logo atrás): cartões em bloco, do tamanho dos de verdade. Não dá pra tocar. -->
        <mm-skeleton-group label="Carregando pessoas">
          <div class="wait-list" inert>
            @for (i of [1, 2, 3]; track i) {
              <mm-person-card name="" [nameLoading]="true" [relationLoading]="true" [statusLoading]="true" />
            }
          </div>
        </mm-skeleton-group>
      } @else {
        <!-- Pedidos e novidades podem nem existir: não guardam lugar. Chegando atrasados, abrem o espaço aos poucos. -->
        @if (data.incomingRequests().length) {
          <div [class.mm-arrive]="list.late()" [class.mm-grow-in]="incoming.late()">
          <section class="requests" aria-labelledby="pedidos-recebidos">
            <h2 class="mm-h2" id="pedidos-recebidos">Pedidos recebidos</h2>
            @for (r of data.incomingRequests(); track r.id) {
              <div class="req">
                <p class="req-title"><strong>{{ r.fromName }}</strong>&ngsp;<span class="mm-muted">&#64;{{ r.fromUsername }}</span></p>
                <p class="mm-muted req-text">Quer se conectar como <strong>{{ relationLabel(r.relation) }}</strong> com você.</p>
                <div class="mm-row">
                  <mm-button [loading]="busyId() === r.id" [disabled]="busyId() !== null && busyId() !== r.id" (click)="accept(r)">Aceitar</mm-button>
                  <mm-button variant="secondary" [disabled]="busyId() !== null" (click)="decline(r)">Recusar</mm-button>
                  <mm-button variant="ghost" [disabled]="busyId() !== null" (click)="block(r)">Bloquear</mm-button>
                  <mm-button variant="ghost" [disabled]="busyId() !== null" (click)="reporting.set({ personId: r.fromUid, personName: r.fromName })">Denunciar</mm-button>
                </div>
              </div>
            }
          </section>
          </div>
        }


        @if (data.outgoingRequests().length) {
          <div [class.mm-arrive]="list.late()" [class.mm-grow-in]="outgoing.late()">
          <section class="requests" aria-labelledby="pedidos-enviados">
            <h2 class="mm-h2" id="pedidos-enviados">Pedidos enviados</h2>
            @for (r of data.outgoingRequests(); track r.id) {
              <div class="req req-row">
                <div>
                  <p class="req-title"><strong>&#64;{{ r.toUsername }}</strong></p>
                  <p class="mm-muted req-text">Como {{ relationLabel(r.relation) }} · aguardando resposta</p>
                </div>
                <mm-button variant="ghost" [disabled]="busyId() !== null" (click)="cancel(r)">Cancelar</mm-button>
              </div>
            }
          </section>
          </div>
        }

        @if (data.people().length === 0) {
          <div class="empty" [class.mm-arrive]="list.late()">
            <p class="mm-muted" style="margin:0">Sua lista começa aqui. Convida alguém: a pessoa abre o link, cria a conta e vocês já podem fazer hábitos em dupla.</p>
            <mm-invite-buttons />
          </div>
        }
        @if (partsLoading()) {
          <span class="mm-sr-only" role="status">Carregando pessoas</span>
        }
        @for (p of data.people(); track p.id) {
          <mm-person-card
            [class.mm-arrive]="list.late()"
            [nameLoading]="!p.ready.name"
            [statusLoading]="!p.ready.status"
            [name]="p.name"
            [relation]="p.relation"
            [photo]="p.photo"
            [emptyText]="p.pending ? 'Esperando a pessoa abrir o link' : 'Pode fazer hábitos em dupla com você'"
            (open)="router.navigate(['/habitos'])"
          />
        }
      }
      <mm-button size="lg" variant="secondary" [block]="true" (click)="router.navigate(['/convidar'])">+ Adicionar pessoa</mm-button>
      <mm-report-dialog [target]="reporting()" (closed)="reporting.set(null)"
        (sent)="toast.show($event.blocked ? 'Denúncia enviada e pessoa bloqueada' : 'Denúncia enviada')" />
    </div>
  `,
  styles: `
    .requests { display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .req {
      display: flex; flex-direction: column; gap: var(--mm-space-2); padding: var(--mm-space-4);
      border-radius: var(--mm-radius-md); border: var(--mm-border-width) solid var(--mm-card-border);
      background: var(--mm-surface); box-shadow: var(--mm-shadow-md);
    }
    .req-row { flex-direction: row; align-items: center; justify-content: space-between; gap: var(--mm-space-3); }
    .req-title { margin: 0; }
    .req-text { margin: 0; font-size: var(--mm-text-sm); }
    .empty { display: flex; flex-direction: column; gap: var(--mm-space-4); }
    .wait-list { display: flex; flex-direction: column; gap: var(--mm-page-gap); }
  `,
})
export class PessoasPage {
  protected readonly data = inject(DataService);
  protected readonly router = inject(Router);
  protected readonly toast = inject(ToastService);
  private readonly ask = inject(AskService);
  private readonly haptics = inject(HapticsService);
  protected readonly rel = relativeTime;
  /** O humor de cada pessoa já com a foto dela, pronto pro cartão. */
  protected readonly looks = computed(() => new Map(this.data.people().map((p) => [p.id, personMood(p)])));
  protected readonly busyId = signal<string | null>(null);
  protected readonly relationLabel = (r: Relation) => RELATION_LABEL[r];

  // O que chega depois de a tela já estar aberta entra suave; o que já estava, entra direto.
  /**
   * A lista só entra quando o que vem logo atrás dela também chegou (pedidos, nomes, humor, novidades),
   * ou depois de um instante de espera: assim entra tudo junto, em vez de um pedaço por vez empurrando a tela.
   */
  protected readonly shown = together(
    () => !(this.data.loading() && this.data.people().length === 0),
    () => this.data.requestsReady() && this.data.people().every((p) => p.ready.name && p.ready.status && p.ready.wants && p.ready.facts && p.ready.mural),
  );
  protected readonly list = pending(this.shown);
  // Pedidos e novidades que chegam depois de a lista já estar na tela abrem o espaço aos poucos.
  protected readonly incoming = pending(() => !this.shown() || this.data.incomingRequests().length > 0);
  protected readonly outgoing = pending(() => !this.shown() || this.data.outgoingRequests().length > 0);
  protected readonly feed = pending(() => !this.shown() || this.data.feed().length > 0);
  /** Já sei quem são as pessoas, mas o nome ou o humor de alguma ainda não chegou. */
  protected readonly partsLoading = computed(() => this.data.people().some((p) => !p.ready.name || !p.ready.status));

  protected async accept(r: ConnectionRequest): Promise<void> {
    if (this.busyId()) return;
    this.busyId.set(r.id);
    try {
      await this.data.acceptConnectionRequest(r.id);
      this.haptics.success();
      this.toast.show('Conexão aceita!');
      await this.router.navigate(['/habitos']);
    } catch (e) {
      this.toast.show(e instanceof Error && e.message ? e.message : 'Não deu pra aceitar agora');
    } finally {
      this.busyId.set(null);
    }
  }

  protected async decline(r: ConnectionRequest): Promise<void> {
    if (this.busyId()) return;
    this.busyId.set(r.id);
    try {
      await this.data.declineConnectionRequest(r.id);
      this.toast.show('Pedido recusado');
    } catch {
      this.toast.show('Não deu pra recusar agora. Tenta de novo?');
    } finally {
      this.busyId.set(null);
    }
  }

  protected readonly reporting = signal<ReportTarget | null>(null);

  protected async block(r: ConnectionRequest): Promise<void> {
    if (this.busyId() || !(await this.ask.confirm(`Bloquear ${r.fromName} (@${r.fromUsername})? O pedido some e essa conta não consegue mais te adicionar.`, 'Bloquear'))) return;
    this.busyId.set(r.id);
    try {
      await this.data.blockPerson(r.fromUid, `${r.fromName} (@${r.fromUsername})`);
      this.toast.show('Pessoa bloqueada');
    } catch {
      this.toast.show('Não deu pra bloquear agora. Tenta de novo?');
    } finally {
      this.busyId.set(null);
    }
  }

  protected async cancel(r: ConnectionRequest): Promise<void> {
    if (this.busyId()) return;
    this.busyId.set(r.id);
    try {
      await this.data.cancelConnectionRequest(r.id);
      this.toast.show('Pedido cancelado');
    } catch {
      this.toast.show('Não deu pra cancelar agora. Tenta de novo?');
    } finally {
      this.busyId.set(null);
    }
  }
}
