import { TestBed } from '@angular/core/testing';
import { WantSliderComponent } from './want-slider.component';

describe('barrinha "o que eu quero"', () => {
  function make(value: number) {
    const f = TestBed.createComponent(WantSliderComponent);
    f.componentRef.setInput('label', 'Carinho');
    f.componentRef.setInput('value', value);
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    return { f, host, input: host.querySelector('input')!, track: host.querySelector('.track')! };
  }

  it('passa a posição de 0 a 1 para a cor e o balão', () => {
    const { host } = make(70);
    expect(host.style.getPropertyValue('--mm-v')).toBe('0.7');
  });

  it('segurar mostra o balão com a palavra; soltar em qualquer lugar esconde', () => {
    const { f, host, input, track } = make(90);
    expect(host.querySelector('.bub')!.textContent!.trim()).toBe('Bem mais');
    expect(host.querySelector('.bub')!.getAttribute('aria-hidden')).toBe('true');
    expect(track.classList.contains('drag')).toBe(false);

    input.dispatchEvent(new Event('pointerdown'));
    f.detectChanges();
    expect(track.classList.contains('held')).toBe(true);
    // Só tocar não é arrastar: o preenchimento ainda desliza até o ponto.
    expect(track.classList.contains('drag')).toBe(false);
    input.dispatchEvent(new Event('pointermove'));
    f.detectChanges();
    expect(track.classList.contains('drag')).toBe(true);

    window.dispatchEvent(new Event('pointerup'));
    f.detectChanges();
    expect(track.classList.contains('held')).toBe(false);
    expect(track.classList.contains('drag')).toBe(false);
  });
});
