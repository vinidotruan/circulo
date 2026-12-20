import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input, model, output, signal } from '@angular/core';
import { ButtonComponent } from '../button/button.component';
import { readSpotifyLink, spotifyInfo, spotifyTrackId, spotifyTrackUrl } from '../spotify/spotify-link';
import { SpotifyLogoComponent } from '../spotify/spotify-logo.component';
import { SpotifyTrackComponent } from '../spotify/spotify-track.component';
import { pending, SkeletonComponent, SkeletonGroupComponent } from '../skeleton/skeleton.component';

/** Um item das coisinhas do casal (cor favorita, série…). */
export interface CoupleFact {
  id: string;
  label: string;
  emoji: string;
  /** Exemplo mostrado no campo vazio. */
  example: string;
  /** Aceita link de música do Spotify: em vez do texto, mostra o cartão com capa e nome. */
  spotify?: boolean;
}

export interface FactChange {
  id: string;
  value: string;
}

let nextId = 0;

/**
 * Coisinhas do casal: cada um conta as suas e as duas respostas ficam lado a lado.
 * Só mostra e edita; quem guarda o rascunho e salva é a página.
 */
@Component({
  selector: 'mm-couple-facts',
  imports: [ButtonComponent, SpotifyLogoComponent, SpotifyTrackComponent, SkeletonComponent, SkeletonGroupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="box" [attr.aria-labelledby]="id">
      <header>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M12 20s-8-4.6-8-10.3A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.7C20 15.4 12 20 12 20z" />
        </svg>
        <h2 class="title" [id]="id">Coisinhas de vocês</h2>
        <span class="hint">só vocês dois veem</span>
      </header>

      @if (loading()) {
        <!-- Sem editar antes de chegar: o que já foi contado ainda não está na tela. -->
        <div class="list" aria-busy="true">
          <mm-skeleton-group label="Carregando as coisinhas">
            @for (r of [1, 2]; track r) {
              <div class="row">
                <span class="dt"><mm-skeleton width="7em" /></span>
                <span class="dd"><span class="who"><mm-skeleton width="3em" /></span><mm-skeleton width="6em" /></span>
                <span class="dd"><span class="who"><mm-skeleton width="3em" /></span><mm-skeleton width="5em" /></span>
              </div>
            }
          </mm-skeleton-group>
        </div>
        <mm-button variant="secondary" [block]="true" [disabled]="true">Contar as minhas</mm-button>
      } @else if (editing()) {
        <form class="form" (submit)="$event.preventDefault(); save.emit()">
          @for (f of facts(); track f.id) {
            @if (track(f, mine()); as t) {
              <div class="field" role="group" [attr.aria-label]="f.label">
                <span><span aria-hidden="true">{{ f.emoji }}</span> {{ f.label }}</span>
                <mm-spotify-track [trackId]="t" />
                <mm-button class="spotify" variant="ghost" [disabled]="disabled()" (click)="change(f)">Trocar música</mm-button>
              </div>
            } @else {
              <label class="field">
                <span><span aria-hidden="true">{{ f.emoji }}</span> {{ f.label }}</span>
                <input class="mm-input" autocomplete="off" enterkeyhint="done" [attr.maxlength]="maxLength()" [placeholder]="f.example"
                  [class.song]="f.spotify" [value]="mine()[f.id] ?? ''" [disabled]="disabled()" [attr.aria-describedby]="f.spotify ? id + '-spotify' : null"
                  (input)="type(f, $any($event.target))" />
              </label>
              @if (f.spotify) {
                <p class="tip" role="status" [id]="id + '-spotify'">{{ tip(mine()[f.id]) }}</p>
                @if (spotifyPick()) {
                  <mm-button variant="secondary" [block]="true" [disabled]="disabled()" (click)="pickSpotify.emit()">
                    <mm-spotify-logo [symbol]="true" /> Escolher do meu Spotify
                  </mm-button>
                }
              }
            }
          }
          <!-- Enter no teclado envia o formulário. -->
          <button type="submit" class="mm-sr-only" tabindex="-1" aria-hidden="true"></button>
        </form>
      } @else {
        @if (shown().length) {
          <dl class="list" [class.arrive]="state.late()">
            @for (f of shown(); track f.id) {
              <div class="row" [class.wide]="track(f, theirs()) || track(f, mine())">
                <dt><span aria-hidden="true">{{ f.emoji }}</span> {{ f.label }}</dt>
                <dd><span class="who">{{ partnerName() }}</span> 
                  @if (track(f, theirs()); as t) { <mm-spotify-track [trackId]="t" /> } @else { <span [class.none]="!theirs()[f.id]">{{ theirs()[f.id] || 'Em branco por enquanto' }}</span> }
                </dd>
                <dd><span class="who">Você</span> 
                  @if (track(f, mine()); as t) { <mm-spotify-track [trackId]="t" /> } @else { <span [class.none]="!mine()[f.id]">{{ mine()[f.id] || 'Em branco por enquanto' }}</span> }
                </dd>
              </div>
            }
          </dl>
        } @else {
          <p class="empty" [class.arrive]="state.late()">Cor favorita, série, o doce que salva o dia… Conta as suas e {{ partnerName() }} vê aqui.</p>
        }
        <mm-button variant="secondary" [block]="true" (click)="editing.set(true)">{{ hasMine() ? 'Editar as minhas' : 'Contar as minhas' }}</mm-button>
      }
    </section>
  `,
  styles: `
    :host { display: block; }
    .box {
      border: var(--mm-border-width) solid var(--mm-card-border); border-radius: var(--mm-radius-md);
      background: var(--mm-surface); padding: var(--mm-space-5); box-shadow: var(--mm-shadow-md);
      display: flex; flex-direction: column; gap: var(--mm-space-4);
    }
    header { display: flex; align-items: center; gap: var(--mm-space-2); }
    header svg { color: var(--mm-primary-strong); flex-shrink: 0; }
    .title { margin: 0; font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: var(--mm-text-md); }
    .hint { margin-left: auto; font-size: var(--mm-text-xs); color: var(--mm-text-muted); text-align: right; }
    .list { margin: 0; display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 2px var(--mm-space-3); }
    /* O cartão da música não cabe em meia coluna: uma resposta embaixo da outra. */
    .row.wide { grid-template-columns: minmax(0, 1fr); gap: var(--mm-space-1); }
    .row.wide mm-spotify-track { margin-top: var(--mm-space-1); }
    .row + .row { border-top: var(--mm-border-width) solid var(--mm-border); padding-top: var(--mm-space-3); }
    dt, .dt { grid-column: 1 / -1; font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); }
    dd, .dd { margin: 0; min-width: 0; display: flex; flex-direction: column; font-size: var(--mm-text-sm); overflow-wrap: anywhere; }
    .who { font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    .none { color: var(--mm-text-muted); }
    .arrive { animation: arrive 180ms var(--mm-ease); }
    @keyframes arrive { from { opacity: 0; } }
    .empty { margin: 0; font-size: var(--mm-text-sm); color: var(--mm-text-muted); }
    .form { display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .field { display: flex; flex-direction: column; gap: var(--mm-space-1); font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); }
    .tip { margin: calc(var(--mm-space-2) * -1) 0 0; font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    .spotify { align-self: flex-start; }
    .field .mm-input { background: var(--mm-bg); box-shadow: none; font-weight: 400; }
  `,
})
export class CoupleFactsComponent {
  readonly facts = input.required<readonly CoupleFact[]>();
  readonly partnerName = input.required<string>();
  readonly theirs = input<Record<string, string>>({});
  readonly mine = input<Record<string, string>>({});
  readonly maxLength = input(80);
  readonly disabled = input(false);
  /** As coisinhas ainda não chegaram: blocos no lugar e o botão de editar fica travado. */
  readonly loading = input(false);
  protected readonly state = pending(() => !this.loading());
  readonly editing = model(false);
  /** Não se chama `change`: o evento nativo do campo sobe com esse nome e chegaria junto. */
  readonly edit = output<FactChange>();
  /** Mostra o botão que abre as músicas mais ouvidas de quem está usando. */
  readonly spotifyPick = input(false);
  readonly pickSpotify = output<void>();
  /** Enter no teclado. */
  readonly save = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly id = `mm-facts-${nextId++}`;
  protected readonly shown = computed(() => this.facts().filter((f) => this.theirs()[f.id] || this.mine()[f.id]));
  protected readonly hasMine = computed(() => this.facts().some((f) => this.mine()[f.id]));

  /** Link curto sendo conferido, e o último que o Spotify não reconheceu. */
  private readonly checking = signal<string | null>(null);
  private readonly unknown = signal<string | null>(null);

  protected track(f: CoupleFact, from: Record<string, string>): string | null {
    return f.spotify ? spotifyTrackId(from[f.id]) : null;
  }

  /** O link de música já fica limpo no campo. O curto só vira link de música depois que o Spotify diz qual é. */
  protected type(f: CoupleFact, field: HTMLInputElement): void {
    const link = f.spotify ? readSpotifyLink(field.value) : null;
    // Direto no campo: colar de novo a mesma música não muda o valor, e o Angular não redesenharia.
    const music = link?.kind === 'musica';
    if (music) field.value = spotifyTrackUrl(link.id);
    const value = field.value;
    this.edit.emit({ id: f.id, value });
    // O campo dá lugar ao cartão: sem isto o foco se perde.
    if (music) this.focusSpotify();
    if (link?.kind === 'curto') void this.expand(f.id, value, link.url);
  }

  protected change(f: CoupleFact): void {
    this.edit.emit({ id: f.id, value: '' });
    this.focusSpotify();
  }

  /** Leva a pessoa até a música: o campo pra escrever, ou o botão de trocar quando já tem cartão. */
  focusSpotify(): void {
    afterNextRender(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>('.spotify button, input.song');
      el?.focus({ preventScroll: true });
      el?.closest('.field')?.scrollIntoView({ block: 'center' });
    }, { injector: this.injector });
  }

  protected tip(value: string | undefined): string {
    const link = readSpotifyLink(value);
    if (link?.kind === 'outro') return 'Só link de música vira cartão. Este vai aparecer como texto.';
    if (link?.kind !== 'curto') return 'Escreve o nome ou cola o link da música no Spotify.';
    if (this.checking() === link.url) return 'Conferindo o link…';
    return this.unknown() === link.url
      ? 'Não deu pra conferir este link curto. Tenta colar de novo ou usa o que começa com open.spotify.com.'
      : 'Cola o link de novo pra eu conferir qual é a música.';
  }

  private async expand(id: string, typed: string, url: string): Promise<void> {
    this.checking.set(url);
    const info = await spotifyInfo(url);
    if (this.checking() === url) this.checking.set(null);
    if (!info) this.unknown.set(url);
    // A pessoa pode ter mudado o campo ou salvado enquanto o Spotify respondia.
    else if (this.editing() && this.mine()[id] === typed) this.edit.emit({ id, value: spotifyTrackUrl(info.id) });
  }
}
