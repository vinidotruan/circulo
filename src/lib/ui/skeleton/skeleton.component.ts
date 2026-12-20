import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, linkedSignal, signal } from '@angular/core';

/** Quanto esperar antes de mostrar o esqueleto. O que chega antes disso entra direto, sem piscar. */
export const SKELETON_DELAY_MS = 150;

/**
 * Quanto segurar o que já chegou à espera do que vem logo atrás (nomes, humor, novidades), pra tudo
 * entrar de uma vez em vez de um pedaço por vez empurrando a tela. Passou disso, entra o que tiver.
 */
export const ARRIVE_TOGETHER_MS = 400;

/** No meio de um deslize de tela não há espera: a tela nova já entra com os blocos, em vez de vazia. */
const inScreenTransition = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.hasAttribute('data-mm-nav');

/**
 * Um bloco no lugar de algo que ainda não chegou. Tem que ter a mesma altura e forma do conteúdo
 * final, pra nada pular quando ele chega.
 *
 * - `line` (padrão): uma linha de texto. Ocupa a altura da linha do texto em volta; só precisa da largura.
 * - `pill`, `block`, `circle`: peças com largura e altura próprias (chip, botão, cartão, carinha).
 *
 * Fica invisível por SKELETON_DELAY_MS e só então aparece. Com movimento reduzido, fica parado.
 * Sempre escondido do leitor de tela: quem avisa "Carregando" é o mm-skeleton-group, uma vez só.
 */
@Component({
  selector: 'mm-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class]': 'shape()',
    '[class.now]': 'now',
    '[style.width]': 'width()',
    '[style.height]': 'height()',
  },
  template: '',
  styles: `
    :host {
      display: block; position: relative; overflow: hidden; flex-shrink: 0; max-width: 100%; box-sizing: border-box;
      background: var(--mm-skeleton); border-radius: var(--mm-radius-pill);
      animation: mm-skel-in 120ms ease-out 150ms both;
    }
    :host(.now) { animation: none; }
    /* A linha ocupa a altura da linha de texto (1lh); a barra visível é mais baixa, como as letras. */
    :host(.line) { height: 0.72em; margin-block: calc((1lh - 0.72em) / 2); }
    :host(.block) { border-radius: var(--mm-radius-md); }
    :host(.circle) { border-radius: 50%; }
    :host::after {
      content: ''; position: absolute; inset: 0; transform: translateX(-100%);
      background: linear-gradient(90deg, transparent, var(--mm-skeleton-shine), transparent);
      animation: mm-skel-shine 1.5s ease-in-out 150ms infinite;
    }
    @keyframes mm-skel-in { from { opacity: 0; } }
    @keyframes mm-skel-shine { to { transform: translateX(100%); } }
    /* Movimento reduzido: sem brilho passando. A espera pra aparecer continua (não é movimento). */
    @media (prefers-reduced-motion: reduce) {
      :host { animation: mm-skel-in 1ms steps(1, end) 150ms both !important; }
      :host(.now) { animation: none !important; }
      :host::after { display: none; }
    }
  `,
})
export class SkeletonComponent {
  readonly shape = input<'line' | 'pill' | 'block' | 'circle'>('line');
  /** Largura em CSS ("7em", "60%", "96px"). Sem ela, ocupa a largura toda. */
  readonly width = input<string>();
  /** Altura em CSS. Na `line` não precisa: vem do texto em volta. */
  readonly height = input<string>();
  protected readonly now = inScreenTransition();
}

/**
 * Junta os blocos de uma região que está carregando. Diz "Carregando…" uma vez só pro leitor de
 * tela; os blocos dentro ficam escondidos dele. Não muda o layout: os blocos se arrumam como se
 * estivessem direto no pai. A região em volta leva `aria-busy="true"` enquanto isso.
 */
@Component({
  selector: 'mm-skeleton-group',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="sr" role="status">{{ label() }}</span><ng-content />`,
  styles: `
    :host { display: contents; }
    .sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  `,
})
export class SkeletonGroupComponent {
  readonly label = input('Carregando');
}

/** Uma parte da tela que pode demorar pra chegar. */
export interface Pending {
  /** Ainda não chegou: a tela mostra o esqueleto. */
  readonly waiting: () => boolean;
  /** Chegou depois de o esqueleto aparecer: o conteúdo entra suave. Chegou antes: entra direto. */
  readonly late: () => boolean;
}

/**
 * Acompanha uma parte da tela a partir de "já chegou?". Serve pra troca do esqueleto pelo conteúdo
 * ser suave só quando o esqueleto apareceu de verdade; o que chega rápido não ganha animação.
 * Chamar em contexto de injeção (campo do componente).
 */
export function pending(ready: () => boolean): Pending {
  const state = linkedSignal<boolean, { since: number; late: boolean }>({
    source: ready,
    computation: (isReady, prev) => {
      if (prev && prev.source === isReady) return prev.value;
      const now = performance.now();
      // Num deslize de tela o esqueleto aparece na hora: conta como se a espera já tivesse passado.
      if (!isReady) return { since: now - (inScreenTransition() ? SKELETON_DELAY_MS : 0), late: false };
      return { since: 0, late: !!prev && now - prev.value.since >= SKELETON_DELAY_MS };
    },
  });
  // Sem isto a conta só rodaria quando a tela lesse `late()`, e ela só lê depois que o conteúdo chega:
  // perderia a hora em que a espera começou.
  effect(() => void state());
  return { waiting: () => !ready(), late: () => state().late };
}

/**
 * Junta chegadas próximas. Devolve "pode mostrar": verdade quando `first` e `rest` chegaram, ou quando
 * `first` chegou e `rest` não veio em `graceMs`. Depois de mostrar, não volta atrás enquanto `first`
 * valer (uma pessoa nova carregando não devolve a tela inteira pro esqueleto).
 * Chamar em contexto de injeção (campo do componente).
 */
export function together(first: () => boolean, rest: () => boolean, graceMs = ARRIVE_TOGETHER_MS): () => boolean {
  const released = signal(false);
  const show = computed(() => first() && (released() || rest()));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  effect(() => {
    if (!first()) {
      released.set(false);
      stop();
    } else if (show()) {
      released.set(true);
      stop();
    } else {
      timer ??= setTimeout(() => released.set(true), graceMs);
    }
  });
  inject(DestroyRef).onDestroy(stop);
  return show;
}
