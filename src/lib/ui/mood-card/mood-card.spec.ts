import { TestBed } from '@angular/core/testing';
import { MOOD_NOD, MoodCardComponent, moodNod, MOODS } from '..';

describe('carinha do humor balança a cabeça', () => {
  it('humor bom diz "sim", ruim diz "não"; o criado pelo usuário não tem lado', () => {
    expect(moodNod('alegre')).toBe('sim');
    expect(moodNod('animado')).toBe('sim');
    expect(moodNod('choroso')).toBe('nao');
    expect(moodNod('irritado')).toBe('nao');
    expect(moodNod('c-praia')).toBeNull();
    expect(MOODS.every((m) => MOOD_NOD[m.id as keyof typeof MOOD_NOD])).toBe(true);
  });

  it('o balanço só liga no toque, e com o lado do humor', () => {
    const f = TestBed.createComponent(MoodCardComponent);
    f.componentRef.setInput('mood', 'choroso');
    f.componentRef.setInput('selected', true);
    f.detectChanges();
    const card = (f.nativeElement as HTMLElement).querySelector('button')!;
    expect(card.classList.contains('nao')).toBe(true);
    expect(card.classList.contains('wiggle')).toBe(false);
    card.click();
    f.detectChanges();
    expect(card.classList.contains('wiggle')).toBe(true);
  });
});
