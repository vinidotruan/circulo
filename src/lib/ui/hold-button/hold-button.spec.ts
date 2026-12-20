import { TestBed } from '@angular/core/testing';
import { HOLD_MS, HoldButtonComponent } from './hold-button.component';

describe('segurar para confirmar', () => {
  function make() {
    const f = TestBed.createComponent(HoldButtonComponent);
    f.componentRef.setInput('label', 'Segure para desfazer a conexão');
    const confirmed = vi.fn();
    const fallback = vi.fn();
    f.componentInstance.confirmed.subscribe(confirmed);
    f.componentInstance.fallback.subscribe(fallback);
    f.detectChanges();
    const button = (f.nativeElement as HTMLElement).querySelector('button')!;
    const pointer = (type: string) => {
      const e = new Event(type) as PointerEvent;
      Object.defineProperty(e, 'button', { value: 0 });
      button.dispatchEvent(e);
      f.detectChanges();
    };
    return { f, button, pointer, confirmed, fallback };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('só vale segurando até encher', () => {
    const { button, pointer, confirmed } = make();
    pointer('pointerdown');
    expect(button.classList.contains('held')).toBe(true);
    vi.advanceTimersByTime(HOLD_MS - 10);
    expect(confirmed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it('soltar antes não faz nada e avisa para segurar', () => {
    const { f, pointer, confirmed } = make();
    pointer('pointerdown');
    vi.advanceTimersByTime(400);
    pointer('pointerup');
    vi.advanceTimersByTime(HOLD_MS);
    expect(confirmed).not.toHaveBeenCalled();
    expect((f.nativeElement as HTMLElement).querySelector('[role=status]')!.textContent).toContain('Segure até encher');
  });

  it('teclado e leitor de tela confirmam pela janela de sempre', () => {
    const { button, confirmed, fallback } = make();
    button.dispatchEvent(new MouseEvent('click', { detail: 0 }));
    expect(fallback).toHaveBeenCalledOnce();
    button.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(fallback).toHaveBeenCalledOnce();
    expect(confirmed).not.toHaveBeenCalled();
  });
});
