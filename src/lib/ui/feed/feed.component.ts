import { afterNextRender, ChangeDetectionStrategy, Component, effect, ElementRef, inject, Injector, input, output, viewChild } from '@angular/core';
import { MoodDef, moodColor } from '../mood';
import { DrawingComponent } from '../drawing/drawing.component';
import { MoodIconComponent } from '../mood-icon/mood-icon.component';

/** Uma novidade de alguém: humor compartilhado, recado no mural ou algo que a pessoa mudou e salvou. */
export interface FeedItem {
  id: string;
  personId: string;
  name: string;
  /** "há 20 min", "ontem"… */
  when: string | null;
  /** Humor compartilhado. Sem ele, vale o `kind`. */
  mood?: MoodDef;
  /** Que novidade é, quando não é humor. Padrão: recado. */
  kind?: 'recado' | 'quero' | 'coisinhas';
  /** Assunto do humor ou texto do recado. */
  text?: string;
  /** Emoji em destaque do recado. */
  emoji?: string;
  /** Foto do recado (data URL). */
  photo?: string;
  /** Desenho em traços. */
  drawing?: string;
}

const WHAT = { recado: 'Deixou um recado', quero: 'Mudou o que quer hoje', coisinhas: 'Contou uma coisinha' };

let nextId = 0;

/** Até quantos pixels de rolagem ainda conta como "no começo da faixa". */
const START_SLACK_PX = 8;

/** Faixa de novidades: cards lado a lado, que rolam na horizontal. Sem novidade, não aparece. */
@Component({
  selector: 'mm-feed',
  imports: [DrawingComponent, MoodIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length) {
      <section [attr.aria-labelledby]="id">
        <h2 class="title" [id]="id">{{ title() }}</h2>
        <ul class="strip" #strip>
          @for (i of items(); track i.id) {
            <li>
              <button type="button" class="card" (click)="open.emit(i)">
                <span class="top">
                  <span class="avatar" [style.--mood]="i.mood ? color(i.mood.id) : null">
                    @if (i.mood; as m) {
                      <mm-mood-icon [mood]="m.id" [def]="m" [size]="26" [photoSize]="34" />
                    } @else {
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        @switch (i.kind) {
                          @case ('quero') { <path d="M4 8h9M19 8h1M4 16h1M11 16h9" /><circle cx="16" cy="8" r="3" /><circle cx="8" cy="16" r="3" /> }
                          @case ('coisinhas') { <path d="M12 20s-8-4.6-8-10.3A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.7C20 15.4 12 20 12 20z" /> }
                          @default { <path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" /> }
                        }
                      </svg>
                    }
                  </span>
                  <span class="who">
                    <span class="name">{{ i.name }}</span>
                    @if (i.when) { <span class="muted">{{ i.when }}</span> }
                  </span>
                </span>
                <span class="what">
                  @if (i.mood; as m) { Humor: <strong>{{ m.label }}</strong> } @else { {{ i.drawing ? 'Fez um desenho' : what[i.kind ?? 'recado'] }} }
                </span>
                <span class="content">
                  @if (i.photo; as src) { <img class="pic" [src]="src" alt="Foto do recado" loading="lazy" /> }
                  @if (i.drawing; as d) { <mm-drawing class="art" [value]="d" /> }
                  @if (i.emoji; as e) { <span class="big">{{ e }}</span> }
                  @if (i.text) { <span class="text" [class.muted]="i.mood">{{ i.mood ? 'Quer falar sobre: ' + i.text : i.text }}</span> }
                </span>
              </button>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .title { margin: 0; font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: var(--mm-text-lg); }
    /* A faixa vai até as bordas da página; o respiro de cima e de baixo é pra não cortar a sombra. */
    .strip {
      display: flex; gap: var(--mm-space-3); list-style: none;
      margin: 0 calc(-1 * var(--mm-page-pad)); padding: var(--mm-space-3) var(--mm-page-pad) var(--mm-space-4);
      overflow-x: auto; overscroll-behavior-x: contain;
      scroll-snap-type: x proximity; scroll-padding-inline: var(--mm-page-pad); scrollbar-width: thin; scrollbar-color: var(--mm-border-strong) transparent;
    }
    li { flex: 0 0 min(232px, 80%); scroll-snap-align: start; display: flex; }
    .card {
      width: 100%; min-width: 0; display: flex; flex-direction: column; gap: var(--mm-space-2); text-align: left;
      padding: var(--mm-space-4); border-radius: var(--mm-radius-md);
      border: var(--mm-border-width) solid var(--mm-card-border); background: var(--mm-surface); color: var(--mm-text);
      box-shadow: var(--mm-shadow-md); font: inherit; cursor: pointer;
      transition: transform var(--mm-duration) var(--mm-ease), border-color var(--mm-duration) var(--mm-ease);
    }
    @media (hover: hover) {
      .card:hover { border-color: var(--mm-border-strong); }
    }
    .card:active { transform: scale(var(--mm-press-wide)); }
    .top { display: flex; align-items: center; gap: var(--mm-space-2); }
    .avatar {
      --mood: var(--mm-surface-raised);
      width: 40px; height: 40px; flex-shrink: 0; border-radius: 50%; display: grid; place-items: center;
      background: var(--mm-surface-raised); color: var(--mm-text);
    }
    .avatar:has(mm-mood-icon) { background: color-mix(in srgb, var(--mood) var(--mm-mood-mix), var(--mm-bg)); color: var(--mm-on-mood); }
    .who { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; }
    .name { font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .what { font-size: var(--mm-text-sm); }
    .art { width: 96px; }
    .content { display: flex; align-items: center; gap: var(--mm-space-2); min-width: 0; }
    .text {
      min-width: 0; font-size: var(--mm-text-sm); overflow-wrap: anywhere;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
    }
    .muted { font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    .pic { width: 56px; height: 56px; flex-shrink: 0; border-radius: var(--mm-radius-sm); object-fit: cover; }
    .big { font-size: 1.75rem; line-height: 1; flex-shrink: 0; }
  `,
})
export class FeedComponent {
  readonly items = input.required<readonly FeedItem[]>();
  readonly title = input('Novidades');
  readonly open = output<FeedItem>();
  protected readonly id = `mm-feed-${nextId++}`;
  protected readonly color = moodColor;
  protected readonly what = WHAT;

  private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');
  private readonly injector = inject(Injector);

  constructor() {
    // Novidade que chega depois entra na frente. O navegador seguraria a faixa no cartão que já
    // estava ali, e a mais nova nasceria fora da tela. Quem não rolou a faixa continua no começo.
    let first: string | undefined;
    effect(() => {
      const id = this.items()[0]?.id;
      const el = this.strip()?.nativeElement;
      const entered = first !== undefined && id !== undefined && id !== first;
      first = id;
      // Aqui a faixa ainda está como antes da novidade: dá pra saber se a pessoa rolou.
      if (!entered || !el || el.scrollLeft > START_SLACK_PX) return;
      afterNextRender(() => (el.scrollLeft = 0), { injector: this.injector });
    });
  }
}
