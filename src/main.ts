import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { startEasterEgg } from './app/core/easter-egg';
import { hideSplash, hideSplashWhenReady } from './app/core/splash';
import { catchSpotifyReturn } from './app/core/spotify/spotify-return';
import { catchWidgetTap } from './app/core/widget-tap';

startEasterEgg();

// Antes do app: a volta do Spotify muda a tela em que ele abre e limpa a barra de endereço.
catchSpotifyReturn()
  .then(() => catchWidgetTap())
  .then(() => bootstrapApplication(App, appConfig))
  .then((app) => hideSplashWhenReady(app.injector))
  .catch((err) => {
    console.error(err);
    // Sem app não tem o que esperar: tira a abertura pra não ficar presa.
    hideSplash();
  });
