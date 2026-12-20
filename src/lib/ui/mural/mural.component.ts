import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { ButtonComponent } from '../button/button.component';
import { DrawingComponent } from '../drawing/drawing.component';
import { FoguinhoComponent } from '../foguinho/foguinho.component';
import { Streak, STREAK_PAUSE_MAX_DAYS, streakLine } from '../foguinho/foguinho';
import { pending, SkeletonComponent, SkeletonGroupComponent } from '../skeleton/skeleton.component';
import { postSpace } from './post-space';

/** Um recado no mural de duas pessoas. */
export interface MuralNote {
  id: string;
  text: string;
  /** Foto do recado (data URL), opcional. */
  photo?: string;
  /** Tem foto, mas ela ainda não chegou neste aparelho. */
  photoAway?: boolean;
  /** Emoji em destaque, opcional: aparece grande. */
  emoji?: string;
  /** Desenho em traços, opcional. */
  drawing?: string;
  /** Reação de quem recebeu o recado. */
  reaction?: string;
  /** Fui eu que escrevi. */
  mine: boolean;
  /** "há 20 min", "ontem"… */
  when: string | null;
}

/** O que o mural emite ao postar. */
export interface MuralDraft {
  text: string;
  emoji: string | null;
}

/** Reação pedida: o emoji, ou null pra tirar. */
export interface MuralReaction {
  id: string;
  emoji: string | null;
}

/** Reações da fileira (tocar e segurar, ou o botão ao lado). A primeira é a do toque rápido. */
export const REACTIONS = ['💜', '😂', '😮', '😢', '🔥', '👏', '🥺', '🙏'] as const;
/** Mesmo limite das regras do banco. */
const REACTION_MAX = 16;
/** Primeiro emoji do texto, ou null se não começa com um (letra, número, espaço…). */
export function firstEmoji(text: string): string | null {
  const first = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.trim())][0]?.segment;
  if (!first || first.length > REACTION_MAX) return null;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(first) ? first : null;
}
const HOLD_MS = 450;

let nextId = 0;

/**
 * Mural compartilhado entre duas pessoas, num namoro ou numa amizade confirmada pelas duas.
 * Só mostra e emite eventos: quem decide se o mural pode abrir é a tela (e as regras do banco).
 */
