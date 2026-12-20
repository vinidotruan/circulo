import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, signal } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Haptics, NotificationType } from '@capacitor/haptics';
import { storage } from './storage';

/** Intervalo mínimo entre os tiques da barrinha, pra não virar zumbido. */
const TICK_GAP = 45;

/** Ponte do app Android (TouchHapticsPlugin.java): usa o toque do sistema, que respeita o ajuste do aparelho. */
const TouchHaptics = registerPlugin<{ select(): Promise<void>; tick(): Promise<void> }>('TouchHaptics');

/**
 * Vibração. Só treme o que muda uma escolha, e bem de leve; a única mais forte é a de "deu certo".
 * A tabela de evento → vibração está em docs/design.md.
 *
 * Quem quer o toque leve marca o elemento com `data-haptic`. Botão sem a marca não vibra, e os
 * componentes de lib/ui continuam sem saber do Capacitor.
 */
@Injectable({ providedIn: 'root' })
export class HapticsService {
  private readonly doc = inject(DOCUMENT);
  private readonly platform = Capacitor.getPlatform();
  readonly supported = this.platform !== 'web' || webCanVibrate();
  readonly enabled = signal(storage.get<boolean>('mm.haptics', true) !== false);
  private lastTick = -TICK_GAP;
  private iosReady = false;

  constructor() {
    effect(() => storage.set('mm.haptics', this.enabled()));
  }

  /** Liga a escuta uma vez, na abertura do app. */
  start(): void {
    // No navegador não dá pra controlar a força, então lá só existe o "deu certo".
    if (this.platform === 'web') return;
    const options = { capture: true, passive: true };
    // "click" e não "pointerdown": assim não treme quando o dedo só está rolando a tela.
    this.doc.addEventListener('click', (e) => this.onClick(e), options);
    this.doc.addEventListener('change', (e) => this.onChange(e), options);
    this.doc.addEventListener('input', (e) => this.onInput(e), options);
  }

  toggle(): void {
    this.enabled.update((on) => !on);
    this.touch('select');
  }

  /** Deu certo algo importante (humor compartilhado, conexão aceita). */
  success(): void {
    if (this.supported && this.enabled()) Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
  }

  private onClick(e: Event): void {
    const el = e.target instanceof Element ? e.target.closest('[data-haptic]') : null;
    if (el && !(el instanceof HTMLInputElement)) this.touch('select');
  }

  /** Rádio e checkbox: só quando a escolha muda mesmo, não ao tocar na que já estava marcada. */
  private onChange(e: Event): void {
    const el = markedInput(e);
    if (el?.type === 'radio' || el?.type === 'checkbox') this.touch('select');
  }

  /** Barrinha: o navegador só avisa quando o valor muda de passo. */
  private onInput(e: Event): void {
    if (markedInput(e)?.type !== 'range' || e.timeStamp - this.lastTick < TICK_GAP) return;
    this.lastTick = e.timeStamp;
    this.touch('tick');
  }

  private touch(kind: 'select' | 'tick'): void {
    if (!this.enabled()) return;
    if (this.platform === 'android') {
      TouchHaptics[kind]().catch(() => undefined);
    } else if (this.platform === 'ios') {
      // O gerador do iPhone fica guardado: assim o próximo toque responde na hora.
      if (!this.iosReady) Haptics.selectionStart().catch(() => undefined);
      this.iosReady = true;
      Haptics.selectionChanged().catch(() => undefined);
    }
  }
}

function markedInput(e: Event): HTMLInputElement | null {
  return e.target instanceof HTMLInputElement && e.target.hasAttribute('data-haptic') ? e.target : null;
}

/** No computador o navegador até tem a função, mas não tem motor: só vale em tela de toque. */
function webCanVibrate(): boolean {
  try {
    return typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}
