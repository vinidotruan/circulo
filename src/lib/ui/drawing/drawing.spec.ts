import { TestBed } from '@angular/core/testing';
import { DrawingComponent, firstView } from './drawing.component';
import { DrawingPadComponent } from './drawing-pad.component';
import { DRAW_IN_MAX_MS, drawInTimings, DRAWING_MAX_CHARS, encodeDrawing, isDrawing, parseDrawing, SHAKY_MS, shakyPaths, strokePath } from './drawing';

describe('formato do desenho', () => {
  it('ida e volta sem perder nada', () => {
    const strokes = [{ ink: 0, width: 1, points: [500, 330, 480, 230] }, { ink: 5, width: 2, points: [0, 1000] }];
    expect(encodeDrawing(strokes)).toBe('1;01,500,330,480,230;52,0,1000');
    expect(parseDrawing(encodeDrawing(strokes))).toEqual(strokes);
    expect(encodeDrawing([])).toBe('');
  });

  it('nada fora do formato passa: vem de outra pessoa', () => {
    for (const bad of ['', '1', '1;', '2;00,1,1', '1;60,1,1', '1;03,1,1', '1;00,1', '1;00,1,1,', '1;00,1001,1', '1;00,-1,1', '1;00,1,1\n', '<svg onload=x>', null, undefined, 7, {}]) {
      expect(isDrawing(bad), String(bad)).toBe(false);
    }
    expect(isDrawing('1;00' + ',10,10'.repeat(DRAWING_MAX_CHARS / 6))).toBe(false);
  });

  it('o tremidinho é o primeiro ponto repetido: a versão antiga lê como traço normal', () => {
    const strokes = [{ ink: 4, width: 2, points: [500, 330, 480, 230], shaky: true as const }, { ink: 0, width: 0, points: [7, 7], shaky: true as const }, { ink: 0, width: 1, points: [1, 2, 30, 40] }];
    const text = encodeDrawing(strokes);
    expect(text).toBe('1;42,500,330,500,330,480,230;00,7,7,7,7;01,1,2,30,40');
    expect(text).toMatch(/^1(?:;[0-5][0-2](?:,\d{1,4},\d{1,4})+)+$/);
    expect(parseDrawing(text)).toEqual(strokes);
  });

  it('tremer dá 3 linhas diferentes, sempre as mesmas, perto da original', () => {
    const p = [100, 500, 900, 500];
    const frames = shakyPaths(p, 26);
    expect(new Set(frames).size).toBe(3);
    expect(shakyPaths(p, 26)).toEqual(frames);
    for (const d of frames) {
      const ys = d.slice(1).split(/[QL]/).map((c) => +c.trim().split(' ').at(-1)!);
      expect(ys.length).toBeGreaterThan(10);
      for (const y of ys) expect(Math.abs(y - 500)).toBeLessThan(9);
    }
  });

  it('um toque só vira uma bolinha', () => {
    expect(strokePath([10, 20])).toBe('M10 20L10 20.01');
  });
});

