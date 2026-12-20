import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Mood, moodColor, MoodDef, moodDef, Relation, RELATION_LABEL } from '../mood';
import { AvatarComponent } from '../avatar/avatar.component';
import { MoodIconComponent } from '../mood-icon/mood-icon.component';
import { pending, SkeletonComponent } from '../skeleton/skeleton.component';

@Component({
  selector: 'mm-person-card',
  imports: [AvatarComponent, MoodIconComponent, NgTemplateOutlet, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.--mood]': 'moodVar()' },
  template: `
    @if (interactive()) {
      <button type="button" class="card tap" [attr.aria-busy]="nameLoading() || statusLoading() ? true : null" (click)="open.emit()">
        <ng-container [ngTemplateOutlet]="info" />
        <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    } @else {
      <div class="card" [attr.aria-busy]="nameLoading() || statusLoading() ? true : null"><ng-container [ngTemplateOutlet]="info" /></div>
    }

    <ng-template #info>
      @if (statusLoading()) {
        <mm-skeleton shape="circle" width="60px" height="60px" />
      } @else {
        <span class="avatar" [class.empty]="!mood()" [class.arrive]="status.late()">
          @if (mood(); as m) {
            <mm-mood-icon [mood]="m" [def]="def()" [size]="40" [photoSize]="52" />
          }
        </span>
      }
      <span class="body" [class.late]="status.late()">
        <span class="top">
          @if (nameLoading()) {
            <span class="name"><mm-skeleton width="6.5em" /></span>
          } @else {
            @if (photo() !== undefined) {
              <mm-avatar [name]="name()" [photo]="photo()!" [size]="24" [class.arrive]="nameState.late()" />
            }
            <span class="name" [class.arrive]="nameState.late()">{{ name() }}</span>
          }
          @if (relationLoading()) {
            <mm-skeleton shape="pill" width="64px" height="22px" />
          } @else {
            <span class="rel">{{ relationLabel() }}</span>
          }
        </span>
        @if (statusLoading()) {
          <!-- Duas linhas: o formato mais comum (humor e hora). Quem não marcou e quem não deixou ver ficam iguais. -->
          <span class="mood"><mm-skeleton width="8.5em" /></span>
          <span class="muted small"><mm-skeleton width="4.5em" /></span>
        } @else if (mood()) {
          <span class="mood">Hoje: <strong>{{ moodLabel() }}</strong></span>
          @if (topic()) {
            <span class="muted">Quer falar sobre: {{ topic() }}</span>
          }
          @if (when()) {
            <span class="muted small">{{ when() }}</span>
          }
        } @else {
          <span class="muted">{{ emptyText() }}</span>
        }
      </span>
    </ng-template>
  `,
  styles: `
    :host { display: block; }
    .card {
      width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: var(--mm-space-3); text-align: left;
      padding: var(--mm-space-4); border-radius: var(--mm-radius-md);
      border: var(--mm-border-width) solid var(--mm-card-border); background: var(--mm-surface); color: var(--mm-text);
      box-shadow: var(--mm-shadow-md);
      font: inherit;
    }
    /* Só o cartão que abre alguma coisa tem cara e resposta de botão. */
    .tap { cursor: pointer; transition: transform var(--mm-duration) var(--mm-ease), border-color var(--mm-duration) var(--mm-ease); }
    @media (hover: hover) {
      .tap:hover { border-color: var(--mm-border-strong); }
    }
    .tap:active { transform: scale(var(--mm-press-wide)); }
    .avatar {
      width: 60px; height: 60px; flex-shrink: 0; border-radius: 50%;
      display: grid; place-items: center;
      background: color-mix(in srgb, var(--mood) var(--mm-mood-mix), var(--mm-bg)); color: var(--mm-on-mood);
    }
    .avatar.empty { background: var(--mm-surface-raised); }
    .body { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
    .top { display: flex; align-items: center; gap: var(--mm-space-2); }
    .name { font-family: var(--mm-font-heading); font-weight: var(--mm-weight-heading); font-size: 1.0625rem; }
    .rel {
      font-size: 0.75rem; font-weight: var(--mm-weight-label); padding: 2px 10px; border-radius: var(--mm-radius-pill);
      background: var(--mm-surface-raised);
    }
    .mood { font-size: var(--mm-text-sm); }
    .muted { font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
    .chev { color: var(--mm-text-muted); flex-shrink: 0; }
    /* Chegou depois de o esqueleto aparecer: entra suave. */
    .arrive, .late > .mood, .late > .muted { animation: arrive 180ms var(--mm-ease); }
    @keyframes arrive { from { opacity: 0; } }
  `,
})
export class PersonCardComponent {
  readonly name = input.required<string>();
  readonly relation = input<Relation>('amizade');
  readonly mood = input<Mood | null>(null);
  /** O humor já com a foto da pessoa (ex.: `personMood(p)`). Com foto, ela ocupa o círculo e a cor do humor vira o aro. */
  readonly def = input<MoodDef | null>(null);
  /** Foto de perfil, pequena, ao lado do nome. null: mostra a inicial. Sem passar nada, não aparece. */
  readonly photo = input<string | null | undefined>(undefined);
  readonly topic = input<string | null>(null);
  readonly when = input<string | null>(null);
  /** Texto quando a pessoa não tem humor hoje (ex.: convite pendente). */
  readonly emptyText = input('Sem humor marcado hoje');
  /** `false` quando o cartão só mostra a pessoa (ex.: no topo da tela dela): sem seta e sem toque. */
  readonly interactive = input(true);
  /** O nome ainda não chegou: fica um bloco no lugar. */
  readonly nameLoading = input(false);
  /** Ainda não sei nem que relação é (a pessoa inteira está chegando). */
  readonly relationLoading = input(false);
  /** O humor de hoje ainda não chegou: blocos no lugar da carinha e das linhas de humor. */
  readonly statusLoading = input(false);
  readonly open = output<void>();

  protected readonly nameState = pending(() => !this.nameLoading());
  protected readonly status = pending(() => !this.statusLoading());
  protected readonly relationLabel = computed(() => RELATION_LABEL[this.relation()]);
  protected readonly moodLabel = computed(() => {
    const m = this.mood();
    return m ? (this.def()?.label ?? moodDef(m).label) : '';
  });
  protected readonly moodVar = computed(() => {
    const m = this.mood();
    return m ? moodColor(m) : 'transparent';
  });
}
