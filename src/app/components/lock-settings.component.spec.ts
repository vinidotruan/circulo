import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ToastService } from '../core/toast.service';
import { WidgetService } from '../core/widget.service';
import { LockSettingsComponent } from './lock-settings.component';

describe('Perfil, tela de bloqueio', () => {
  const toast = { show: vi.fn() };
  let widget: ReturnType<typeof fake>;
  let fixture: ComponentFixture<LockSettingsComponent>;
  const fake = () => ({
    android: true, lockNote: signal(false), lockDrawing: signal(false), lockCard: signal(true), lockWidget: signal(false), hasDrawing: signal(true),
    turnCardOn: vi.fn(async () => true), useDrawingAsWallpaper: vi.fn(async () => undefined),
  });
  const root = () => fixture.nativeElement as HTMLElement;
  const dialog = () => root().querySelector('dialog')!;
  const row = (label: string) => [...root().querySelectorAll<HTMLButtonElement>('.box button')].find((b) => b.textContent!.includes(label));
  const answer = (label: string) => [...dialog().querySelectorAll('button')].find((b) => b.textContent!.includes(label))!.click();

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  });
  beforeEach(() => {
    toast.show.mockClear();
    widget = fake();
    TestBed.configureTestingModule({ providers: [{ provide: WidgetService, useValue: widget }, { provide: ToastService, useValue: toast }] });
    fixture = TestBed.createComponent(LockSettingsComponent);
    fixture.detectChanges();
  });

  it('ligar recado ou desenho passa pelo aviso; desligar é direto', () => {
    for (const [label, on] of [['Recado', widget.lockNote], ['Desenho', widget.lockDrawing]] as const) {
      row(label)!.click();
      fixture.detectChanges();
      expect(dialog().open).toBe(true);
      expect(dialog().textContent).toContain('sem desbloquear');
      expect(on()).toBe(false);
      answer('Agora não');
      expect(on()).toBe(false);
      row(label)!.click();
      fixture.detectChanges();
      answer('Mostrar');
      expect(on()).toBe(true);
      row(label)!.click();
      expect(on()).toBe(false);
    }
  });

  it('papel de parede: avisa que troca o atual antes de mexer', async () => {
    row('papel de parede')!.click();
    fixture.detectChanges();
    expect(dialog().textContent).toContain('não guarda o antigo');
    expect(widget.useDrawingAsWallpaper).not.toHaveBeenCalled();
    answer('Trocar');
    await vi.waitFor(() => expect(toast.show).toHaveBeenCalledWith('Pronto: o desenho está na tela de bloqueio.'));
    expect(widget.useDrawingAsWallpaper).toHaveBeenCalledTimes(1);
  });

  it('sem onde aparecer, recado e desenho não são oferecidos', () => {
    widget.lockCard.set(false);
    fixture.detectChanges();
    expect(row('Recado')).toBeUndefined();
    widget.lockWidget.set(true);
    fixture.detectChanges();
    expect(row('Recado')).toBeDefined();
  });
});
