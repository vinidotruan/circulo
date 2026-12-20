import { TestBed } from '@angular/core/testing';
import { InstallBalloonComponent } from '../components/install-balloon.component';
import { InstallService, installWay } from './install.service';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

describe('como pôr na tela de início', () => {
  it('reconhece o aparelho', () => {
    expect(installWay(IPHONE, 5)).toBe('ios');
    expect(installWay(ANDROID, 5)).toBe('android');
    expect(installWay(MAC, 5)).toBe('ios'); // iPad
    expect(installWay(MAC, 0)).toBeNull();
  });

  it('dentro de outro app, manda abrir no navegador', () => {
    expect(installWay(IPHONE.replace(' Version/26.0', '').replace(' Safari/604.1', ' Instagram 400.0'), 5)).toBe('ios-dentro');
    expect(installWay(ANDROID.replace('K)', 'K; wv)'), 5)).toBe('android-dentro');
  });
});

describe('balão da tela de início', () => {
  const asDevice = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
  const render = () => {
    const f = TestBed.createComponent(InstallBalloonComponent);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  };

  beforeEach(() => localStorage.removeItem('mm.instalar'));
  afterEach(() => vi.restoreAllMocks());

  it('no iPhone ensina pelo Compartilhar; fechado, só volta depois de 30 dias', () => {
    asDevice(IPHONE);
    const { f, el } = render();
    expect(el.textContent).toContain('Compartilhar');
    el.querySelector<HTMLButtonElement>('.close')!.click();
    f.detectChanges();
    expect(el.querySelector('.balloon')).toBeNull();

    TestBed.resetTestingModule();
    expect(TestBed.inject(InstallService).visible()).toBe(false);

    localStorage.setItem('mm.instalar', String(Date.now() - 31 * 24 * 60 * 60 * 1000));
    TestBed.resetTestingModule();
    expect(TestBed.inject(InstallService).visible()).toBe(true);
  });

  it('no Android troca os passos pelo botão quando o navegador deixa, e some depois de aceitar', async () => {
    asDevice(ANDROID);
    const { f, el } = render();
    expect(el.querySelector('ol')).not.toBeNull();

    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt, userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    window.dispatchEvent(event);
    f.detectChanges();
    expect(event.defaultPrevented).toBe(true);
    expect(el.querySelector('ol')).toBeNull();

    await TestBed.inject(InstallService).install();
    f.detectChanges();
    expect(prompt).toHaveBeenCalledOnce();
    expect(el.querySelector('.balloon')).toBeNull();
    expect(localStorage.getItem('mm.instalar')).toBe('"feito"');
  });

  it('no computador não aparece', () => {
    asDevice(MAC);
    expect(render().el.querySelector('.balloon')).toBeNull();
  });
});
