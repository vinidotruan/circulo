import type { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';

/**
 * Abrir uma tela "de dentro" de outra, voltar dela, ou trocar de aba:
 * pra uma aba mais à direita na barra, ou mais à esquerda.
 */
export type NavDirection = 'abrir' | 'voltar' | 'aba-direita' | 'aba-esquerda';

/** De onde cada tela de dentro é aberta. Quem não está aqui não tem tela "de fora". */
const PARENT: Readonly<Record<string, string>> = {
  'pessoas/:id': 'pessoas',
  janela: 'pessoas/:id',
  'excluir-conta': 'perfil',
};

/** As abas, na ordem em que aparecem na barra (a mesma de shell.page.ts). */
const TABS: readonly string[] = ['habitos', 'pessoas', 'convidar', 'perfil'];

/** Posição da aba a que a tela pertence ("pessoas/:id" é da aba Pessoas); -1 se não é de aba nenhuma. */
function tabIndex(path: string): number {
  return TABS.indexOf(path.split('/')[0]);
}

/** Telas que não têm a barra de abas. */
const NO_TABS: ReadonlySet<string> = new Set(['janela', 'excluir-conta']);

/**
 * A barra de abas fica parada enquanto as telas deslizam. Mas se um dos lados não tem barra,
 * ela desliza junto com a tela dela, em vez de sumir sozinha por cima da outra.
 */
export function tabsSlideAlong(from: string, to: string): boolean {
  return NO_TABS.has(from) !== NO_TABS.has(to);
}

/**
 * Entrar numa tela de dentro desliza ela por cima, da direita; voltar desliza ela embora.
 * Trocar de aba desliza a tela nova por cima da atual, vinda do lado em que a aba está na barra:
 * Hoje → Pessoas entra da direita, Pessoas → Hoje entra da esquerda.
 * É o mesmo movimento no site, no Android e no iPhone.
 */
export function direction(from: string, to: string): NavDirection | null {
  if (PARENT[to] === from) return 'abrir';
  if (PARENT[from] === to) return 'voltar';
  const a = tabIndex(from);
  const b = tabIndex(to);
  if (a < 0 || b < 0 || a === b) return null;
  return b > a ? 'aba-direita' : 'aba-esquerda';
}

/** Caminho da tela do jeito que está nas rotas ("pessoas", "pessoas/:id"…), a partir da raiz. */
export function routePath(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let s: ActivatedRouteSnapshot | null = root; s; s = s.firstChild) {
    if (s.routeConfig?.path) parts.push(s.routeConfig.path);
  }
  return parts.join('/');
}

let current: ViewTransition | null = null;

/**
 * Chamado pelo roteador a cada troca de tela. Marca o sentido no <html> (`data-mm-nav`, e `data-mm-nav-tabs` quando a barra de abas vai junto),
 * e o styles.scss cuida do movimento. Tudo que não é abrir, voltar ou trocar de aba, e quem pediu
 * movimento reduzido, troca de tela na hora. O gesto de voltar do Safari já anima sozinho:
 * nesse caso o roteador nem chama aqui.
 */
export function screenTransition({ transition, from, to }: ViewTransitionInfo): void {
  const fromPath = routePath(from);
  const toPath = routePath(to);
  const dir = direction(fromPath, toPath);
  if (!dir || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    transition.skipTransition();
    return;
  }
  const root = document.documentElement;
  root.dataset['mmNav'] = dir;
  // Tem que valer antes da foto da tela antiga: o roteador chama aqui antes dela.
  if (tabsSlideAlong(fromPath, toPath)) root.dataset['mmNavTabs'] = 'junto';
  else delete root.dataset['mmNavTabs'];
  current = transition;
  const done = () => {
    // Se outra troca começou no meio, a marca agora é dela.
    if (current !== transition) return;
    current = null;
    delete root.dataset['mmNav'];
    delete root.dataset['mmNavTabs'];
  };
  transition.finished.then(done, done);
}
