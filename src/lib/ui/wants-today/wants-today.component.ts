import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, signal } from '@angular/core';
import { SkeletonComponent } from '../skeleton/skeleton.component';
import { ChangeStamp, Cartao, montarCartao, quandoMudou, ultimaMudanca, WantItem } from './wants-today.logic';

let nextId = 0;

/**
 * "O que {nome} quer hoje": uma frase de destaque, o resto em lista e a parte íntima fechada. Só leitura.
 * Só diz "hoje" quando a última mudança é de hoje, no dia do aparelho; sem hora, não diz.
 */
@Component({
  selector: 'mm-wants-today',
  imports: [SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // App aberto de um dia pro outro: ao voltar pra tela, confere o dia de novo.
  host: { '(document:visibilitychange)': 'voltou.set({})' },
  template: `
    <section class="card" [attr.aria-busy]="loading() ? true : null">
      <div class="cab">
        <h2 class="mm-h2 titulo">O que {{ name() }} quer{{ hoje() ? ' hoje' : '' }}</h2>
        <span class="tag">Só pra ver</span>
      </div>
      @if (loading()) {
        <!-- Quem diz "Carregando" pro leitor de tela é a página, uma vez só. -->
        <div class="espera">
          <mm-skeleton width="9em" />
          <mm-skeleton shape="block" height="4.5rem" />
          <mm-skeleton width="70%" />
          <mm-skeleton width="55%" />
        </div>
      } @else if (cartao(); as c) {
        @if (c.vazio) {
          <p class="apoio">Quando {{ name() }} marcar as barrinhas, elas aparecem aqui.</p>
        } @else {
          @if (quando(); as q) {
            <p class="apoio quando">{{ name() }} mudou {{ q.texto }}</p>
          }
          @if (c.frase; as frase) {
            <div class="caixa">
              @if (c.rotulo) { <small>{{ c.rotulo }}</small> }
              <p class="frase">@for (p of frase; track $index) { @if (p.forte) { <b>{{ p.texto }}</b> } @else { <ng-container>{{ p.texto }}</ng-container> } }</p>
              @if (c.aviso) { <span class="apoio">Vale pra hoje. Amanhã pode mudar.</span> }
            </div>
          }
          @if (c.semPedido) { <p class="apoio">{{ c.semPedido }}</p> }
          @if (c.lista.length) {
            <ul class="lista">
              @for (l of c.lista; track l.id) {
                <li><span class="nome">{{ l.label }}</span><strong [class.f0]="l.forca === 0">{{ l.curto }}</strong></li>
              }
            </ul>
          }
          @if (c.faltam) { <p class="apoio">{{ c.faltam }}</p> }
          @if (c.intimas.length) {
            <button type="button" class="intima" [attr.aria-expanded]="aberta()" [attr.aria-controls]="intimaId" (click)="aberta.set(!aberta())">
              <span><span aria-hidden="true">🔒</span> Só de vocês dois</span>
              <b>{{ aberta() ? 'Fechar ⌃' : 'Ver ›' }}</b>
            </button>
            @if (aberta()) {
              <ul class="lista" [id]="intimaId">
                @for (l of c.intimas; track l.id) {
                  <li><span class="nome">{{ l.label }}</span><strong [class.f0]="l.forca === 0">{{ l.curto }}</strong></li>
                }
              </ul>
            }
          }
        }
      }
    </section>
  `,
  styles: `
    :host { display: block; }
    .card {
      display: flex; flex-direction: column; gap: var(--mm-space-3); padding: var(--mm-space-4);
      border-radius: var(--mm-radius-md); background: var(--mm-surface); border: var(--mm-border-width) solid var(--mm-card-border);
      box-shadow: var(--mm-shadow-sm);
    }
    .cab { display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-2); }
    /* 20 px: exceção aceita do mock aprovado (a escala do app não tem), em rem pra acompanhar a letra do sistema. */
    .titulo { font-size: 1.25rem; flex: 1; min-width: 0; }
    .tag {
      flex-shrink: 0; font-size: var(--mm-text-xs); font-weight: var(--mm-weight-label); color: var(--mm-text-muted);
      padding: 2px 10px; border-radius: var(--mm-radius-pill); background: var(--mm-surface-raised);
    }
    .apoio { margin: 0; font-size: var(--mm-text-xs); font-weight: 400; line-height: 1.3; color: var(--mm-text-muted); }
    .quando { margin-top: calc(var(--mm-space-1) * -1); }
    .caixa {
      display: flex; flex-direction: column; gap: var(--mm-space-1); padding: 12px 14px;
      border-radius: var(--mm-radius-sm); background: var(--mm-highlight-soft); color: var(--mm-text);
    }
    .caixa small { font-size: var(--mm-text-xs); font-weight: var(--mm-weight-label); }
    .caixa .apoio { color: var(--mm-text); }
    .frase { margin: 0; font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: 1.25rem; line-height: 1.25; }
    .frase b { font-weight: 600; }
    .lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .lista li { display: flex; flex-direction: column; min-height: var(--mm-touch); justify-content: center; padding: 8px 0; border-top: var(--mm-border-width) solid var(--mm-border); }
    .lista li:first-child { border-top: 0; }
    .nome { font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); color: var(--mm-text-muted); }
    .lista strong { font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: 1.25rem; line-height: 1.2; }
    .lista strong.f0 { font-size: 1.0625rem; color: var(--mm-text-muted); }
    .intima {
      display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-2); width: 100%; min-height: var(--mm-touch);
      padding: 0; border: 0; border-top: var(--mm-border-width) solid var(--mm-border); background: none; cursor: pointer;
      font: inherit; font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); color: var(--mm-text-muted); text-align: left;
    }
    .intima b { font-weight: 700; color: var(--mm-text); }
    .espera { display: flex; flex-direction: column; gap: var(--mm-space-2); }
  `,
})
export class WantsTodayComponent {
  readonly name = input.required<string>();
  /** As barrinhas da relação (WANTS), na ordem da lista. */
  readonly wants = input.required<readonly WantItem[]>();
  /** O que a pessoa salvou (id → 0..100). */
  readonly values = input<Record<string, number>>({});
  /** Troca de pessoa: a parte íntima volta fechada. */
  readonly personId = input('');
  /** Só com o namoro confirmado pelos dois. */
  readonly intimateOpen = input(false);
  /** Person.changes: de onde sai "mudou hoje, 10:12". */
  readonly changes = input<readonly ChangeStamp[]>([]);
  /** As barrinhas dela ainda não chegaram: esqueleto, nunca a frase de vazio. */
  readonly loading = input(false);

  protected readonly intimaId = `mm-wants-today-${nextId++}`;
  protected readonly aberta = linkedSignal({ source: this.personId, computation: () => false });

  protected readonly voltou = signal({});
  protected readonly quando = computed(() => this.mudou(this.intimateOpen()));
  // Conta só a hora das barrinhas comuns, que é do que a frase fala: salvar a parte íntima hoje não faz
  // um pedido de ontem virar de hoje.
  protected readonly hoje = computed(() => this.mudou(false)?.hoje ?? false);
  protected readonly cartao = computed<Cartao>(() =>
    montarCartao(this.name(), this.wants(), this.values(), this.intimateOpen(), this.hoje()));

  private mudou(intimaAberta: boolean) {
    this.voltou();
    const at = ultimaMudanca(this.changes(), intimaAberta);
    return at ? quandoMudou(at, new Date()) : null;
  }
}
