import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { face, litIndex, PULL_TIMEOUT_MS, PULL_TRIGGER, pullAngle, pullMood, PullRefreshComponent, resist, ringFill } from '..';

@Component({
  imports: [PullRefreshComponent],
  template: `
    <mm-pull-refresh [enabled]="enabled()" [action]="action" (failed)="failed = failed + 1" (refreshed)="done = done + 1" />
    <div class="paper"></div>
    <input type="range" />
    <p class="list">lista</p>
  `,
})
class Host {
  readonly enabled = signal(true);
  calls = 0;
  failed = 0;
  done = 0;
  result: Promise<void> = Promise.resolve();
  readonly action = () => { this.calls++; return this.result; };
}

/** jsdom não monta Touch: o evento leva só o que o componente lê (touches[0].clientX/Y). */
function touch(type: string, target: Element, x = 0, y = 0): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const list = type === 'touchend' ? [] : [{ clientX: x, clientY: y }];
  Object.defineProperty(e, 'touches', { value: list });
  target.dispatchEvent(e);
  return e;
}

/** Puxa de (x, 0) até (x + dx, dy) em passos e solta. */
function pull(target: Element, dy: number, dx = 0): Event[] {
  touch('touchstart', target, 0, 0);
  const moves = [0.25, 0.5, 1].map((k) => touch('touchmove', target, dx * k, dy * k));
  touch('touchend', target);
  return moves;
}

