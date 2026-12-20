import { TestBed } from '@angular/core/testing';

const mocks = vi.hoisted(() => ({
  platform: 'ios',
  bridge: { select: vi.fn(async () => undefined), tick: vi.fn(async () => undefined) },
  haptics: {
    selectionStart: vi.fn(async () => undefined),
    selectionChanged: vi.fn(async () => undefined),
    notification: vi.fn(async () => undefined),
    vibrate: vi.fn(async () => undefined),
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => mocks.platform, isNativePlatform: () => mocks.platform !== 'web' },
  registerPlugin: () => mocks.bridge,
}));
vi.mock('@capacitor/haptics', () => ({ Haptics: mocks.haptics, NotificationType: { Success: 'SUCCESS' } }));

import { HapticsService } from './haptics.service';

const select = () => mocks.bridge.select.mock.calls.length + mocks.haptics.selectionChanged.mock.calls.length;
const tick = () => mocks.bridge.tick.mock.calls.length;

const stops: (() => void)[] = [];

/** Liga o serviço numa plataforma e devolve o que ele escutou, pra soltar no fim do teste. */
function start(platform: string): HapticsService {
  mocks.platform = platform;
  const add = document.addEventListener.bind(document);
  const spy = vi.spyOn(document, 'addEventListener').mockImplementation((type: string, fn: unknown, options?: unknown) => {
    add(type, fn as EventListener, options as AddEventListenerOptions);
    stops.push(() => document.removeEventListener(type, fn as EventListener, options as AddEventListenerOptions));
  });
  const service = TestBed.inject(HapticsService);
  service.start();
  spy.mockRestore();
  return service;
}

function show(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
}

function slide(el: HTMLElement, at: number): void {
  const e = new Event('input', { bubbles: true });
  Object.defineProperty(e, 'timeStamp', { value: at });
  el.dispatchEvent(e);
}

describe('HapticsService', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    document.body.innerHTML = '';
  });

  it.each(['ios', 'android'])('no %s, o que muda uma escolha dá o toque leve', (platform) => {
    start(platform);
    show('<button data-haptic><span>Pessoas</span></button>').firstElementChild!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(select()).toBe(1);
    expect(mocks.bridge.select).toHaveBeenCalledTimes(platform === 'android' ? 1 : 0);
    expect(mocks.haptics.vibrate).not.toHaveBeenCalled();
  });

  it('botão, link e voltar sem a marca não vibram', () => {
    start('ios');
    show('<button>Sair</button>').click();
    show('<a href="#x">Abrir</a>').click();
    expect(select()).toBe(0);
  });

  it('rádio e checkbox vibram uma vez quando mudam, e nada ao tocar no que já estava marcado', () => {
    start('android');
    const label = show('<label><input type="radio" name="r" data-haptic> Amigo</label>');
    label.click();
    expect(select()).toBe(1);
    label.click();
    expect(select()).toBe(1);
    show('<label><input type="checkbox" data-haptic> Bloquear</label>').click();
    expect(select()).toBe(2);
  });

  it('barrinha dá o tique mais leve e respeita o intervalo mínimo', () => {
    start('android');
    const range = show('<input type="range" data-haptic>');
    slide(range, 1000);
    slide(range, 1020);
    slide(range, 1050);
    expect(tick()).toBe(2);
    expect(select()).toBe(0);
  });

  it('deu certo usa o aviso de sucesso', () => {
    start('ios').success();
    expect(mocks.haptics.notification).toHaveBeenCalledExactlyOnceWith({ type: 'SUCCESS' });
  });

  it('desligado no Perfil não vibra nada', () => {
    const service = start('android');
    service.toggle();
    show('<button data-haptic>Hoje</button>').click();
    slide(show('<input type="range" data-haptic>'), 1000);
    service.success();
    expect(select() + tick() + mocks.haptics.notification.mock.calls.length).toBe(0);
    service.toggle();
    expect(select()).toBe(1);
  });

  it('no navegador só o "deu certo" vibra, e só em tela de toque com motor', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.stubGlobal('navigator', { vibrate: () => true });
    const service = start('web');
    show('<button data-haptic>Hoje</button>').click();
    expect(select()).toBe(0);
    service.success();
    expect(mocks.haptics.notification).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
