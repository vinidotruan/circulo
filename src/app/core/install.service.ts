import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { storage } from './storage';

/** Evento do Chrome (e parentes) que deixa o próprio app abrir a pergunta "Adicionar à tela inicial?". */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Como a pessoa põe o app na tela de início:
 *   ios         → navegador do iPhone/iPad: pelo botão Compartilhar (não existe atalho pra isso no código)
 *   android     → pelo menu do navegador, ou pelo botão Adicionar quando o navegador deixa
 *   ios-dentro, android-dentro → página aberta dentro de outro app (Instagram etc.), onde não dá: tem que abrir no navegador
 */
export type InstallWay = 'ios' | 'android' | 'ios-dentro' | 'android-dentro';

/** Fechou o balão: só volta a aparecer depois deste tempo. */
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const KEY = 'mm.instalar';

/** null = computador ou aparelho que não conhecemos: sem balão. */
export function installWay(ua: string, touchPoints: number): InstallWay | null {
  // O iPad se apresenta como Mac; o que entrega é a tela de toque.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) {
    return /Safari\//.test(ua) && !/Instagram|FBAN|FBAV|Line\//.test(ua) ? 'ios' : 'ios-dentro';
  }
  if (/Android/.test(ua)) return /; wv\)|Instagram|FBAN|FBAV|Line\//.test(ua) ? 'android-dentro' : 'android';
  return null;
}

/** Convite pra pôr o app na tela de início. Só no navegador do celular ou tablet, e só enquanto não está lá. */
@Injectable({ providedIn: 'root' })
export class InstallService {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly event = signal<BeforeInstallPromptEvent | null>(null);
  private readonly hidden = signal(this.startsHidden());

  readonly way = installWay(this.win?.navigator.userAgent ?? '', this.win?.navigator.maxTouchPoints ?? 0);
  readonly visible = computed(() => this.way !== null && !this.hidden());
  /** O navegador deixa adicionar com um toque. */
  readonly oneTap = computed(() => this.event() !== null);

  constructor() {
    if (!this.way || Capacitor.isNativePlatform()) return;
    this.win?.addEventListener('beforeinstallprompt', (e) => {
      // O convite é o nosso balão; sem isto o Chrome mostra o dele também.
      e.preventDefault();
      this.event.set(e as BeforeInstallPromptEvent);
    });
    this.win?.addEventListener('appinstalled', () => this.hide('feito'));
  }

  async install(): Promise<void> {
    const e = this.event();
    if (!e) return;
    // O evento só serve uma vez. Se a pessoa desistir, o balão fica e ensina pelo menu.
    this.event.set(null);
    await e.prompt();
    if ((await e.userChoice).outcome === 'accepted') this.hide('feito');
  }

  dismiss(): void {
    this.hide(Date.now());
  }

  private hide(value: number | 'feito'): void {
    storage.set(KEY, value);
    this.hidden.set(true);
  }

  private startsHidden(): boolean {
    if (Capacitor.isNativePlatform() || this.alreadyOnHome()) return true;
    const saved = storage.get<number | 'feito' | null>(KEY, null);
    return saved === 'feito' || (typeof saved === 'number' && Date.now() - saved < SNOOZE_MS);
  }

  private alreadyOnHome(): boolean {
    const nav = this.win?.navigator as (Navigator & { standalone?: boolean }) | undefined;
    return nav?.standalone === true || this.win?.matchMedia?.('(display-mode: standalone)').matches === true;
  }
}
