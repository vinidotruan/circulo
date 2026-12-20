import { effect, ElementRef, inject, Signal, signal } from '@angular/core';
import { SHAKY_FRAMES, SHAKY_MS } from './drawing';

/**
 * Qual versão da linha tremida mostrar agora. Só anda quando `on()` é verdade, o componente está na tela
 * e a pessoa não pediu menos movimento: parado, o desenho fica numa versão só.
 */
export function shakyFrame(on: () => boolean): Signal<number> {
  const frame = signal(0);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  effect((onCleanup) => {
    if (!on()) return;
    const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    let seen = !globalThis.IntersectionObserver;
    const update = () => {
      clearInterval(timer);
      if (seen && !calm?.matches) timer = setInterval(() => frame.update((f) => (f + 1) % SHAKY_FRAMES), SHAKY_MS);
    };
    const eye = seen ? null : new IntersectionObserver((entries) => {
      seen = entries.at(-1)!.isIntersecting;
      update();
    });
    eye?.observe(host);
    calm?.addEventListener?.('change', update);
    update();
    onCleanup(() => {
      clearInterval(timer);
      eye?.disconnect();
      calm?.removeEventListener?.('change', update);
    });
  });
  return frame.asReadonly();
}
