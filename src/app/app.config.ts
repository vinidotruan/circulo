import { ApplicationConfig, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withHashLocation, withInMemoryScrolling, withRouterConfig, withViewTransitions } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { HapticsService } from './core/haptics.service';
import { screenTransition } from './core/nav-transition';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Hash routing: funciona em qualquer hospedagem estática sem configurar rewrite.
    // Trocar de aba começa no topo; voltar devolve a tela onde a pessoa estava.
    // Abrir uma tela de dentro, voltar dela e trocar de aba têm transição (core/nav-transition.ts); o resto troca na hora.
    provideRouter(
      routes,
      withComponentInputBinding(),
      withHashLocation(),
      // Desistiu de sair na pergunta "não salvou": o voltar seguinte não pula uma tela.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
      withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: screenTransition }),
    ),
    provideAppInitializer(() => inject(HapticsService).start()),
    // Caminho relativo, como o base href "./": funciona na raiz, em subpasta e dentro do APK.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
