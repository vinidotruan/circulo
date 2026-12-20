import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ARRIVE_TOGETHER_MS, CoupleFactsComponent, MuralComponent, pending, PersonCardComponent, SKELETON_DELAY_MS, SkeletonComponent, SkeletonGroupComponent, together, WantSliderComponent } from '..';

@Component({
  imports: [SkeletonComponent, SkeletonGroupComponent],
  template: `<mm-skeleton-group label="Carregando pessoas"><mm-skeleton width="6em" /><mm-skeleton shape="circle" width="60px" height="60px" /></mm-skeleton-group>`,
})
class Host {}

const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;

describe('esqueleto', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-mm-nav');
  });

  it('o leitor de tela ouve "Carregando" uma vez só; os blocos ficam escondidos dele', () => {
    const f = TestBed.createComponent(Host);
    f.detectChanges();
    const status = el(f).querySelectorAll('[role="status"]');
    expect(status.length).toBe(1);
    expect(status[0].textContent).toBe('Carregando pessoas');
    const blocks = [...el(f).querySelectorAll('mm-skeleton')];
    expect(blocks.length).toBe(2);
    expect(blocks.every((b) => b.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('o bloco leva a forma e o tamanho pedidos', () => {
    const f = TestBed.createComponent(Host);
    f.detectChanges();
    const [line, circle] = [...el(f).querySelectorAll<HTMLElement>('mm-skeleton')];
    expect(line.classList.contains('line')).toBe(true);
    expect(line.style.width).toBe('6em');
    expect(circle.classList.contains('circle')).toBe(true);
    expect(circle.style.height).toBe('60px');
  });

  it('num deslize de tela o bloco aparece na hora, sem a espera', () => {
    const calm = TestBed.createComponent(SkeletonComponent);
    calm.detectChanges();
    expect(el(calm).classList.contains('now')).toBe(false);

    document.documentElement.setAttribute('data-mm-nav', 'abrir');
    const sliding = TestBed.createComponent(SkeletonComponent);
    sliding.detectChanges();
    expect(el(sliding).classList.contains('now')).toBe(true);
  });
});

describe('troca do esqueleto pelo conteúdo', () => {
  const watch = (ready: () => boolean) => TestBed.runInInjectionContext(() => pending(ready));
  let clock = 0;
  beforeEach(() => {
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-mm-nav');
  });

  it('o que já estava pronto entra direto, sem animação', () => {
    const p = watch(signal(true));
    expect(p.waiting()).toBe(false);
    expect(p.late()).toBe(false);
  });

  it('chegou antes de o esqueleto aparecer: entra direto', () => {
    const ready = signal(false);
    const p = watch(ready);
    expect(p.waiting()).toBe(true);
    expect(p.late()).toBe(false);
    clock += SKELETON_DELAY_MS - 50;
    ready.set(true);
    expect(p.waiting()).toBe(false);
    expect(p.late()).toBe(false);
  });

  it('chegou depois de o esqueleto aparecer: entra suave', () => {
    const ready = signal(false);
    const p = watch(ready);
    expect(p.late()).toBe(false);
    clock += SKELETON_DELAY_MS + 400;
    ready.set(true);
    expect(p.late()).toBe(true);
  });

  it('conta a espera desde que ela começou, mesmo que a tela só pergunte depois de o conteúdo chegar', () => {
    const ready = signal(false);
    const p = watch(ready);
    TestBed.tick();
    clock += SKELETON_DELAY_MS + 400;
    ready.set(true);
    expect(p.late()).toBe(true);
  });

  it('seção que pode nem existir: só conta como atrasada se chegar depois de a tela já estar à vista', () => {
    const shown = signal(false);
    const has = signal(false);
    const p = watch(() => !shown() || has());
    TestBed.tick();
    clock += 2000;
    shown.set(true);
    TestBed.tick();
    clock += SKELETON_DELAY_MS + 400;
    has.set(true);
    expect(p.late()).toBe(true);
  });

  it('num deslize de tela o esqueleto já estava à vista: o conteúdo entra suave mesmo chegando logo', () => {
    document.documentElement.setAttribute('data-mm-nav', 'aba-direita');
    const ready = signal(false);
    const p = watch(ready);
    expect(p.late()).toBe(false);
    clock += 40;
    ready.set(true);
    expect(p.late()).toBe(true);
  });
});

describe('chegadas próximas entram juntas', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (first: boolean, rest: boolean) => {
    const a = signal(first);
    const b = signal(rest);
    const show = TestBed.runInInjectionContext(() => together(a, b));
    TestBed.tick();
    return { a, b, show };
  };

  it('tudo pronto desde o começo: mostra na hora', () => {
    expect(make(true, true).show()).toBe(true);
  });

  it('o resto chega logo atrás: espera por ele e mostra tudo de uma vez', () => {
    const { b, show } = make(true, false);
    expect(show()).toBe(false);
    vi.advanceTimersByTime(ARRIVE_TOGETHER_MS - 100);
    expect(show()).toBe(false);
    b.set(true);
    expect(show()).toBe(true);
  });

  it('o resto demora: passado o instante de espera, mostra o que tem', () => {
    const { show } = make(true, false);
    vi.advanceTimersByTime(ARRIVE_TOGETHER_MS);
    expect(show()).toBe(true);
  });

  it('sem a primeira parte não mostra nada, nem com o tempo', () => {
    const { show } = make(false, true);
    vi.advanceTimersByTime(ARRIVE_TOGETHER_MS * 3);
    expect(show()).toBe(false);
  });

  it('depois de mostrar não volta atrás quando outra parte começa a carregar', () => {
    const { b, show } = make(true, true);
    b.set(false);
    TestBed.tick();
    expect(show()).toBe(true);
  });
});

describe('peças esperando os dados', () => {
  it('cartão de pessoa: sem nome e sem dizer que não marcou o humor antes da hora', () => {
    const f = TestBed.createComponent(PersonCardComponent);
    f.componentRef.setInput('name', '…');
    f.componentRef.setInput('nameLoading', true);
    f.componentRef.setInput('statusLoading', true);
    f.detectChanges();
    expect(el(f).textContent).not.toContain('…');
    expect(el(f).textContent).not.toContain('Sem humor marcado');
    expect(el(f).querySelector('.card')!.getAttribute('aria-busy')).toBe('true');

    f.componentRef.setInput('nameLoading', false);
    f.componentRef.setInput('statusLoading', false);
    f.componentRef.setInput('name', 'Dany');
    f.detectChanges();
    expect(el(f).textContent).toContain('Dany');
    expect(el(f).textContent).toContain('Sem humor marcado hoje');
    expect(el(f).querySelector('mm-skeleton')).toBeNull();
    expect(el(f).querySelector('.card')!.hasAttribute('aria-busy')).toBe(false);
  });

  it('cartão de pessoa: sem humor fica igual, tenha a pessoa não marcado ou não deixado ver', () => {
    const card = (topic: string | null) => {
      const f = TestBed.createComponent(PersonCardComponent);
      f.componentRef.setInput('name', 'Ana');
      f.componentRef.setInput('mood', null);
      f.componentRef.setInput('topic', topic);
      f.detectChanges();
      return el(f).innerHTML;
    };
    expect(card(null)).toBe(card('qualquer assunto'));
  });

  it('barrinha: enquanto o valor não chega não dá pra mexer; o nome já aparece', () => {
    const f = TestBed.createComponent(WantSliderComponent);
    f.componentRef.setInput('label', 'Carinho');
    f.componentRef.setInput('loading', true);
    f.detectChanges();
    expect(el(f).querySelector('input')).toBeNull();
    expect(el(f).textContent).toContain('Carinho');
    f.componentRef.setInput('loading', false);
    f.detectChanges();
    expect(el(f).querySelector('input')).not.toBeNull();
  });

  it('coisinhas: não dá pra editar antes de chegarem', () => {
    const f = TestBed.createComponent(CoupleFactsComponent);
    f.componentRef.setInput('facts', [{ id: 'cor', label: 'Cor favorita', emoji: '🎨', example: 'Verde' }]);
    f.componentRef.setInput('partnerName', 'Dany');
    f.componentRef.setInput('loading', true);
    f.detectChanges();
    expect(el(f).querySelector('button')!.disabled).toBe(true);
    expect(el(f).querySelectorAll('[role="status"]').length).toBe(1);
    expect(el(f).textContent).not.toContain('Conta as suas');
  });

  it('mural: não diz que está vazio enquanto os recados não chegam, e já dá pra escrever', () => {
    const f = TestBed.createComponent(MuralComponent);
    f.componentRef.setInput('loading', true);
    f.detectChanges();
    expect(el(f).textContent).not.toContain('Espaço livre pro primeiro recado');
    expect(el(f).querySelector('textarea')!.disabled).toBe(false);
    expect(el(f).querySelectorAll('[role="status"]').length).toBe(1);
    f.componentRef.setInput('loading', false);
    f.detectChanges();
    expect(el(f).textContent).toContain('Espaço livre pro primeiro recado');
  });
});
