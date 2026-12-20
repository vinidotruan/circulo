import { TestBed } from '@angular/core/testing';
import { expireAtMs } from './backend/firestore-backend';
import { FoguinhoService } from './foguinho.service';

describe('foguinho ligado ou não', () => {
  beforeEach(() => localStorage.removeItem('mm.foguinho'));
  afterEach(() => localStorage.removeItem('mm.foguinho'));

  it('começa ligado e lembra quando a pessoa desliga', () => {
    const f = TestBed.inject(FoguinhoService);
    expect(f.on()).toBe(true);
    f.toggle();
    TestBed.tick();
    expect(localStorage.getItem('mm.foguinho')).toBe('false');
    TestBed.resetTestingModule();
    expect(TestBed.inject(FoguinhoService).on()).toBe(false);
  });
});

describe('data em que o Google apaga sozinho', () => {
  it('é o prazo mais 12 horas de folga', () => {
    const day = 86_400_000;
    expect(expireAtMs(30 * day, 1_000)).toBe(1_000 + 30 * day + day / 2);
  });
});
