import { DestroyRef, Injectable, Injector, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { Capacitor } from '@capacitor/core';
import { filter } from 'rxjs';
import { DataService } from './data.service';

/** Com o app aberto, procura versão nova de tempos em tempos. */
export const CHECK_EVERY_MS = 30 * 60_000;
/** Logo depois de abrir ou voltar pro app, se a pessoa ainda não mexeu em nada, a versão nova entra na hora. */
export const RETURN_GRACE_MS = 8_000;
/** Quanto espera o que ainda está indo pro servidor antes de desistir de recarregar agora. */
const WRITES_WAIT_MS = 3_000;

const TEXT_FIELDS = 'textarea, input:not([type]), input[type=text], input[type=search], input[type=url], input[type=email]';

/**
 * Não é hora de recarregar: foco num campo, janela aberta, algo carregando ou sendo enviado (botão com aria-busy),
 * ou texto digitado que ainda não foi guardado. Campo que já guarda sozinho a cada letra leva `data-saved`.
 */
export function pageBusy(doc: Document): boolean {
  const el = doc.activeElement as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return true;
  if (doc.querySelector('dialog[open], [aria-modal="true"], [aria-busy="true"]')) return true;
  return [...doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(TEXT_FIELDS)].some(
    (f) => !f.readOnly && !f.disabled && !f.hasAttribute('data-saved') && f.value.trim() !== '',
  );
}

/**
 * Deixa o site sempre na versão mais nova. Procura versão nova ao abrir, ao voltar pro app e a cada 30 min.
 * Quando ela está pronta, recarrega sozinho num momento seguro: logo ao voltar pro app ou ao trocar de tela,
 * nunca com texto por guardar, nem no meio de um envio. O aviso "Atualizar" continua como saída manual.
 */
@Injectable({ providedIn: 'root' })
export class UpdateService {
  private readonly swUpdate = inject(SwUpdate);
  private readonly injector = inject(Injector);
  private readonly holds = new Set<() => boolean>();
  private shownAt = Date.now();
  private touched = false;
  private reloading = false;

  readonly ready = signal(false);

  constructor() {
    // No app instalado o código vem dentro do APK: versão nova só com APK novo.
    if (!this.swUpdate.isEnabled || Capacitor.isNativePlatform()) return;
    const subs = [
      this.swUpdate.versionUpdates.subscribe((event) => {
        if (event.type !== 'VERSION_READY') return;
        this.ready.set(true);
        if (this.justReturned()) void this.applyWhenSafe();
      }),
      // O cache do service worker se perdeu e a página não consegue mais carregar o que falta: só recarregando.
      this.swUpdate.unrecoverable.subscribe(() => this.reload()),
      inject(Router)
        .events.pipe(filter((e) => e instanceof NavigationEnd))
        .subscribe(() => void this.applyWhenSafe()),
    ];
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.returned();
    };
    const onTouch = () => (this.touched = true);
    document.addEventListener('visibilitychange', onVisible);
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, onTouch, { capture: true, passive: true });
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void this.check();
    }, CHECK_EVERY_MS);
    inject(DestroyRef).onDestroy(() => {
      subs.forEach((s) => s.unsubscribe());
      document.removeEventListener('visibilitychange', onVisible);
      for (const type of ['pointerdown', 'keydown']) document.removeEventListener(type, onTouch, { capture: true });
      clearInterval(timer);
    });
  }

  /** Enquanto `busy()` for true, a versão nova espera. Chamar no construtor da tela: some quando a tela fecha. */
  hold(busy: () => boolean): void {
    this.holds.add(busy);
    inject(DestroyRef).onDestroy(() => this.holds.delete(busy));
  }

  /** Recarrega se a versão nova está pronta e nada se perde. true: recarregou. */
  async applyWhenSafe(): Promise<boolean> {
    if (!this.ready() || this.reloading || document.visibilityState !== 'visible' || this.busy()) return false;
    if (!(await this.injector.get(DataService).settle(WRITES_WAIT_MS))) return false;
    // A pessoa pode ter começado algo enquanto o envio terminava.
    if (this.busy() || this.reloading) return false;
    this.reload();
    return true;
  }

  reload(): void {
    this.reloading = true;
    document.location.reload();
  }

  private busy(): boolean {
    return pageBusy(document) || [...this.holds].some((h) => h());
  }

  private justReturned(): boolean {
    return !this.touched && Date.now() - this.shownAt < RETURN_GRACE_MS;
  }

  private returned(): void {
    this.shownAt = Date.now();
    this.touched = false;
    if (this.ready()) void this.applyWhenSafe();
    else void this.check();
  }

  private async check(): Promise<void> {
    try {
      await this.swUpdate.checkForUpdate();
    } catch {
      // Sem internet: tenta de novo na próxima volta ou daqui a 30 min.
    }
  }
}