describe('puxar para recarregar', () => {
  let f: ReturnType<typeof TestBed.createComponent<Host>>;
  let host: Host;
  let pr: HTMLElement;
  const q = (s: string) => (f.nativeElement as HTMLElement).querySelector(s)!;
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); f.detectChanges(); };

  beforeEach(() => {
    vi.useFakeTimers();
    f = TestBed.createComponent(Host);
    host = f.componentInstance;
    f.detectChanges();
    pr = q('mm-pull-refresh') as HTMLElement;
  });
  afterEach(() => {
    f.destroy();
    vi.useRealTimers();
  });

  it('o ponteiro sai do "choroso" e chega no "alegre" no ponto de soltar, como na abertura', () => {
    expect(pullAngle(0)).toBe(-62.5);
    expect(pullAngle(PULL_TRIGGER)).toBe(12.5);
    expect(pullAngle(PULL_TRIGGER * 2)).toBe(12.5);
    expect(litIndex(-62.5)).toBe(0);
    expect(litIndex(12.5)).toBe(3);
    expect(resist(1000)).toBeLessThanOrEqual(140);
    expect(pullAngle(PULL_TRIGGER / 2)).toBe(-25);
  });

  it('o rosto sai de triste (boca para baixo e lagriminha) e chega sorrindo no ponto de soltar', () => {
    const sad = face(pullMood(0));
    const happy = face(pullMood(PULL_TRIGGER));
    expect(sad.mouth).toBe('M38 88Q64 60 90 88'); // a curva sobe no meio: boca para baixo
    expect(happy.mouth).toBe('M38 82Q64 112 90 82'); // desce no meio: sorriso
    expect(sad.tear).toBe(1);
    expect(face(0.5).tear).toBe(0); // a lagriminha some antes da metade
    expect(happy.tear).toBe(0);
    expect(sad.eye).toBeLessThan(happy.eye);
    expect(face(pullMood(PULL_TRIGGER * 3))).toEqual(happy);
  });

  it('o anel enche conforme puxa e fecha no ponto de soltar', () => {
    expect(ringFill(0)).toBe(0);
    expect(ringFill(PULL_TRIGGER / 4)).toBe(25);
    expect(ringFill(PULL_TRIGGER)).toBe(100);
    expect(ringFill(PULL_TRIGGER * 2)).toBe(100);
  });

  it('na tela: puxando, o rosto e o anel seguem o dedo; as carinhas depois do 😊 ficam apagadas', () => {
    const list = q('.list');
    touch('touchstart', list, 0, 0);
    touch('touchmove', list, 0, 10);
    touch('touchmove', list, 0, 20 / 0.55); // 20 de 80 já com a resistência
    f.detectChanges();
    expect(pr.style.getPropertyValue('--mm-pull-ring')).toBe('25');
    expect(q('.s').getAttribute('d')).toBe(face(0.25).mouth);
    expect([...pr.querySelectorAll('i')].map((i) => i.classList.contains('off'))).toEqual([false, false, false, false, true, true]);
    touch('touchend', list);
  });

  it('puxando até o ponto e soltando, recarrega; quando chega, o medidor sai', async () => {
    const moves = pull(q('.list'), 400);
    expect(moves.every((e) => e.defaultPrevented)).toBe(true);
    f.detectChanges();
    expect(host.calls).toBe(1);
    expect(pr.classList.contains('refreshing')).toBe(true);
    expect(pr.style.getPropertyValue('--mm-pull-ring')).toBe('0'); // o arco que gira vem do CSS
    vi.advanceTimersByTime(450); // meio caminho do vai e volta
    f.detectChanges();
    const swinging = q('.s').getAttribute('d');
    expect(swinging).not.toBe(face(0).mouth);
    expect(swinging).not.toBe(face(1).mouth);
    await flush();
    expect(pr.classList.contains('done')).toBe(true);
    expect(host.done).toBe(1);
    vi.advanceTimersByTime(260); // termina o caminho até o 😊
    f.detectChanges();
    expect(q('.s').getAttribute('d')).toBe(face(1).mouth);
    expect(pr.style.getPropertyValue('--mm-pull-ring')).toBe('100');
    expect(pr.style.getPropertyValue('--mm-pull-angle')).toBe('12.5deg');
    vi.advanceTimersByTime(400);
    f.detectChanges();
    expect(pr.classList.contains('leaving')).toBe(true);
    vi.advanceTimersByTime(200);
    f.detectChanges();
    expect(pr.classList.contains('idle')).toBe(true);
  });

  it('movimento reduzido: parado no 😊 sorrindo, com o anel inteiro, desde o começo', () => {
    const old = window.matchMedia;
    window.matchMedia = ((m: string) => ({ matches: m.includes('reduce') })) as unknown as typeof window.matchMedia;
    const g = TestBed.createComponent(Host);
    g.detectChanges();
    const el = (g.nativeElement as HTMLElement).querySelector('mm-pull-refresh') as HTMLElement;
    const list = (g.nativeElement as HTMLElement).querySelector('.list')!;
    touch('touchstart', list, 0, 0);
    touch('touchmove', list, 0, 10);
    touch('touchmove', list, 0, 20);
    g.detectChanges();
    expect(el.querySelector('.s')!.getAttribute('d')).toBe(face(1).mouth);
    expect(el.style.getPropertyValue('--mm-pull-ring')).toBe('100');
    expect(el.style.getPropertyValue('--mm-pull-angle')).toBe('12.5deg');
    touch('touchend', list);
    g.destroy();
    window.matchMedia = old;
  });

  it('soltando antes do ponto, não recarrega', () => {
    pull(q('.list'), 60);
    f.detectChanges();
    expect(host.calls).toBe(0);
    expect(pr.classList.contains('idle')).toBe(true);
  });

  it('não mexe no desenho, na barrinha nem em quem rola para o lado', () => {
    pull(q('.paper'), 400);
    pull(q('input'), 400);
    const sideways = pull(q('.list'), 120, 300);
    f.detectChanges();
    expect(host.calls).toBe(0);
    expect(sideways.some((e) => e.defaultPrevented)).toBe(false);
  });

  it('com a página rolada, puxar é só rolar', () => {
    Object.defineProperty(window, 'scrollY', { value: 200, configurable: true });
    pull(q('.list'), 400);
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    expect(host.calls).toBe(0);
  });

  it('desligado, não recarrega e devolve o "puxar" do navegador', () => {
    expect(document.documentElement.style.overscrollBehaviorY).toBe('contain');
    host.enabled.set(false);
    f.detectChanges();
    expect(document.documentElement.style.overscrollBehaviorY).toBe('');
    pull(q('.list'), 400);
    expect(host.calls).toBe(0);
  });

  it('sem resposta em 8 s, desiste e avisa uma vez', async () => {
    host.result = new Promise(() => undefined);
    pull(q('.list'), 400);
    vi.advanceTimersByTime(PULL_TIMEOUT_MS);
    await flush();
    expect(host.failed).toBe(1);
    expect(host.done).toBe(0);
    expect(pr.classList.contains('leaving')).toBe(true);
  });

  it('se falhar, avisa e sai', async () => {
    host.result = Promise.reject(new Error('rede'));
    host.result.catch(() => undefined);
    pull(q('.list'), 400);
    await flush();
    expect(host.failed).toBe(1);
  });
});
