import { afterNextRender, Injector } from '@angular/core';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError, Router } from '@angular/router';

/**
 * Tela de abertura (o mascote fecha o anel). O HTML e o CSS ficam em src/index.html, pra pintar
 * antes do bundle; aqui só decide a hora de sair.
 */

/** Tempo mínimo na tela, contado do primeiro quadro: é o que a animação leva pra fechar o anel e sorrir. */
const MIN_MS = 1150;
/** Com movimento reduzido não há animação pra esperar; só evita um pisca-pisca. */
const MIN_STILL_MS = 400;
/** Duração da saída; igual à transição de #mm-splash no index.html. */
const EXIT_MS = 260;
/** Se o app carregou mas a primeira tela não veio (login travado, rede ruim), sai assim mesmo. */
const SAFETY_MS = 5000;

let leaving = false;
setTimeout(hideSplash, SAFETY_MS);

/** Tira a abertura (uma vez só). Não espera animationend: com movimento reduzido ele nem dispara. */
export function hideSplash(): void {
  if (leaving) return;
  leaving = true;
  const el = document.getElementById('mm-splash');
  if (!el) return;

  const still = reducedMotion();
  // data-t é gravado pelo script do index.html no primeiro quadro. Sem ele a abertura ainda
  // nem foi pintada: a animação começa agora, então o mínimo conta daqui.
  const now = performance.now();
  const shownAt = Number(el.dataset['t']) || now;
  const wait = shownAt + (still ? MIN_STILL_MS : MIN_MS) - now;

  setTimeout(() => {
    if (still) return el.remove();
    // A classe já solta os toques (pointer-events: none) enquanto some.
    el.classList.add('out');
    setTimeout(() => el.remove(), EXIT_MS);
  }, Math.max(0, wait));
}

/**
 * Sai quando a primeira rota terminou de navegar (guards e lazy load incluídos) e foi desenhada.
 * Se a rota falhar ou for barrada, sai também, pra não esconder o erro.
 */
export function hideSplashWhenReady(injector: Injector): void {
  const router = injector.get(Router);
  const rendered = (): void => void afterNextRender(hideSplash, { injector });
  if (router.navigated) return rendered();

  const sub = router.events.subscribe((e) => {
    if (e instanceof NavigationEnd) rendered();
    else if (e instanceof NavigationError || (e instanceof NavigationCancel && !willRetry(e.code))) hideSplash();
    else return;
    sub.unsubscribe();
  });
}

/** Cancelamentos que já vêm com outra navegação atrás (ex.: o guard mandando pro /entrar). */
const willRetry = (code: NavigationCancellationCode | undefined): boolean =>
  code === NavigationCancellationCode.Redirect || code === NavigationCancellationCode.SupersededByNewNavigation;

function reducedMotion(): boolean {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
