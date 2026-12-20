import { TestBed } from '@angular/core/testing';
import { MoodCardComponent, TabBarComponent } from '.';

/** Na escolha única, o item já marcado não leva a marca de vibração: tocar nele não muda nada. */
describe('marca de vibração', () => {
  it('a aba já aberta não vibra, as outras sim', () => {
    const f = TestBed.createComponent(TabBarComponent);
    f.componentRef.setInput('active', 'hoje');
    f.detectChanges();
    const marks = [...(f.nativeElement as HTMLElement).querySelectorAll('button')].map((b) => b.hasAttribute('data-haptic'));
    expect(marks[0]).toBe(false);
    expect(marks.slice(1).every(Boolean)).toBe(true);
  });

  it('o humor já escolhido não vibra', () => {
    const f = TestBed.createComponent(MoodCardComponent);
    f.componentRef.setInput('mood', 'alegre');
    f.detectChanges();
    const button = (f.nativeElement as HTMLElement).querySelector('button')!;
    expect(button.hasAttribute('data-haptic')).toBe(true);
    f.componentRef.setInput('selected', true);
    f.detectChanges();
    expect(button.hasAttribute('data-haptic')).toBe(false);
  });
});
