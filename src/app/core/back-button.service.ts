import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';

/** Telas de onde o voltar sai do app: a inicial, e a de entrar pra quem está sem conta. */
const HOME: readonly string[] = ['/habitos', '/entrar'];

/**
 * Botão (ou gesto) voltar do Android: fecha a caixa aberta, senão volta uma tela, e só sai do app na tela inicial.
 * Só o app Android carrega este serviço (veja app.ts). No login do Spotify quem está na frente é o navegador, e o voltar é dele.
 */
@Injectable({ providedIn: 'root' })
export class BackButtonService {
  private readonly doc = inject(DOCUMENT);
  private readonly router = inject(Router);

  constructor() {
    App.addListener('backButton', ({ canGoBack }) => this.back(canGoBack)).catch(() => undefined);
  }

  private back(canGoBack: boolean): void {
    const dialog = [...this.doc.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
    if (dialog) dialog.close();
    // Minimiza em vez de encerrar, como o Android faz: reabrir continua de onde parou.
    else if (HOME.includes(this.router.url.split(/[?#]/)[0])) void App.minimizeApp();
    else if (canGoBack) this.doc.defaultView?.history.back();
    // Aberto direto numa tela de dentro (toque no widget): não tem tela anterior, então vai pra inicial.
    else void this.router.navigateByUrl('/habitos', { replaceUrl: true });
  }
}
