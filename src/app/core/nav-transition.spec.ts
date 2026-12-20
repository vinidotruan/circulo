import type { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';
import { direction, routePath, screenTransition, tabsSlideAlong } from './nav-transition';

/** Monta a cadeia de rotas do jeito que o roteador entrega: raiz sem caminho, depois os filhos. */
function snapshot(...paths: string[]): ActivatedRouteSnapshot {
  let child: unknown = null;
  for (const path of [...paths].reverse()) child = { routeConfig: { path }, firstChild: child };
  return { routeConfig: null, firstChild: child } as ActivatedRouteSnapshot;
}

function fakeTransition() {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const transition = { finished, skipTransition: vi.fn() };
  return { transition: transition as unknown as ViewTransition, skip: transition.skipTransition, finish };
}

function info(transition: ViewTransition, from: string[], to: string[]): ViewTransitionInfo {
  return { transition, from: snapshot(...from), to: snapshot(...to) } as ViewTransitionInfo;
}

function reducedMotion(on: boolean): void {
  vi.stubGlobal('matchMedia', () => ({ matches: on }));
}

describe('nav-transition', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset['mmNav'];
    delete document.documentElement.dataset['mmNavTabs'];
  });

  it('só dá sentido pra entrar numa tela de dentro e voltar dela', () => {
    expect(direction('pessoas', 'pessoas/:id')).toBe('abrir');
    expect(direction('pessoas/:id', 'pessoas')).toBe('voltar');
    expect(direction('pessoas/:id', 'janela')).toBe('abrir');
    expect(direction('janela', 'pessoas/:id')).toBe('voltar');
    expect(direction('perfil', 'excluir-conta')).toBe('abrir');
    expect(direction('excluir-conta', 'perfil')).toBe('voltar');
  });

  it('trocar de aba entra do lado em que a aba está na barra', () => {
    expect(direction('habitos', 'pessoas')).toBe('aba-direita');
    expect(direction('pessoas', 'perfil')).toBe('aba-direita');
    expect(direction('habitos', 'perfil')).toBe('aba-direita');
    expect(direction('pessoas', 'habitos')).toBe('aba-esquerda');
    expect(direction('perfil', 'convidar')).toBe('aba-esquerda');
  });

  it('a página de uma pessoa conta como aba Pessoas', () => {
    expect(direction('pessoas/:id', 'habitos')).toBe('aba-esquerda');
    expect(direction('pessoas/:id', 'perfil')).toBe('aba-direita');
    // Pra lista da própria aba é voltar, não troca de aba.
    expect(direction('pessoas/:id', 'pessoas')).toBe('voltar');
  });

  it('mesma aba e telas fora das abas não têm sentido', () => {
    expect(direction('habitos', 'habitos')).toBeNull();
    expect(direction('pessoas/:id', 'pessoas/:id')).toBeNull();
    expect(direction('janela', 'habitos')).toBeNull();
    expect(direction('entrar', 'habitos')).toBeNull();
    expect(direction('convite/:code', 'pessoas')).toBeNull();
    expect(direction('', 'habitos')).toBeNull();
  });

  it('a barra de abas só desliza junto quando um dos lados não tem barra', () => {
    expect(tabsSlideAlong('pessoas', 'pessoas/:id')).toBe(false);
    expect(tabsSlideAlong('habitos', 'pessoas')).toBe(false);
    expect(tabsSlideAlong('pessoas/:id', 'janela')).toBe(true);
    expect(tabsSlideAlong('janela', 'pessoas/:id')).toBe(true);
    expect(tabsSlideAlong('excluir-conta', 'perfil')).toBe(true);
  });

  it('marca no <html> que a barra vai junto e tira a marca no fim', async () => {
    reducedMotion(false);
    const t = fakeTransition();
    screenTransition(info(t.transition, ['', 'pessoas/:id'], ['janela']));
    expect(document.documentElement.dataset['mmNavTabs']).toBe('junto');
    t.finish();
    await t.transition.finished;
    await Promise.resolve();
    expect(document.documentElement.dataset['mmNavTabs']).toBeUndefined();

    const inside = fakeTransition();
    screenTransition(info(inside.transition, ['', 'pessoas'], ['', 'pessoas/:id']));
    expect(document.documentElement.dataset['mmNavTabs']).toBeUndefined();
  });

  it('junta o caminho das rotas pulando as que não têm caminho', () => {
    expect(routePath(snapshot('', 'pessoas'))).toBe('pessoas');
    expect(routePath(snapshot('', 'pessoas/:id'))).toBe('pessoas/:id');
    expect(routePath(snapshot())).toBe('');
  });

  it('marca o sentido no <html> e tira a marca quando o movimento acaba', async () => {
    reducedMotion(false);
    const t = fakeTransition();
    screenTransition(info(t.transition, ['', 'pessoas'], ['', 'pessoas/:id']));
    expect(document.documentElement.dataset['mmNav']).toBe('abrir');
    expect(t.skip).not.toHaveBeenCalled();
    t.finish();
    await t.transition.finished;
    await Promise.resolve();
    expect(document.documentElement.dataset['mmNav']).toBeUndefined();
  });

  it('troca de aba marca o lado no <html>, deixa a barra parada e tira a marca no fim', async () => {
    reducedMotion(false);
    const t = fakeTransition();
    screenTransition(info(t.transition, ['', 'habitos'], ['', 'pessoas']));
    expect(t.skip).not.toHaveBeenCalled();
    expect(document.documentElement.dataset['mmNav']).toBe('aba-direita');
    expect(document.documentElement.dataset['mmNavTabs']).toBeUndefined();
    t.finish();
    await t.transition.finished;
    await Promise.resolve();
    expect(document.documentElement.dataset['mmNav']).toBeUndefined();

    const back = fakeTransition();
    screenTransition(info(back.transition, ['', 'pessoas'], ['', 'habitos']));
    expect(document.documentElement.dataset['mmNav']).toBe('aba-esquerda');
  });

  it('tela sem relação com a anterior pula o movimento', () => {
    reducedMotion(false);
    const t = fakeTransition();
    screenTransition(info(t.transition, ['entrar'], ['', 'habitos']));
    expect(t.skip).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset['mmNav']).toBeUndefined();
  });

  it('movimento reduzido pula a ida, a volta e a troca de aba', () => {
    reducedMotion(true);
    const t = fakeTransition();
    screenTransition(info(t.transition, ['', 'pessoas/:id'], ['', 'pessoas']));
    expect(t.skip).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset['mmNav']).toBeUndefined();

    const tab = fakeTransition();
    screenTransition(info(tab.transition, ['', 'habitos'], ['', 'pessoas']));
    expect(tab.skip).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset['mmNav']).toBeUndefined();
  });

  it('uma troca nova no meio fica com a marca dela', async () => {
    reducedMotion(false);
    const first = fakeTransition();
    const second = fakeTransition();
    screenTransition(info(first.transition, ['', 'pessoas'], ['', 'pessoas/:id']));
    screenTransition(info(second.transition, ['', 'pessoas/:id'], ['', 'pessoas']));
    first.finish();
    await first.transition.finished;
    await Promise.resolve();
    expect(document.documentElement.dataset['mmNav']).toBe('voltar');
  });

  it('toques seguidos em várias abas: vale a última, e a marca só sai quando ela acaba', async () => {
    reducedMotion(false);
    const a = fakeTransition();
    const b = fakeTransition();
    const c = fakeTransition();
    screenTransition(info(a.transition, ['', 'habitos'], ['', 'pessoas']));
    screenTransition(info(b.transition, ['', 'pessoas'], ['', 'perfil']));
    screenTransition(info(c.transition, ['', 'perfil'], ['', 'habitos']));
    expect(document.documentElement.dataset['mmNav']).toBe('aba-esquerda');
    a.finish();
    b.finish();
    await b.transition.finished;
    await Promise.resolve();
    expect(document.documentElement.dataset['mmNav']).toBe('aba-esquerda');
    c.finish();
    await c.transition.finished;
    await Promise.resolve();
    expect(document.documentElement.dataset['mmNav']).toBeUndefined();
  });
});
