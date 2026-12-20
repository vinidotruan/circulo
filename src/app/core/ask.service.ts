import { Injectable, signal } from '@angular/core';

export interface Question {
  text: string;
  /** O botão diz o que faz ("Bloquear"), em vez de "OK". */
  yes: string;
}

/** Pergunta de sim ou não. No lugar do confirm() do navegador, que nos apps mostra o botão em inglês. */
@Injectable({ providedIn: 'root' })
export class AskService {
  readonly question = signal<Question | null>(null);
  private resolve?: (yes: boolean) => void;

  confirm(text: string, yes: string): Promise<boolean> {
    // Uma de cada vez: a pergunta anterior, se ainda estiver aberta, vira "não".
    this.answer(false);
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.question.set({ text, yes });
    });
  }

  answer(yes: boolean): void {
    this.question.set(null);
    this.resolve?.(yes);
    this.resolve = undefined;
  }
}
