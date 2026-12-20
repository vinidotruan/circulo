import { TestBed } from '@angular/core/testing';
import { AvatarComponent } from './avatar.component';

describe('foto de perfil nova entra com desfoque', () => {
  it('abrir a tela não anima; trocar a foto anima', () => {
    const f = TestBed.createComponent(AvatarComponent);
    f.componentRef.setInput('name', 'Lu');
    f.componentRef.setInput('photo', 'data:image/png;base64,AAAA');
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    const img = () => host.querySelector('img')!;
    expect(host.classList.contains('fresh')).toBe(false);
    f.componentRef.setInput('photo', 'data:image/png;base64,BBBB');
    f.detectChanges();
    expect(host.classList.contains('fresh')).toBe(true);
    expect(img().getAttribute('src')).toContain('BBBB');
  });

  it('a primeira foto (antes só a inicial) também anima', () => {
    const f = TestBed.createComponent(AvatarComponent);
    f.componentRef.setInput('name', 'Lu');
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    expect(host.querySelector('img')).toBeNull();
    f.componentRef.setInput('photo', 'data:image/png;base64,AAAA');
    f.detectChanges();
    expect(host.querySelector('img')).not.toBeNull();
    expect(host.classList.contains('fresh')).toBe(true);
  });
});
