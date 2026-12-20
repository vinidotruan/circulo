import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import { SpotifyInfo, spotifyInfo, spotifyTrackUrl } from './spotify-link';
import { SpotifyLogoComponent } from './spotify-logo.component';

/**
 * Uma música do Spotify: capa e nome. O cartão inteiro é um link que abre no Spotify.
 * Sem internet ou sem resposta, continua ali como "Música no Spotify" e o link funciona.
 */
@Component({
  selector: 'mm-spotify-track',
  imports: [SpotifyLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="card" [href]="url()" target="_blank" rel="noopener noreferrer" [attr.aria-label]="name() + '. Ouvir no Spotify'">
      <span class="cover" aria-hidden="true">
        @if (info()?.cover; as cover) {
          <img [src]="cover" alt="" width="56" height="56" referrerpolicy="no-referrer" (error)="noCover()" />
        } @else {
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />
          </svg>
        }
      </span>
      <span class="text">
        <span class="name">{{ name() }}</span>
        <span class="sub">
          <mm-spotify-logo />
          <span class="go">Ouvir
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg>
          </span>
        </span>
      </span>
    </a>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .card {
      display: flex; align-items: center; gap: var(--mm-space-3); box-sizing: border-box; width: 100%; min-height: var(--mm-touch);
      padding: var(--mm-space-3); border-radius: var(--mm-radius-sm); background: var(--mm-surface-raised);
      color: var(--mm-text); text-decoration: none; transition: transform var(--mm-duration) var(--mm-ease);
    }
    .card:active { transform: scale(var(--mm-press-wide)); }
    .cover {
      display: grid; place-items: center; flex-shrink: 0; width: 56px; height: 56px; overflow: hidden;
      border-radius: 4px; background: var(--mm-border); color: var(--mm-text-muted);
    }
    /* A capa aparece inteira: a regra da marca não deixa cortar. */
    .cover img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
    .name {
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
      font-size: var(--mm-text-sm); font-weight: var(--mm-weight-label); line-height: 1.3;
    }
    .sub { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .go { display: inline-flex; align-items: center; gap: 2px; font-size: var(--mm-text-xs); color: var(--mm-text-muted); }
  `,
})
export class SpotifyTrackComponent {
  /** Id de 22 letras e números, já conferido por quem leu o link. */
  readonly trackId = input.required<string>();

  protected readonly info = signal<SpotifyInfo | null>(null);
  protected readonly url = computed(() => spotifyTrackUrl(this.trackId()));
  protected readonly name = computed(() => this.info()?.title || 'Música no Spotify');

  constructor() {
    effect(() => {
      const url = this.url();
      untracked(() => {
        this.info.set(null);
        void spotifyInfo(url).then((info) => {
          if (info && url === this.url()) this.info.set(info);
        });
      });
    });
  }

  protected noCover(): void {
    this.info.update((i) => i && { ...i, cover: null });
  }
}
