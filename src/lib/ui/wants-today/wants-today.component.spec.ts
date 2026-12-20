import { TestBed } from '@angular/core/testing';
import { WantsTodayComponent } from './wants-today.component';
import { WantItem } from './wants-today.logic';

const WANTS: WantItem[] = [
  { id: 'carinho', label: 'Carinho', low: 'Menos', high: 'Mais' },
  { id: 'sexo', label: 'Sexo', low: 'Menos', high: 'Mais', intimate: true },
];

function criar(inputs: Record<string, unknown>) {
  const f = TestBed.createComponent(WantsTodayComponent);
  f.componentRef.setInput('name', 'Dany');
  f.componentRef.setInput('wants', WANTS);
  for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement };
}

describe('mm-wants-today', () => {
  it('nada salvo: avisa que ainda não marcou', () => {
    const { el } = criar({ values: {} });
    expect(el.querySelector('h2')?.textContent).toBe('O que Dany quer');
    expect(el.textContent).toContain('Quando Dany marcar as barrinhas, elas aparecem aqui.');
  });

  it('carregando: esqueleto, nunca a frase de vazio', () => {
    const { el } = criar({ values: {}, loading: true });
    expect(el.querySelectorAll('mm-skeleton').length).toBeGreaterThan(0);
    expect(el.textContent).not.toContain('Quando Dany marcar');
    expect(el.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
  });

  it('mostra a frase, a lista semântica e a hora da mudança', () => {
    const at = new Date().toISOString();
    const { el } = criar({ values: { carinho: 90 }, changes: [{ kind: 'quero', at }] });
    expect(el.querySelector('.frase')?.textContent?.replace(/\s+/g, ' ').trim()).toContain('Dany tá querendo bem mais carinho hoje.');
    expect(el.querySelector('.quando')?.textContent).toContain('Dany mudou hoje, ');
    expect(el.querySelector('h2')?.textContent).toBe('O que Dany quer hoje');
  });

  describe('virada de dia', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
    afterEach(() => { vi.useRealTimers(); });
    const changes = [{ kind: 'quero', at: new Date(2026, 11, 17, 23, 58).toISOString() }];

    it('23:59 ainda é hoje; 00:01 tira o "hoje" do título, do rótulo, da frase e do aviso', () => {
      vi.setSystemTime(new Date(2026, 11, 17, 23, 59));
      const a = criar({ values: { carinho: 10 }, changes }).el.textContent!.replace(/\s+/g, ' ');
      expect(a).toContain('O que Dany quer hoje');
      expect(a).toContain('O mais forte de hoje');
      expect(a).toContain('bem menos carinho hoje.');
      expect(a).toContain('Vale pra hoje.');
      expect(a).toContain('Dany mudou hoje, 23:58');

      vi.setSystemTime(new Date(2026, 11, 18, 0, 1));
      const b = criar({ values: { carinho: 10 }, changes }).el.textContent!.replace(/\s+/g, ' ');
      expect(b).not.toContain('hoje');
      expect(b).toContain('O mais forte');
      expect(b).toContain('bem menos carinho.');
      expect(b).toContain('Dany mudou ontem, 23:58');
    });

    it('app aberto de um dia pro outro: corrige ao voltar pra tela', () => {
      vi.setSystemTime(new Date(2026, 11, 17, 23, 59));
      const { f, el } = criar({ values: { carinho: 90 }, changes });
      expect(el.querySelector('h2')?.textContent).toContain('hoje');
      vi.setSystemTime(new Date(2026, 11, 18, 8, 0));
      document.dispatchEvent(new Event('visibilitychange'));
      f.detectChanges();
      expect(el.textContent).not.toContain('hoje');
      expect(el.textContent).toContain('Dany mudou ontem, 23:58');
    });
  });

  it('parte íntima salva hoje não põe "hoje" num pedido de outro dia', () => {
    const antes = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const changes = [{ kind: 'quero', at: antes }, { kind: 'intimo', at: new Date().toISOString() }];
    const { el } = criar({ values: { carinho: 90 }, changes, intimateOpen: true });
    expect(el.querySelector('.frase')?.textContent).not.toContain('hoje');
    expect(el.querySelector('.quando')?.textContent).toContain('mudou hoje, ');
  });

  it('sem hora: não diz "hoje" e a linha "mudou" não aparece', () => {
    const { el } = criar({ values: { carinho: 10 }, changes: [{ kind: 'quero', at: null }] });
    expect(el.textContent).not.toContain('hoje');
    expect(el.querySelector('.quando')).toBeNull();
  });

  it('parte íntima: fechada, abre e fecha pelo botão; volta fechada ao trocar de pessoa', () => {
    const { f, el } = criar({ values: { carinho: 60, sexo: 90 }, intimateOpen: true, personId: 'a' });
    const botao = () => el.querySelector<HTMLButtonElement>('button.intima')!;
    expect(botao().getAttribute('aria-expanded')).toBe('false');
    expect(botao().textContent).toContain('Só de vocês dois');
    expect(botao().querySelector('[aria-hidden="true"]')?.textContent).toBe('🔒');
    expect(el.textContent).not.toContain('Sexo');
    botao().click();
    f.detectChanges();
    expect(botao().getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('#' + botao().getAttribute('aria-controls'))?.textContent).toContain('Sexo');
    botao().click();
    f.detectChanges();
    expect(el.textContent).not.toContain('Sexo');
    botao().click();
    f.detectChanges();
    f.componentRef.setInput('personId', 'b');
    f.detectChanges();
    expect(botao().getAttribute('aria-expanded')).toBe('false');
  });

  it('sem namoro confirmado não há botão da parte íntima', () => {
    const { el } = criar({ values: { carinho: 60, sexo: 90 }, intimateOpen: false });
    expect(el.querySelector('button')).toBeNull();
  });
});
