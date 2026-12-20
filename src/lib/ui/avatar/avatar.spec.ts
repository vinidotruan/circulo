import { TestBed } from '@angular/core/testing';
import { AvatarComponent } from './avatar.component';

describe('mm-avatar', () => {
  const make = (inputs: Record<string, unknown>) => {
    const f = TestBed.createComponent(AvatarComponent);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  };
  it('sem foto: a inicial, com rótulo', () => {
    const { el } = make({ name: 'ana' });
    expect(el.textContent!.trim()).toBe('A');
    expect(el.getAttribute('aria-label')).toBe('ana, sem foto de perfil');
    expect(make({ name: '🌻 Bia' }).el.textContent!.trim()).toBe('🌻');
    expect(make({ name: '' }).el.textContent!.trim()).toBe('?');
  });
  it('foto quebrada volta pra inicial, e uma foto nova tenta de novo', () => {
    const { f, el } = make({ name: 'Ana', photo: 'data:image/jpeg;base64,QUEBRADA' });
    expect(el.getAttribute('aria-label')).toBe('Foto de perfil de Ana');
    el.querySelector('img')!.dispatchEvent(new Event('error'));
    f.detectChanges();
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent!.trim()).toBe('A');
    f.componentRef.setInput('photo', 'data:image/jpeg;base64,OUTRA');
    f.detectChanges();
    expect(el.querySelector('img')).not.toBeNull();
  });
});