@Component({
  selector: 'mm-mural',
  imports: [ButtonComponent, DrawingComponent, FoguinhoComponent, SkeletonComponent, SkeletonGroupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="box" [attr.aria-labelledby]="id + '-t'">
      <header>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5C19 15.6 12 20 12 20z" />
        </svg>
        <h2 class="title" [id]="id + '-t'">{{ title() }}</h2>
        @if (streak(); as s) {
          <span class="fogo" [class.off]="!s.days" [attr.title]="'Dias seguidos com algo dos dois'">
            <mm-foguinho [state]="s.state" [size]="30" />
            @if (s.days) { <b>{{ s.days }}</b><span class="sr"> dias seguidos</span> }
          </span>
        }
        <span class="hint">só vocês dois veem</span>
      </header>
      @if (streak(); as s) {
        <p class="streak" aria-live="polite">
          {{ streakText() }}
          @if (s.state === 'pausada') {
            <button type="button" class="link" (click)="pauseStreak.emit(0)">Retomar agora</button>
          } @else if (s.days && !pausing()) {
            <button type="button" class="link" (click)="pausing.set(true)">Pausar</button>
          }
        </p>
        @if (pausing()) {
          <div class="pause" role="group" aria-label="Pausar o foguinho">
            <span>Pausar por</span>
            @for (d of pauseDays; track d) {
              <button type="button" class="chip" (click)="pausing.set(false); pauseStreak.emit(d)">{{ d === 1 ? '1 dia' : d + ' dias' }}</button>
            }
            <button type="button" class="link" (click)="pausing.set(false)">Agora não</button>
          </div>
        }
      }

      <form class="composer" (submit)="$event.preventDefault(); send()">
        <label class="sr" [attr.for]="id + '-x'">Recado pro mural</label>
        <textarea
          [id]="id + '-x'"
          class="mm-input"
          rows="2"
          [attr.maxlength]="maxLength()"
          [placeholder]="placeholder()"
          [value]="draft()"
          [disabled]="busy()"
          (input)="draft.set($any($event.target).value)"
        ></textarea>
        <div class="emojis" role="group" aria-label="Emoji em destaque (opcional)">
          @for (e of emojis(); track e) {
            <button type="button" class="emoji" data-haptic [class.on]="pick() === e" [attr.aria-pressed]="pick() === e"
              [attr.aria-label]="'Destacar ' + e" [disabled]="busy()" (click)="pick.set(pick() === e ? null : e)">{{ e }}</button>
          }
        </div>
        @if (photo(); as src) {
          <div class="attached">
            <img [src]="src" alt="Foto que vai junto com o recado" />
            <button type="button" class="link" (click)="clearPhoto.emit()">Remover foto</button>
          </div>
        }
        <div class="bar">
          <label class="pick" [class.off]="busy()">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <rect x="3" y="6" width="18" height="14" rx="3" /><circle cx="12" cy="13" r="3.5" /><path d="M8 6l1.5-2h5L16 6" />
            </svg>
            {{ photo() ? 'Trocar foto' : 'Foto' }}
            <input type="file" accept="image/*" class="sr" [disabled]="busy()" (change)="onFile($event)" />
          </label>
          @if (canDraw()) {
            <button type="button" class="pick" [disabled]="busy()" (click)="draw.emit()">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 20l1-5L16 4l4 4L9 19z" /><path d="M13.5 6.5l4 4" />
              </svg>
              Desenho
            </button>
          }
          <div class="send">
            <span class="count" [class.near]="left() <= 20" aria-live="polite">{{ left() }}</span>
            <mm-button type="submit" [disabled]="!canSend()" [loading]="busy()">Postar</mm-button>
          </div>
        </div>
      </form>
      @if (thanks(); as t) {
        <!-- Depois de postar: um agradecimento curto e quente, que some sozinho. -->
        <p class="thanks" role="status"><span class="beat" aria-hidden="true">💜</span>{{ t }}</p>
      }

      @if (loading()) {
        <!-- O campo de escrever já funciona; só os recados ainda não chegaram. -->
        <div class="notes" aria-busy="true">
          <mm-skeleton-group label="Carregando recados">
            <div class="note wait"><span class="text"><mm-skeleton width="11em" /></span><span class="meta"><mm-skeleton width="5em" /></span></div>
            <div class="note wait mine"><span class="text"><mm-skeleton width="8em" /></span><span class="meta"><mm-skeleton width="5em" /></span></div>
          </mm-skeleton-group>
        </div>
      } @else if (notes().length === 0) {
        <p class="empty" [class.arrive]="state.late()">Espaço livre pro primeiro recado de vocês 💜</p>
      } @else {
        <ul class="notes" [class.arrive]="state.late()">
          @for (n of shown(); track n.id) {
            <li class="note" [class.mine]="n.mine" (animate.enter)="space.in($event)" (animate.leave)="space.out($event)">
              @if (n.photo; as src) {
                <img class="pic" [src]="src" [alt]="'Foto enviada por ' + (n.mine ? 'você' : partnerName())" loading="lazy" />
              } @else if (n.photoAway) {
                <p class="meta">A foto não está neste aparelho. Ela chega quando {{ partnerName() }} abrir o app.</p>
              }
              @if (n.drawing; as d) {
                <mm-drawing class="pic" [value]="d" [draw]="!n.mine" [label]="'Desenho de ' + (n.mine ? 'você' : partnerName())" />
              }
              @if (n.emoji; as e) {
                <p class="big" role="img" [attr.aria-label]="'Emoji em destaque: ' + e">{{ e }}</p>
              }
              @if (n.text) {
                <p class="text">{{ n.text }}</p>
              }
              <p class="meta">
                <span>{{ n.mine ? 'Você' : partnerName() }}@if (n.when) { · {{ n.when }} }</span>
                @if (n.mine) {
                  <button type="button" class="del" (click)="remove.emit(n.id)" [attr.aria-label]="'Apagar ' + (n.drawing ? 'desenho' : 'recado') + (n.text ? ': ' + n.text : '')">Apagar</button>
                } @else {
                  <button type="button" class="del" (click)="report.emit(n.id)" [attr.aria-label]="'Denunciar ' + (n.drawing ? 'desenho' : 'recado') + (n.text ? ': ' + n.text : '')">Denunciar</button>
                }
              </p>
              @if (n.mine) {
                @if (n.reaction; as r) {
                  <p class="react static"><span class="emo" aria-hidden="true">{{ r }}</span> {{ partnerName() }} reagiu</p>
                }
              } @else {
                <div class="reacts">
                  <button type="button" class="react" data-haptic [class.on]="!!n.reaction" [class.pop]="popped() === n.id"
                    [attr.aria-pressed]="!!n.reaction" (click)="tap(n)" (pointerdown)="hold(n)" (pointerup)="letGo()"
                    (pointerleave)="letGo()" (pointercancel)="letGo()" (contextmenu)="$event.preventDefault()">
                    <span class="emo" aria-hidden="true" (animationend)="popped.set(null)">{{ n.reaction || reaction() }}</span> {{ label(n) }}
                  </button>
                  <button type="button" class="more-r" data-haptic [attr.aria-expanded]="choosing() === n.id" [attr.aria-controls]="id + '-r-' + n.id"
                    aria-label="Escolher outra reação" (click)="choosing.set(choosing() === n.id ? null : n.id)">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                      <path d="M20 11.5A8.5 8.5 0 1 1 12.5 3" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" /><path d="M9 9.5h.01M15 9.5h.01" /><path d="M19 2v6M16 5h6" />
                    </svg>
                  </button>
                </div>
                @if (choosing() === n.id) {
                  <div class="picker" role="group" aria-label="Escolher reação" [id]="id + '-r-' + n.id" (keydown.escape)="choosing.set(null)">
                    @for (e of reactions(); track e) {
                      <button type="button" class="emoji" data-haptic [class.on]="n.reaction === e" [attr.aria-pressed]="n.reaction === e"
                        [attr.aria-label]="(n.reaction === e ? 'Tirar a reação ' : 'Reagir com ') + e" (click)="choose(n, e)">{{ e }}</button>
                    }
                    <!-- Um campo com cara de botão: tocar nele já abre o teclado, onde fica o de emojis. -->
                    <input class="emoji other" type="text" placeholder="+" autocomplete="off" enterkeyhint="done"
                      [attr.maxlength]="16" aria-label="Outro emoji, pelo teclado" (input)="typed(n, $event)" />
                  </div>
                }
              }
            </li>
          }
        </ul>
        @if (notes().length > preview()) {
          <button type="button" class="more" [attr.aria-expanded]="all()" (click)="all.set(!all())">
            {{ all() ? 'Mostrar menos' : 'Ver todos (' + notes().length + ')' }}
          </button>
        }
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
    header { display: flex; flex-wrap: wrap; align-items: center; gap: var(--mm-space-1) var(--mm-space-2); color: var(--mm-text); }
    header svg { color: var(--mm-primary-strong); flex-shrink: 0; }
    .title { margin: 0; font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: var(--mm-text-md); white-space: nowrap; }
    .hint { margin-left: auto; font-size: var(--mm-text-xs); color: var(--mm-text-muted); text-align: right; white-space: nowrap; }
    .fogo { display: inline-flex; align-items: center; gap: 2px; padding: 1px 10px 1px 2px; border-radius: var(--mm-radius-pill, 999px); background: var(--mm-surface-raised); font-size: var(--mm-text-sm); }
    .fogo.off { padding-right: 2px; }
    .streak { margin: calc(var(--mm-space-2) * -1) 0 0; font-size: var(--mm-text-sm); color: var(--mm-text-muted); }
    .link { border: 0; background: none; padding: 0 0 0 var(--mm-space-1); min-height: 32px; font: inherit; color: var(--mm-primary-strong); text-decoration: underline; cursor: pointer; }
    .pause { display: flex; flex-wrap: wrap; align-items: center; gap: var(--mm-space-2); font-size: var(--mm-text-sm); color: var(--mm-text-muted); }
    .chip { border: 1px solid var(--mm-card-border, transparent); background: var(--mm-surface-raised); color: var(--mm-text); border-radius: 999px; padding: 6px 12px; min-height: 36px; font: inherit; cursor: pointer; }
    .composer { display: flex; flex-direction: column; gap: var(--mm-space-2); }
    .composer textarea { resize: none; min-height: 64px; background: var(--mm-bg); box-shadow: none; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--mm-space-3); }
    .pick {
      display: inline-flex; align-items: center; gap: var(--mm-space-2); min-height: var(--mm-touch); padding: 0 var(--mm-space-4);
      border-radius: var(--mm-radius-pill); background: var(--mm-surface-raised); color: var(--mm-text);
      font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); cursor: pointer; position: relative;
    }
    button.pick { border: 0; font-family: inherit; }
    button.pick:disabled { opacity: 0.55; cursor: not-allowed; }
    .pick:focus-within { outline: 2px solid var(--mm-focus); outline-offset: 2px; }
    .pick.off { opacity: 0.55; cursor: not-allowed; }
    .send { margin-left: auto; display: flex; align-items: center; gap: var(--mm-space-3); }
    /* Uma linha só: os botões encolhem juntos em telas estreitas. */
    .emojis { display: grid; grid-template-columns: repeat(6, minmax(0, var(--mm-touch))); justify-content: space-between; gap: var(--mm-space-1); }
    .emoji {
      width: 100%; aspect-ratio: 1; border-radius: 50%; border: var(--mm-border-width) solid transparent;
      background: var(--mm-surface-raised); cursor: pointer; padding: 0; font-size: 1.25rem; line-height: 1;
      font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
      transition: transform var(--mm-duration) var(--mm-ease);
    }
    .emoji.on { background: var(--mm-primary); border-color: var(--mm-primary-strong); transform: scale(1.1); }
    .emoji:disabled { opacity: 0.55; cursor: not-allowed; }
    .big {
      margin: 0; font-size: 2.75rem; line-height: 1.1;
      font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
    }
    .react {
      align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; margin: var(--mm-space-1) 0 0;
      min-height: 36px; padding: 0 var(--mm-space-3); border: 0; border-radius: var(--mm-radius-pill);
      background: var(--mm-surface); color: var(--mm-text); cursor: pointer;
      font: inherit; font-size: var(--mm-text-xs); font-weight: var(--mm-weight-label);
    }
    button.react { transition: transform var(--mm-duration) var(--mm-ease), background var(--mm-duration) var(--mm-ease), color var(--mm-duration) var(--mm-ease); }
    button.react:active { transform: scale(var(--mm-press)); }
    .react.on { background: var(--mm-primary); color: var(--mm-on-primary); }
    .react.static { cursor: default; min-height: 28px; }
    .reacts { display: flex; align-items: center; gap: var(--mm-space-1); margin-top: var(--mm-space-1); }
    .reacts .react { margin: 0; -webkit-touch-callout: none; user-select: none; }
    .more-r {
      display: inline-grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%;
      background: var(--mm-surface); color: var(--mm-text-muted); cursor: pointer;
    }
    .more-r[aria-expanded="true"] { color: var(--mm-primary-strong); }
    .picker {
      /* O balão tem a largura do recado: os emojis quebram linha quando não cabem. */
      display: flex; flex-wrap: wrap; gap: var(--mm-space-1); margin-top: var(--mm-space-1);
      padding: var(--mm-space-1); border-radius: var(--mm-radius-md); background: var(--mm-surface); box-shadow: var(--mm-shadow-md);
      animation: open-row 160ms var(--mm-ease); transform-origin: left center;
    }
    @keyframes open-row { from { opacity: 0; transform: scale(0.92); } }
    .picker .emoji { width: 40px; font-size: 1.35rem; }
    .picker .emoji.on { transform: scale(1.12); }
    .picker .other { box-sizing: border-box; text-align: center; color: var(--mm-text); font-size: 1.1rem; caret-color: transparent; }
    .picker .other::placeholder { color: var(--mm-text-muted); font-weight: 700; }
    .picker .other:focus { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
    @media (prefers-reduced-motion: reduce) { .picker { animation: none; } }
    .react .emo { display: inline-block; font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif; }
    /* Só quando a pessoa acabou de reagir: o coração dá um pulo. Tirar a reação não comemora. */
    .react.pop .emo { animation: heart 300ms var(--mm-ease); }
    @keyframes heart { 0% { transform: scale(0.9); } 45% { transform: scale(1.4); } }
    .attached { display: flex; align-items: center; gap: var(--mm-space-3); }
    .attached img { width: 72px; height: 72px; border-radius: var(--mm-radius-sm); object-fit: cover; display: block; }
    .link { border: 0; background: none; padding: 0; min-height: var(--mm-touch); cursor: pointer; font: inherit; font-size: var(--mm-text-sm); font-weight: 700; color: var(--mm-primary-strong); }
    .pic { display: block; width: 100%; max-width: 220px; aspect-ratio: 1; object-fit: cover; border-radius: var(--mm-radius-sm); }
    /* O balão segue a largura do texto, e desenho não tem texto: aqui a largura é fixa. */
    mm-drawing.pic { width: 220px; }
    .count { font-size: var(--mm-text-xs); color: var(--mm-text-muted); font-variant-numeric: tabular-nums; }
    .count.near { color: var(--mm-danger); font-weight: 700; }
    .empty { margin: 0; font-size: var(--mm-text-sm); color: var(--mm-text-muted); }
    .notes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--mm-space-3); }
    .note {
      max-width: 88%; align-self: flex-start; padding: var(--mm-space-3) var(--mm-space-4);
      border-radius: var(--mm-radius-md); border-bottom-left-radius: var(--mm-space-1);
      background: var(--mm-surface-raised); color: var(--mm-text);
      display: flex; flex-direction: column; gap: var(--mm-space-1);
    }
    /* Recados mais antigos sobem de leve quando entram na tela ao rolar. Os que já estão à vista ficam parados.
       Só onde o navegador sabe ligar a animação à rolagem; nos outros, aparecem como sempre. */
    @supports (animation-timeline: view()) {
      .notes > li.note { animation: mm-note-rise linear both; animation-timeline: view(); animation-range: entry 0% entry 70%; }
      @keyframes mm-note-rise { from { opacity: 0; translate: 0 16px; } }
    }
    .note.mine {
      align-self: flex-end; background: var(--mm-primary); color: var(--mm-on-primary);
      border-bottom-left-radius: var(--mm-radius-md); border-bottom-right-radius: var(--mm-space-1);
    }
    .text { margin: 0; font-size: var(--mm-text-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
    .meta { margin: 0; display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-3); font-size: 0.75rem; color: var(--mm-text-muted); }
    /* Em cima da primária pastel o texto secundário não passa no AA: usa a cor do próprio balão. */
    .note.mine .meta { color: inherit; }
    .del, .more {
      border: 0; background: none; padding: 0; min-height: 24px; cursor: pointer;
      font: inherit; font-weight: 700; color: inherit; text-decoration: underline;
    }
    .more { align-self: center; min-height: var(--mm-touch); font-size: var(--mm-text-sm); color: var(--mm-primary-strong); text-decoration: none; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
    /* Esperando os recados: balões vazios dos dois lados, sem a cor da primária (ainda não sei de quem é). */
    .note.wait, .note.wait.mine { background: var(--mm-surface-raised); }
    .note.wait .text, .note.wait .meta { display: block; }
    .arrive { animation: arrive 180ms var(--mm-ease); }
    @keyframes arrive { from { opacity: 0; } }
    .thanks {
      display: flex; align-items: center; gap: var(--mm-space-2); margin: 0; font-size: 0.9rem; font-weight: 600; color: var(--mm-text);
      animation: thanks 2400ms var(--mm-ease) both;
    }
    .thanks .beat { display: inline-block; animation: beat 700ms var(--mm-ease) 120ms 2; }
    @keyframes thanks { 0% { opacity: 0; transform: translateY(4px); } 12%, 82% { opacity: 1; transform: none; } 100% { opacity: 0; } }
    @keyframes beat { 0%, 100% { transform: scale(1); } 30% { transform: scale(1.35); } 60% { transform: scale(0.95); } }
    @media (prefers-reduced-motion: reduce) { .thanks, .thanks .beat { animation: none; } }
  `,
})
export class MuralComponent {
  /** Recados, do mais novo pro mais antigo. */
  readonly notes = input<readonly MuralNote[]>([]);
  readonly partnerName = input('');
  readonly title = input('Mural de vocês');
  /** Foguinho: dias seguidos com algo dos dois. null: não mostra. */
  readonly streak = input<Streak | null>(null);
  /** Pausar o foguinho por N dias; 0 retoma. */
  readonly pauseStreak = output<number>();
  protected readonly pausing = signal(false);
  protected readonly pauseDays = [1, 3, STREAK_PAUSE_MAX_DAYS];
  protected readonly streakText = computed(() => {
    const s = this.streak();
    return s ? streakLine(s, this.partnerName()) : '';
  });
  readonly placeholder = input('Deixa um recado…');
  readonly maxLength = input(280);
  /** Quantos aparecem antes do "Ver todos". */
  readonly preview = input(4);
  readonly busy = input(false);
  /** Os recados ainda não chegaram: ficam blocos no lugar, sem dizer que o mural está vazio. */
  readonly loading = input(false);
  protected readonly state = pending(() => !this.loading());
  /** Mostra o botão "Desenho"; quem abre a tela de desenhar é a página. */
  readonly canDraw = input(false);
  /** Foto já escolhida pro próximo recado (data URL), pra mostrar a prévia. */
  readonly photo = input<string | null>(null);
  /** Emojis oferecidos como destaque no recado. */
  readonly emojis = input<readonly string[]>(['💜', '🥰', '😘', '🥺', '😂', '🔥']);
  /** Emoji usado no botão de reagir. */
  readonly reaction = input('💜');
  /** Emojis da fileira de reações. */
  readonly reactions = input<readonly string[]>(REACTIONS);
  readonly post = output<MuralDraft>();
  /** Reagir (ou tirar a reação) a um recado da outra pessoa. */
  readonly react = output<MuralReaction>();
  /** Arquivo de imagem escolhido; a tela converte e devolve em `photo`. */
  readonly pickPhoto = output<File>();
  readonly clearPhoto = output<void>();
  readonly draw = output<void>();
  readonly remove = output<string>();
  /** Denunciar um recado da outra pessoa. */
  readonly report = output<string>();

  protected readonly id = `mm-mural-${nextId++}`;
  protected readonly thanks = signal<string | null>(null);
  private thanksTimer?: ReturnType<typeof setTimeout>;
  private readonly cleanup = inject(DestroyRef).onDestroy(() => clearTimeout(this.thanksTimer));
  protected readonly draft = signal('');
  protected readonly pick = signal<string | null>(null);
  protected readonly all = signal(false);
  protected readonly left = computed(() => this.maxLength() - this.draft().length);
  protected readonly canSend = computed(() => (this.draft().trim().length > 0 || !!this.photo() || !!this.pick()) && this.left() >= 0);
  protected readonly shown = computed(() => (this.all() ? this.notes() : this.notes().slice(0, this.preview())));
  /** Recado novo abre o lugar dele, apagado fecha (post-space.ts). */
  protected readonly space = postSpace();
  /** Recado em que a pessoa acabou de reagir: o coração pula uma vez. */
  protected readonly popped = signal<string | null>(null);

  /** Recado com a fileira de reações aberta. */
  protected readonly choosing = signal<string | null>(null);
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** O dedo segurou até abrir a fileira: o toque que vem junto não reage. */
  private held = false;

  protected label(n: MuralNote): string {
    if (!n.reaction) return 'Amei';
    return n.reaction === this.reaction() ? 'Você amou' : 'Você reagiu';
  }

  /** Toque rápido: o "amei" de sempre, ou tira a reação que já tem. */
  protected tap(n: MuralNote): void {
    if (this.held) {
      this.held = false;
      return;
    }
    this.choose(n, n.reaction ?? this.reaction());
  }

  protected hold(n: MuralNote): void {
    this.letGo();
    this.held = false;
    this.holdTimer = setTimeout(() => {
      this.held = true;
      this.choosing.set(n.id);
    }, HOLD_MS);
  }

  protected letGo(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  /** Uma reação por pessoa: escolher a mesma tira, outra troca. */
  protected choose(n: MuralNote, emoji: string): void {
    const on = n.reaction !== emoji;
    this.popped.set(on ? n.id : null);
    this.choosing.set(null);
    this.react.emit({ id: n.id, emoji: on ? emoji : null });
  }

  /** Emoji digitado no teclado: usa o primeiro; letra ou número é ignorado. */
  protected typed(n: MuralNote, event: Event): void {
    const el = event.target as HTMLInputElement;
    const emoji = firstEmoji(el.value);
    el.value = '';
    if (!emoji) return;
    el.blur();
    this.choose(n, emoji);
  }

  protected onFile(event: Event): void {
    const el = event.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (file) this.pickPhoto.emit(file);
  }

  /** O recado foi: um agradecimento curto aparece e some sozinho. */
  celebrate(): void {
    const name = this.partnerName();
    this.thanks.set(name ? `Recado deixado. ${name} vai ver com carinho` : 'Recado deixado com carinho');
    clearTimeout(this.thanksTimer);
    this.thanksTimer = setTimeout(() => this.thanks.set(null), 2400);
  }

  /** O envio falhou: o que a pessoa escreveu volta pro campo, se ela ainda não começou outro recado. */
  restore(d: MuralDraft): void {
    if (this.draft() || this.pick()) return;
    this.draft.set(d.text);
    this.pick.set(d.emoji);
  }

  protected send(): void {
    if (!this.canSend() || this.busy()) return;
    this.post.emit({ text: this.draft().trim(), emoji: this.pick() });
    this.draft.set('');
    this.pick.set(null);
  }
}
