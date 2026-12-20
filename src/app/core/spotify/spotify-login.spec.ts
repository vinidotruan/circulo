import { TestBed } from '@angular/core/testing';
import { SpotifyPickerComponent } from '../../components/spotify-picker.component';
import { Capacitor } from '@capacitor/core';
import { SPOTIFY_APP, SpotifyAppReturn } from './spotify-app';
import { leave, SPOTIFY_CLIENT_ID, SpotifyLoginService } from './spotify-login.service';
import { ATTEMPT_KEY, catchSpotifyReturn, loadAttempt, takeReturn } from './spotify-return';

const browser = vi.hoisted(() => vi.fn());
vi.mock('@capacitor/browser', () => ({ Browser: { open: browser, close: async () => undefined, addListener: async () => undefined } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => undefined } }));

const DRAFT = { personId: 'p1', wants: { abraco: 80 }, facts: { cor: 'Lilás' } };
const track = (n: number, more = {}) => ({
  id: String(n).padStart(22, '0'), name: `Música ${n}`, artists: [{ name: 'Ana' }, { name: 'Bia' }],
  album: { images: [640, 300, 64].map((width) => ({ width, url: `https://i.scdn.co/image/${width}` })) }, ...more,
});
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const fail = (status: number) => ({ ok: false, status, json: async () => ({}) });

let gone: URL | null;
const setup = (clientId = 'id-de-teste') => {
  TestBed.configureTestingModule({ providers: [{ provide: SPOTIFY_CLIENT_ID, useValue: clientId }] });
  return TestBed.inject(SpotifyLoginService);
};
const back = (params: Record<string, string>) => `https://app.exemplo/spotify?${new URLSearchParams(params)}`;
/** Responde o token e depois a lista. */
const spotify = (...answers: unknown[]) => {
  const fetch = vi.fn();
  for (const a of answers) fetch.mockResolvedValueOnce(a);
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const finish = async (s: SpotifyLoginService, more: Record<string, string> = { code: 'codigo' }) => {
  await s.start(DRAFT);
  await s.receive(back({ state: loadAttempt()!.state, ...more }));
};

beforeEach(() => {
  localStorage.clear();
  takeReturn();
  gone = null;
  vi.spyOn(leave, 'to').mockImplementation((url) => void (gone = new URL(url)));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('login do Spotify: ida', () => {
  it('sem Client ID não existe', async () => {
    const s = setup('');
    expect(s.available).toBe(false);
    await s.start(DRAFT);
    expect(gone).toBeNull();
    expect(loadAttempt()).toBeNull();
  });

  it('pede só as mais ouvidas, com PKCE e state, e sem segredo', async () => {
    const s = setup();
    await s.start(DRAFT);
    const q = gone!.searchParams;
    expect(gone!.origin + gone!.pathname).toBe('https://accounts.spotify.com/authorize');
    expect(q.get('scope')).toBe('user-top-read');
    expect(q.get('response_type')).toBe('code');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('redirect_uri')).toMatch(/\/spotify$/);
    expect([...q.keys()].some((k) => k.includes('secret'))).toBe(false);
    const saved = loadAttempt()!;
    expect(q.get('state')).toBe(saved.state);
    expect(saved.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(saved.verifier)));
    expect(atob(q.get('code_challenge')!.replace(/-/g, '+').replace(/_/g, '/'))).toBe(String.fromCharCode(...hash));
    expect(gone!.href).not.toContain(saved.verifier);
  });

  it('cada tentativa tem código e state próprios', async () => {
    const s = setup();
    await s.start(DRAFT);
    const first = loadAttempt()!;
    await s.start(DRAFT);
    expect(loadAttempt()!.state).not.toBe(first.state);
    expect(loadAttempt()!.verifier).not.toBe(first.verifier);
  });

  it('sem internet avisa antes de sair da tela', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const s = setup();
    await s.start(DRAFT);
    expect([s.step(), s.notice(), gone]).toEqual(['aviso', 'internet', null]);
  });
});

