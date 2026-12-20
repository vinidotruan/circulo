import { DOCUMENT } from '@angular/common';
import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { storage } from './storage';

/** Fundo e primária de cada tema (iguais aos de _circulo.scss e do index.html). */
export const THEME_BG = { claro: '#f8f5ff', escuro: '#1e1e2e' } as const;
export const THEME_PRIMARY = { claro: '#dccdfb', escuro: '#cba6f7' } as const;

export type Theme = 'claro' | 'escuro';

export interface ThemeDef {
  id: Theme;
  label: string;
  /** Cor de fundo: vai pra meta theme-color e pra amostra no seletor. */
  bg: string;
  /** Cor primária, só pra amostra no seletor. */
  primary: string;
  dark?: boolean;
}

/** Os 2 temas do Círculo (paleta do Design em src/lib/styles/_circulo.scss). Sem escolha salva, segue o sistema. */
export const THEMES: readonly ThemeDef[] = [
  { id: 'claro', label: 'Claro', bg: THEME_BG.claro, primary: THEME_PRIMARY.claro },
  { id: 'escuro', label: 'Escuro', bg: THEME_BG.escuro, primary: THEME_PRIMARY.escuro, dark: true },
];

const DEFAULT_LIGHT: Theme = 'claro';
const themeDef = (id: Theme): ThemeDef => THEMES.find((t) => t.id === id) ?? THEMES[0];

/** Tema escolhido no Perfil; sem escolha (ou valor de outra versão), segue o sistema. */
function savedTheme(): Theme | null {
  const saved = storage.get<string | null>('mm.theme', null);
  return THEMES.some((t) => t.id === saved) ? (saved as Theme) : null;
}

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  readonly themes = THEMES;
  readonly theme = signal<Theme>(savedTheme() ?? this.systemTheme());
  readonly label = computed(() => {
    const t = themeDef(this.theme());
    return `${t.label} (${t.dark ? 'escuro' : 'claro'})`;
  });

  constructor() {
    effect(() => {
      const t = this.theme();
      this.doc.documentElement.setAttribute('data-theme', t);
      this.doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeDef(t).bg);
    });
  }

  /**
   * Troca de tema escolhida num botão: o tema novo se espalha em círculo a partir dele (styles.scss, data-mm-vt).
   * Sem View Transitions (iPhone antigo) ou com movimento reduzido, troca na hora.
   */
  pick(id: Theme, from?: Element | null): void {
    if (id === this.theme()) return;
    storage.set('mm.theme', id);
    const root = this.doc.documentElement;
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!from || still || typeof this.doc.startViewTransition !== 'function') {
      this.theme.set(id);
      return;
    }
    const r = from.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const view = this.doc.defaultView;
    const w = view?.innerWidth ?? 0, h = view?.innerHeight ?? 0;
    root.style.setProperty('--mm-vt-x', `${x}px`);
    root.style.setProperty('--mm-vt-y', `${y}px`);
    // Até o canto mais longe do toque.
    root.style.setProperty('--mm-vt-r', `${Math.hypot(Math.max(x, w - x), Math.max(y, h - y))}px`);
    root.dataset['mmVt'] = 'tema';
    const t = this.doc.startViewTransition(() => {
      // A foto nova é tirada logo depois: o atributo tem que mudar aqui, sem esperar o effect.
      root.setAttribute('data-theme', id);
      this.theme.set(id);
    });
    const done = () => {
      delete root.dataset['mmVt'];
      for (const v of ['--mm-vt-x', '--mm-vt-y', '--mm-vt-r']) root.style.removeProperty(v);
    };
    t.finished.then(done, done);
  }

  /** Passa pro próximo tema da lista (botão da tela de entrada). */
  toggle(): void {
    this.theme.update((t) => THEMES[(THEMES.findIndex((x) => x.id === t) + 1) % THEMES.length].id);
    storage.set('mm.theme', this.theme());
  }

  private systemTheme(): Theme {
    try {
      return matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : DEFAULT_LIGHT;
    } catch {
      return DEFAULT_LIGHT;
    }
  }
}
