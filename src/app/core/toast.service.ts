import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly message = signal<string | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  show(msg: string): void {
    clearTimeout(this.timer);
    this.message.set(msg);
    // Texto comprido fica mais tempo: dá pra ler até o fim.
    this.timer = setTimeout(() => this.message.set(null), Math.max(2600, msg.length * 60));
  }
}
