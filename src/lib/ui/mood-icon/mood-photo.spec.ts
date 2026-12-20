import { TestBed } from '@angular/core/testing';
import { FeedComponent, FeedItem, MoodDef, MoodIconComponent, PersonCardComponent } from '..';

const FOTO = 'data:image/jpeg;base64,AAAA';
const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
const comFoto: MoodDef = { id: 'carente', label: 'Carente', emoji: '🥺', photo: FOTO };
const semFoto: MoodDef = { id: 'carente', label: 'Carente', emoji: '🥺' };

describe('foto no lugar do emoji', () => {
  it('sem foto mostra o emoji no tamanho pedido', () => {
    const f = TestBed.createComponent(MoodIconComponent);
    f.componentRef.setInput('mood', 'carente');
    f.componentRef.setInput('size', 40);
    f.componentRef.setInput('photoSize', 52);
    f.detectChanges();
    expect(el(f).querySelector('img')).toBeNull();
    expect(el(f).textContent?.trim()).toBe('🥺');
    expect(el(f).style.width).toBe('40px');
    expect(el(f).classList.contains('photo')).toBe(false);
  });

  it('com foto mostra a foto, maior que o emoji quando a tela pede', () => {
    const f = TestBed.createComponent(MoodIconComponent);
    f.componentRef.setInput('mood', 'carente');
    f.componentRef.setInput('def', comFoto);
    f.componentRef.setInput('size', 40);
    f.componentRef.setInput('photoSize', 52);
    f.detectChanges();
    expect(el(f).querySelector('img')?.getAttribute('src')).toBe(FOTO);
    expect(el(f).textContent?.trim()).toBe('');
    expect(el(f).style.width).toBe('52px');
    expect(el(f).style.height).toBe('52px');
    expect(el(f).classList.contains('photo')).toBe(true);
  });

  it('foto que já veio junto entra direto; só a que chega depois do emoji entra suave', () => {
    const junto = TestBed.createComponent(MoodIconComponent);
    junto.componentRef.setInput('mood', 'carente');
    junto.componentRef.setInput('def', comFoto);
    junto.detectChanges();
    expect(el(junto).classList.contains('swap')).toBe(false);

    const depois = TestBed.createComponent(MoodIconComponent);
    depois.componentRef.setInput('mood', 'carente');
    depois.componentRef.setInput('def', semFoto);
    depois.detectChanges();
    expect(el(depois).classList.contains('swap')).toBe(false);
    depois.componentRef.setInput('def', comFoto);
    depois.detectChanges();
    expect(el(depois).querySelector('img')).not.toBeNull();
    expect(el(depois).classList.contains('swap')).toBe(true);
  });

  it('a foto não tem texto pro leitor de tela: o nome do humor já está escrito ao lado', () => {
    const f = TestBed.createComponent(MoodIconComponent);
    f.componentRef.setInput('mood', 'carente');
    f.componentRef.setInput('def', comFoto);
    f.detectChanges();
    expect(el(f).getAttribute('aria-hidden')).toBe('true');
    expect(el(f).querySelector('img')?.getAttribute('alt')).toBe('');
  });
});

describe('cartão da pessoa com foto', () => {
  const card = (inputs: Record<string, unknown>) => {
    const f = TestBed.createComponent(PersonCardComponent);
    for (const [k, v] of Object.entries({ name: 'Dany', ...inputs })) f.componentRef.setInput(k, v);
    f.detectChanges();
    return el(f);
  };

  it('mostra a foto da pessoa dentro do círculo na cor do humor', () => {
    const c = card({ mood: 'carente', def: comFoto });
    expect(c.querySelector('.avatar img')?.getAttribute('src')).toBe(FOTO);
    expect(c.querySelector<HTMLElement>('.avatar mm-mood-icon')?.style.width).toBe('52px');
    expect(c.querySelector('.mood')?.textContent).toContain('Carente');
  });

  it('sem foto continua com o emoji', () => {
    const c = card({ mood: 'carente', def: semFoto });
    expect(c.querySelector('.avatar img')).toBeNull();
    expect(c.querySelector('.avatar mm-mood-icon')?.textContent?.trim()).toBe('🥺');
  });

  it('enquanto o humor não chega não aparece foto nenhuma, nem com a foto já na mão', () => {
    const c = card({ mood: 'carente', def: comFoto, statusLoading: true });
    expect(c.querySelector('img')).toBeNull();
    expect(c.querySelector('.avatar')).toBeNull();
  });

  it('quem não marcou e quem não me deixou ver ficam idênticos: sem foto e com o mesmo texto', () => {
    const naoMarcou = card({ mood: null, def: null });
    const naoDeixou = card({ mood: null, def: null });
    expect(naoMarcou.querySelector('img')).toBeNull();
    expect(naoMarcou.innerHTML).toBe(naoDeixou.innerHTML);
    expect(naoMarcou.textContent).toContain('Sem humor marcado hoje');
  });
});

describe('novidades', () => {
  const item = (id: string, extra: Partial<FeedItem> = {}): FeedItem => ({ id, personId: 'dany', name: 'Dany', when: 'há 2 min', ...extra });

  it('mostra a foto do humor no cartão da novidade', () => {
    const f = TestBed.createComponent(FeedComponent);
    f.componentRef.setInput('items', [item('humor-dany', { mood: comFoto })]);
    f.detectChanges();
    expect(el(f).querySelector('.avatar img')?.getAttribute('src')).toBe(FOTO);
    expect(el(f).querySelector<HTMLElement>('.avatar mm-mood-icon')?.style.width).toBe('34px');
  });

  /** Troca o scrollLeft da faixa por um de mentira e anota cada vez que a peça mexe nele. */
  const fakeScroll = (strip: HTMLElement, left: number) => {
    const sets: number[] = [];
    Object.defineProperty(strip, 'scrollLeft', { get: () => left, set: (v: number) => sets.push(v), configurable: true });
    return sets;
  };

  it('novidade que chega depois entra na frente e a faixa volta pro começo', () => {
    const f = TestBed.createComponent(FeedComponent);
    f.componentRef.setInput('items', [item('recado-1')]);
    f.detectChanges();
    const sets = fakeScroll(el(f).querySelector<HTMLElement>('.strip')!, 0);
    f.componentRef.setInput('items', [item('humor-dany', { mood: comFoto }), item('recado-1')]);
    f.detectChanges();
    TestBed.tick();
    expect(el(f).querySelector('.what')?.textContent).toContain('Humor');
    expect(sets).toEqual([0]);
  });

  it('quem já rolou a faixa fica onde estava', () => {
    const f = TestBed.createComponent(FeedComponent);
    f.componentRef.setInput('items', [item('recado-1'), item('recado-2')]);
    f.detectChanges();
    const sets = fakeScroll(el(f).querySelector<HTMLElement>('.strip')!, 244);
    f.componentRef.setInput('items', [item('humor-dany', { mood: comFoto }), item('recado-1'), item('recado-2')]);
    f.detectChanges();
    TestBed.tick();
    expect(sets).toEqual([]);
  });

  it('a mesma lista de novo não mexe na faixa', () => {
    const f = TestBed.createComponent(FeedComponent);
    f.componentRef.setInput('items', [item('recado-1')]);
    f.detectChanges();
    const sets = fakeScroll(el(f).querySelector<HTMLElement>('.strip')!, 0);
    f.componentRef.setInput('items', [item('recado-1'), item('recado-0')]);
    f.detectChanges();
    TestBed.tick();
    expect(sets).toEqual([]);
  });
});
