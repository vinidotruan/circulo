import { Directive, ElementRef, effect, inject, input, OnDestroy } from '@angular/core';

/**
 * Número que conta até o valor novo (400 ms, desacelerando). Com movimento reduzido, troca de uma vez.
 * O texto final é sempre o do formato, então leitor de tela e print veem o valor certo.
 */
@Directive({ selector: '[mmCountUp]' })
export class CountUpDirective implements OnDestroy {
  readonly mmCountUp = input.required<number>();
  readonly countFormat = input<(n: number) => string>((n) => String(n));
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private shown: number | undefined;
  private frame = 0;

  constructor() {
    effect(() => {
      const to = this.mmCountUp();
      const format = this.countFormat();
      cancelAnimationFrame(this.frame);
      const from = this.shown;
      this.shown = to;
      const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (from === undefined || from === to || still) {
        this.el.nativeElement.textContent = format(to);
        return;
      }
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 400);
        const eased = 1 - (1 - t) ** 3;
        const v = t < 1 ? Math.round((from + (to - from) * eased) * 100) / 100 : to;
        this.el.nativeElement.textContent = format(v);
        if (t < 1) this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
  }
}
