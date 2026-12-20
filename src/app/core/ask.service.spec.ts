import { TestBed } from '@angular/core/testing';
import { AskDialogComponent } from '../components/ask-dialog.component';
import { AskService } from './ask.service';

describe('pergunta de sim ou não', () => {
  // O jsdom não tem showModal.
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  const setup = () => {
    const f = TestBed.createComponent(AskDialogComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const ask = (text: string) => {
      const answer = TestBed.inject(AskService).confirm(text, 'Sair');
      f.detectChanges();
      return answer;
    };
    return { f, ask, dialog: el.querySelector('dialog')!, buttons: () => [...el.querySelectorAll<HTMLElement>('mm-button')] };
  };

  it('botões em português; cada um responde e fecha', async () => {
    const { f, ask, dialog, buttons } = setup();
    for (const [i, want] of [false, true].entries()) {
      const answer = ask('Sair mesmo assim?');
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('Sair mesmo assim?');
      expect(buttons().map((b) => b.textContent!.trim())).toEqual(['Cancelar', 'Sair']);
      buttons()[i].click();
      f.detectChanges();
      expect(await answer).toBe(want);
      expect(dialog.open).toBe(false);
    }
  });

  it('fechar pelo voltar ou Esc é "não"; pergunta nova encerra a anterior', async () => {
    const { f, ask, dialog } = setup();
    const first = ask('Um?');
    const second = ask('Dois?');
    expect(await first).toBe(false);
    expect(dialog.textContent).toContain('Dois?');
    dialog.close();
    f.detectChanges();
    expect(await second).toBe(false);
  });
});