describe('login do Spotify: volta', () => {
  it('troca o código e mostra as músicas com capa, nome e artista', async () => {
    const s = setup();
    const fetch = spotify(ok({ access_token: 'TOKEN', refresh_token: 'REFRESH' }), ok({ items: [track(1), track(2)] }));
    await finish(s);
    expect(s.step()).toBe('lista');
    expect(s.songs()[0]).toEqual({ id: '1'.padStart(22, '0'), name: 'Música 1', artists: 'Ana, Bia', cover: 'https://i.scdn.co/image/300' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://accounts.spotify.com/api/token');
    expect(Object.fromEntries(init.body)).toMatchObject({ grant_type: 'authorization_code', code: 'codigo', client_id: 'id-de-teste' });
    expect(init.body.has('client_secret')).toBe(false);
    expect(fetch.mock.calls[1][0]).toBe('https://api.spotify.com/v1/me/top/tracks?limit=20');
    for (const c of fetch.mock.calls) expect(c[1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('não guarda nem registra token e lista', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k));
    const s = setup();
    spotify(ok({ access_token: 'TOKEN', refresh_token: 'REFRESH' }), ok({ items: [track(1)] }));
    await finish(s);
    expect(loadAttempt()).toBeNull();
    const kept = JSON.stringify({ ...localStorage, ...sessionStorage });
    for (const t of ['TOKEN', 'REFRESH', 'Música 1']) expect(kept).not.toContain(t);
    expect(Object.values(s).filter((v) => typeof v === 'string').join()).not.toContain('TOKEN');
    for (const l of logs) expect(l).not.toHaveBeenCalled();
    vi.useFakeTimers();
    s.close();
    vi.advanceTimersByTime(400);
    vi.useRealTimers();
    expect(s.songs()).toEqual([]);
  });

  it('state diferente não troca o código', async () => {
    const s = setup();
    const fetch = spotify();
    await finish(s, { state: 'outro', code: 'codigo' });
    expect([s.step(), s.notice()]).toEqual(['aviso', 'erro']);
    expect(fetch).not.toHaveBeenCalled();
    expect(loadAttempt()).toBeNull();
  });

  it('endereço de volta sem login em andamento é ignorado', async () => {
    const s = setup();
    const fetch = spotify();
    await s.receive(back({ state: 'x', code: 'y' }));
    expect(s.step()).toBe('fechado');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('volta depois de 10 minutos não vale', async () => {
    const s = setup();
    const fetch = spotify();
    await s.start(DRAFT);
    const a = loadAttempt()!;
    localStorage.setItem(ATTEMPT_KEY, JSON.stringify({ ...a, at: Date.now() - 11 * 60_000 }));
    await s.receive(back({ state: a.state, code: 'codigo' }));
    expect(s.notice()).toBe('erro');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['cancelou', { error: 'access_denied' }, []],
    ['erro', { error: 'server_error' }, []],
    ['erro', { code: 'c' }, [fail(400)]],
    ['conta', { code: 'c' }, [ok({ access_token: 't' }), fail(403)]],
    ['espera', { code: 'c' }, [ok({ access_token: 't' }), fail(429)]],
    ['internet', { code: 'c' }, [fail(504)]],
    ['vazia', { code: 'c' }, [ok({ access_token: 't' }), ok({ items: [] })]],
    ['vazia', { code: 'c' }, [ok({ access_token: 't' }), ok({})]],
  ])('aviso %s: %j', async (why, params, answers) => {
    const s = setup();
    spotify(...answers);
    await finish(s, params as Record<string, string>);
    expect([s.step(), s.notice()]).toEqual(['aviso', why]);
  });

  it('a internet cai no meio', async () => {
    const s = setup();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await finish(s);
    expect([s.step(), s.notice()]).toEqual(['aviso', 'internet']);
  });

  it('fechar no meio ignora a resposta atrasada', async () => {
    const s = setup();
    let answer!: (v: unknown) => void;
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((r) => (answer = r))));
    await s.start(DRAFT);
    const done = s.receive(back({ state: loadAttempt()!.state, code: 'c' }));
    s.close();
    answer(fail(403));
    await done;
    expect(s.step()).toBe('fechado');
  });

  it('descarta item estranho e capa de outro endereço, e nunca passa de 20', async () => {
    const s = setup();
    const odd = [null, track(1, { id: null }), track(2, { id: 'javascript:alert(1)' }), track(3, { album: { images: [{ width: 300, url: 'https://golpe.com/a.png' }] } })];
    spotify(ok({ access_token: 't' }), ok({ items: [...odd, ...Array.from({ length: 30 }, (_, i) => track(i + 10))] }));
    await finish(s);
    expect(s.songs().length).toBe(20);
    expect(s.songs()[0]).toMatchObject({ name: 'Música 3', cover: null });
  });
});

describe('login pelo app do Spotify', () => {
  const phone = (answer: (ask: { state: string; challenge: string }) => SpotifyAppReturn | Promise<never>) => {
    browser.mockReset();
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const login = vi.fn(async (ask) => answer(ask));
    TestBed.configureTestingModule({ providers: [{ provide: SPOTIFY_APP, useValue: { login } }] });
    return { s: setup(), login };
  };

  it('Android: pede o código sem entregar o segredo, troca e mostra a lista, sem navegador', async () => {
    let verifier = '';
    const { s, login } = phone(({ state }) => {
      verifier = loadAttempt()!.verifier;
      return { result: 'codigo', code: 'codigo', state };
    });
    const fetch = spotify(ok({ access_token: 't' }), ok({ items: [track(1)] }));
    await s.start(DRAFT);
    expect(s.step()).toBe('lista');
    expect(login.mock.calls[0][0]).toMatchObject({ scope: 'user-top-read', redirectUri: 'app.circulo.habitos://spotify', clientId: 'id-de-teste' });
    expect(JSON.stringify(login.mock.calls[0][0])).not.toContain(verifier);
    expect(fetch.mock.calls[0][1].body.get('code_verifier')).toBe(verifier);
    expect(browser).not.toHaveBeenCalled();
    expect(loadAttempt()).toBeNull();
  });

  it('Android: código de outro pedido não é trocado', async () => {
    const { s } = phone(() => ({ result: 'codigo', code: 'codigo', state: 'outro' }));
    const fetch = spotify();
    await s.start(DRAFT);
    expect([s.step(), s.notice()]).toEqual(['aviso', 'erro']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('iPhone: usa o token que veio e não guarda', async () => {
    const { s } = phone(() => ({ result: 'token', token: 'TOKEN' }));
    const fetch = spotify(ok({ items: [track(1)] }));
    await s.start(DRAFT);
    expect(s.step()).toBe('lista');
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['https://api.spotify.com/v1/me/top/tracks?limit=20']);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('TOKEN');
    expect(loadAttempt()).toBeNull();
  });

  it('recusou no app: avisa e não abre o navegador', async () => {
    const { s } = phone(() => ({ result: 'cancelou' }));
    await s.start(DRAFT);
    expect([s.step(), s.notice()]).toEqual(['aviso', 'cancelou']);
    expect(browser).not.toHaveBeenCalled();
  });

  it.each([
    ['sem o app', () => ({ result: 'navegador' }) as const],
    ['plugin com defeito', () => Promise.reject(new Error('x'))],
  ])('%s: segue no navegador, e a volta de lá vale', async (_, answer) => {
    const { s } = phone(answer);
    await s.start(DRAFT);
    expect(browser.mock.calls[0][0].url).toContain('https://accounts.spotify.com/authorize?');
    expect(loadAttempt()!.app).toBeUndefined();
    spotify(ok({ access_token: 't' }), ok({ items: [track(1)] }));
    await s.receive(back({ state: loadAttempt()!.state, code: 'c' }));
    expect(s.step()).toBe('lista');
  });

  it('fechou a janela com o Spotify na frente: a resposta atrasada não abre nada', async () => {
    let answer!: (r: SpotifyAppReturn) => void;
    const { s } = phone(() => new Promise((r) => (answer = r as never)));
    const done = s.start(DRAFT);
    await vi.waitFor(() => expect(answer).toBeDefined());
    s.close();
    answer({ result: 'navegador' });
    await done;
    expect(s.step()).toBe('fechado');
    expect(browser).not.toHaveBeenCalled();
  });
});

describe('abrir o app na volta do Spotify', () => {
  const here = location.href;
  afterEach(() => history.replaceState(null, '', here));

  it('tira o código do endereço, volta à tela da pessoa e devolve o que ela tinha mudado', async () => {
    const s = setup();
    spotify(ok({ access_token: 't' }), ok({ items: [track(1)] }));
    await s.start(DRAFT);
    history.replaceState(null, '', `/spotify?code=SEGREDO&state=${loadAttempt()!.state}`);
    await catchSpotifyReturn();
    expect(location.href).not.toContain('SEGREDO');
    expect(location.pathname + location.hash).toBe('/#/pessoas/p1');
    expect(s.resume('outra')).toBeNull();
    expect(s.resume('p1')).toEqual(DRAFT);
    await vi.waitFor(() => expect(s.step()).toBe('lista'));
    expect(s.resume('p1')).toBeNull();
  });

  it('/spotify aberto à toa só vai pra Pessoas', async () => {
    history.replaceState(null, '', '/spotify?code=x&state=y');
    await catchSpotifyReturn();
    expect(location.pathname + location.hash).toBe('/#/pessoas');
  });

  it('voltou sem entrar: devolve o rascunho e não abre nada', async () => {
    await setup().start(DRAFT);
    TestBed.resetTestingModule();
    const s = setup();
    await catchSpotifyReturn();
    expect(s.resume('p1')).toEqual(DRAFT);
    expect(s.step()).toBe('fechado');
    expect(loadAttempt()).toBeNull();
  });

  it('login velho some na próxima abertura', async () => {
    localStorage.setItem(ATTEMPT_KEY, JSON.stringify({ state: 'a', verifier: 'b', at: Date.now() - 11 * 60_000, draft: DRAFT }));
    await catchSpotifyReturn();
    expect(localStorage.getItem(ATTEMPT_KEY)).toBeNull();
  });
});

describe('janela do Spotify', () => {
  // O navegador de mentira dos testes não tem a janela nativa: só abre, fecha e avisa.
  beforeEach(() => {
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); },
      close(this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); },
    });
  });

  const open = () => {
    const s = setup();
    const f = TestBed.createComponent(SpotifyPickerComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    return { s, f, el, button: (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(t)) };
  };

  it('lista 20 com link pro Spotify no fim e devolve a escolhida', async () => {
    const { s, f, el, button } = open();
    const picked: string[] = [];
    f.componentInstance.picked.subscribe((id) => picked.push(id));
    spotify(ok({ access_token: 't' }), ok({ items: Array.from({ length: 20 }, (_, i) => track(i)) }));
    await finish(s);
    f.detectChanges();
    expect(el.querySelector('dialog')!.open).toBe(true);
    expect(el.querySelectorAll('li').length).toBe(20);
    expect(el.querySelector('footer a')!.getAttribute('href')).toBe('https://open.spotify.com/');
    button('Música 7')!.click();
    await vi.waitFor(() => expect(s.step()).toBe('fechado'));
    expect(picked).toEqual(['7'.padStart(22, '0')]);
  });

  it('403 diz que a conta não foi liberada e leva direto a escrever', async () => {
    const { s, f, el, button } = open();
    let write = 0;
    f.componentInstance.write.subscribe(() => write++);
    spotify(ok({ access_token: 't' }), fail(403));
    await finish(s);
    f.detectChanges();
    expect(el.textContent).toContain('O Spotify ainda não liberou a sua conta aqui. Você pode escrever o nome da música ou colar o link.');
    expect(button('Tentar de novo')).toBeUndefined();
    button('Escrever')!.click();
    expect(write).toBe(1);
  });
});
