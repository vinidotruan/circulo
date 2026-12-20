import { effect, Injectable, signal } from '@angular/core';
import { storage } from './storage';

/** Foguinho ligado ou não. Vale só para a minha tela, neste aparelho: a outra pessoa continua vendo o dela. */
@Injectable({ providedIn: 'root' })
export class FoguinhoService {
  readonly on = signal(storage.get<boolean>('mm.foguinho', true) !== false);

  constructor() {
    effect(() => storage.set('mm.foguinho', this.on()));
  }

  toggle(): void {
    this.on.update((on) => !on);
  }
}