describe('papel de desenhar', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(DrawingPadComponent);
    const el = fixture.nativeElement as HTMLElement;
    const out: string[] = [];
    fixture.componentInstance.changed.subscribe((d) => out.push(d));
    fixture.detectChanges();
    const svg = el.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    const fire = (type: string, x: number, y: number, pointerId = 1) => {
      svg.dispatchEvent(Object.assign(new Event(type), { pointerId, pointerType: 'touch', button: 0, clientX: x, clientY: y }));
      fixture.detectChanges();
    };
    const line = (...xy: [number, number][]) => {
      fire('pointerdown', ...xy[0]);
      xy.slice(1).forEach((p) => fire('pointermove', ...p));
      fire('pointerup', ...xy.at(-1)!);
    };
    const press = (text: string) => {
      const b = [...el.querySelectorAll<HTMLButtonElement>('button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent)!.includes(text))!;
      b.click();
      fixture.detectChanges();
    };
    return { el, out, fire, line, press };
  };

  it('risca com a tinta e a espessura escolhidas, e o que sai da borda fica na borda', () => {
    const { out, line, press } = setup();
    line([10, 10], [20, 20]);
    press('Azul');
    press('Traço grosso');
    line([50, 50], [150, -20]);
    expect(out).toEqual(['1;01,100,100,200,200', '1;01,100,100,200,200;42,500,500,1000,0']);
    expect(isDrawing(out[1])).toBe(true);
  });

  it('desfazer tira um traço; depois de limpar, traz o desenho de volta', () => {
    const { out, line, press } = setup();
    line([10, 10]);
    line([20, 20]);
    press('Limpar');
    expect(out.at(-1)).toBe('');
    press('Desfazer');
    expect(out.at(-1)).toBe('1;01,100,100;01,200,200');
    press('Desfazer');
    expect(out.at(-1)).toBe('1;01,100,100');
  });

  it('o tremidinho vale do próximo traço em diante, e desfazer funciona igual', () => {
    const { out, line, press } = setup();
    line([10, 10], [20, 20]);
    press('tremidinho');
    line([50, 50], [60, 60]);
    press('tremidinho');
    line([70, 70]);
    expect(out.at(-1)).toBe('1;01,100,100,200,200;01,500,500,500,500,600,600;01,700,700');
    press('Desfazer');
    expect(out.at(-1)).toBe('1;01,100,100,200,200;01,500,500,500,500,600,600');
  });

  it('o dedo no papel não rola a página; fora do papel, rola', () => {
    const { el } = setup();
    const touch = (sel: string) => {
      const e = new Event('touchstart', { bubbles: true, cancelable: true });
      el.querySelector(sel)!.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(touch('.paper svg')).toBe(true);
    expect(touch('.row')).toBe(false);
  });

  it('a palma encostada não risca', () => {
    const { out, fire } = setup();
    fire('pointerdown', 10, 10, 1);
    fire('pointerdown', 90, 90, 2);
    fire('pointermove', 95, 95, 2);
    fire('pointerup', 95, 95, 2);
    expect(out).toEqual([]);
    fire('pointerup', 10, 10, 1);
    expect(out).toEqual(['1;01,100,100']);
  });

  it('papel cheio: o traço que não cabe fica de fora e o desenho continua', () => {
    const { el, out, line } = setup();
    const zigzag = Array.from({ length: 2200 }, (_, i): [number, number] => [i % 2 ? 90 : 10, i % 100]);
    line(...zigzag);
    expect(out).toHaveLength(1);
    line(...zigzag);
    line(...zigzag);
    expect(out.every(isDrawing)).toBe(true);
    expect(el.textContent).toContain('O papel encheu');
  });
});

describe('desenho pronto', () => {
  const show = (value: string) => {
    const fixture = TestBed.createComponent(DrawingComponent);
    fixture.componentRef.setInput('value', value);
    fixture.detectChanges();
    const lines = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('path')].map((p) => p.getAttribute('d'));
    const later = () => {
      vi.advanceTimersByTime(SHAKY_MS);
      fixture.detectChanges();
      return lines();
    };
    return { fixture, lines, later };
  };
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('só o traço tremidinho treme', () => {
    const { lines, later } = show('1;01,100,100,900,100;01,100,500,100,500,900,500');
    const [plain, shaky] = lines();
    const next = later();
    expect(next[0]).toBe(plain);
    expect(next[1]).not.toBe(shaky);
    later();
    expect(later()).toEqual([plain, shaky]);
  });

  it('desenho antigo não liga relógio nenhum', () => {
    show('1;01,100,100,900,100');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('com menos movimento, fica parado', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const { lines, later } = show('1;01,100,500,100,500,900,500');
    const before = lines();
    expect(later()).toEqual(before);
  });

  it('fora da tela para, de volta treme, e fechar desliga', () => {
    let see!: (on: boolean) => void;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) { see = (on) => cb([{ isIntersecting: on }]); }
      observe() {}
      disconnect() {}
    });
    const { fixture } = show('1;01,100,500,100,500,900,500');
    const timers = () => vi.getTimerCount();
    see(true);
    expect(timers()).toBe(1);
    see(false);
    expect(timers()).toBe(0);
    see(true);
    fixture.destroy();
    expect(timers()).toBe(0);
  });
});

describe('desenho que se desenha', () => {
  beforeEach(() => localStorage.removeItem('mm-drawings-seen'));

  it('traço por traço, cada um pelo tamanho, e nunca passa de 1,5 s', () => {
    const t = drawInTimings([
      { ink: 0, width: 1, points: [0, 0, 1000, 0] },
      { ink: 0, width: 1, points: [0, 0, 100, 0] },
      { ink: 0, width: 1, points: [500, 500] },
    ]);
    expect(t[0].delay).toBe(0);
    expect(t[1].delay).toBe(t[0].dur);
    expect(t[0].dur).toBeGreaterThan(t[1].dur);
    expect(t[2].dur).toBeGreaterThanOrEqual(40);
    const many = drawInTimings(Array.from({ length: 200 }, () => ({ ink: 0, width: 1, points: [0, 0, 1000, 1000] })));
    const last = many[many.length - 1];
    expect(last.delay + last.dur).toBeLessThanOrEqual(DRAW_IN_MAX_MS + 1);
  });

  it('só na primeira vez de quem recebeu', () => {
    const value = '1;10,500,330,480,230';
    const open = (draw: boolean) => {
      const f = TestBed.createComponent(DrawingComponent);
      f.componentRef.setInput('value', value);
      f.componentRef.setInput('draw', draw);
      f.detectChanges();
      return (f.nativeElement as HTMLElement).querySelector('svg')!;
    };
    expect(open(false).classList.contains('in')).toBe(false);
    const first = open(true);
    expect(first.classList.contains('in')).toBe(true);
    expect(first.querySelector('path')!.getAttribute('pathLength')).toBe('1');
    expect(open(true).classList.contains('in')).toBe(false);
    expect(firstView('1;10,1,1')).toBe(true);
  });
});
