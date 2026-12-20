import { inject } from '@angular/core';
import { CanActivateFn, RedirectCommand, Router, UrlTree } from '@angular/router';
import { KeysService } from '../e2e/keys.service';
import { AuthService } from './auth.service';

/** Só o login. Pra tela da chave, que é onde quem ainda não tem chave resolve isso. */
export const requireLogin: CanActivateFn = (_route, state) => login(state.url);

async function login(url: string): Promise<true | UrlTree> {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  // Guarda pra onde ia (ex.: link de convite) e volta depois do login.
  return auth.signedIn() ? true : router.createUrlTree(['/entrar'], { queryParams: { volta: url } });
}

/** Login e a chave da conta neste aparelho: sem ela, nada do que está no banco abre. */
export const requireAuth: CanActivateFn = async (_route, state): Promise<true | UrlTree | RedirectCommand> => {
  const keys = inject(KeysService);
  const router = inject(Router);
  const signedIn = await login(state.url);
  if (signedIn !== true) return signedIn;
  if ((await keys.whenReady()) === 'ready') return true;
  const tree = router.createUrlTree(['/chave'], { queryParams: { volta: state.url } });
  // O aviso de "conta nova pelo convite" passa pela tela do código e volta com a pessoa.
  const extras = router.currentNavigation()?.extras;
  return extras?.state ? new RedirectCommand(tree, { state: extras.state, replaceUrl: extras.replaceUrl }) : tree;
};

export const redirectIfSignedIn: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  return auth.signedIn() ? router.createUrlTree(['/habitos']) : true;
};

/** Pra onde voltar. Só caminho interno, pra o parâmetro não virar redirecionamento pra fora. */
export const returnPath = (volta: unknown): string =>
  typeof volta === 'string' && volta.startsWith('/') && !volta.startsWith('//') ? volta : '/habitos';
