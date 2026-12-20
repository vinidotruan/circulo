import type { AnimationCallbackEvent } from '@angular/core';

/** Recado novo abre o lugar dele em 240 ms; apagado fecha em 180 ms. Os de baixo deslizam em vez de pular. */
export const POST_OPEN_MS = 240;
export const POST_CLOSE_MS = 180;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'; // --mm-ease

/**
 * Animação de entrada e saída de cada recado (`(animate.enter)` e `(animate.leave)` no `<li>`).
 * É feita em JS porque o balão não tem altura fixa: mede a altura e anima dela até zero.
 * A primeira leva da lista (abrir a tela, os recados chegando do banco) aparece parada: só o que chega depois abre espaço.
 * Com menos movimento, nada anima (a regra global de CSS não alcança animação feita em JS).
 */
export function postSpace() {
  let armed = false;
  let arming = false;
  const still = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const frames = (el: HTMLElement) => {
    const css = getComputedStyle(el);
    const gap = parseFloat(getComputedStyle(el.parentElement ?? el).rowGap) || 0;
    const open = { minHeight: '0px', height: `${el.offsetHeight}px`, paddingTop: css.paddingTop, paddingBottom: css.paddingBottom, marginBottom: '0px', opacity: 1 };
    // O espaço entre balões também some, senão o vão fica lá até o fim.
    const shut = { minHeight: '0px', height: '0px', paddingTop: '0px', paddingBottom: '0px', marginBottom: `${-gap}px`, opacity: 0 };
    return { open, shut };
  };

  const run = (el: HTMLElement, from: Keyframe, to: Keyframe, duration: number, done: () => void, fill: FillMode) => {
    el.style.overflow = 'clip';
    const a = el.animate([from, to], { duration, easing: EASE, fill });
    const end = () => {
      el.style.overflow = '';
      done();
    };
    a.finished.then(end, end);
  };

  return {
    in: ({ target, animationComplete }: AnimationCallbackEvent) => {
      if (!armed) {
        if (!arming) {
          arming = true;
          setTimeout(() => (armed = true));
        }
        animationComplete();
        return;
      }
      const el = target as HTMLElement;
      if (still() || typeof el.animate !== 'function') return animationComplete();
      const { open, shut } = frames(el);
      run(el, shut, open, POST_OPEN_MS, animationComplete, 'none');
    },
    out: ({ target, animationComplete }: AnimationCallbackEvent) => {
      const el = target as HTMLElement;
      if (still() || typeof el.animate !== 'function') return animationComplete();
      const { open, shut } = frames(el);
      // Fica fechado até sair do DOM, senão pisca aberto por um quadro.
      run(el, open, shut, POST_CLOSE_MS, animationComplete, 'forwards');
    },
  };
}
