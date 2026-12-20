import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

const mocks = vi.hoisted(() => ({ press: (_: { canGoBack: boolean }) => {}, minimize: vi.fn(async () => undefined) }));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (_: string, fn: (e: { canGoBack: boolean }) => void) => void (mocks.press = fn),
    minimizeApp: mocks.minimize,
  },
}));

import { BackButtonService } from './back-button.service';

describe('botão voltar do Android', () => {
  const router = { url: '/habitos', navigateByUrl: vi.fn(async () => true) };
  let back: ReturnType<typeof vi.spyOn>;
  const press = (url: string, canGoBack: boolean) => {
    router.url = url;
    mocks.press({ canGoBack });
    return { saiu: mocks.minimize.mock.calls.length, voltou: back.mock.calls.length, foi: router.navigateByUrl.mock.calls.length };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: router }] });
    TestBed.inject(BackButtonService);
  });
  afterEach(() => back.mockRestore());

  it('sai do app só na tela inicial ou na de entrar, mesmo com telas atrás', () => {
    expect(press('/habitos', true)).toEqual({ saiu: 1, voltou: 0, foi: 0 });
    expect(press('/entrar?volta=%2Fperfil', true)).toEqual({ saiu: 2, voltou: 0, foi: 0 });
  });

  it('nas outras telas volta uma', () => {
    expect(press('/convite/abc', true)).toEqual({ saiu: 0, voltou: 1, foi: 0 });
  });

  it('sem tela anterior (toque no widget), vai pra inicial', () => {
    expect(press('/excluir-conta', false)).toEqual({ saiu: 0, voltou: 0, foi: 1 });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/habitos', { replaceUrl: true });
  });

  it('com uma caixa aberta, só fecha a caixa', () => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    const close = (dialog.close = vi.fn(() => dialog.removeAttribute('open')));
    document.body.append(dialog);
    expect(press('/habitos', true)).toEqual({ saiu: 0, voltou: 0, foi: 0 });
    expect(close).toHaveBeenCalledOnce();
    expect(press('/habitos', true).saiu).toBe(1);
    dialog.remove();
  });
});
