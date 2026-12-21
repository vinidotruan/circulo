import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { DataService } from '../data.service';
import { HabitWeek } from './habit-types';
import { HabitsService } from './habits.service';

/** Toques seguidos (smoke em prod 21/12): a 2ª soma não pode se perder nem ser atropelada pela 1ª. */
describe('HabitsService.log em fila', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [
        { provide: DataService, useValue: { kind: 'local', canStart: signal(false) } },
        { provide: AuthService, useValue: { user: signal({ uid: 'u1' }) } },
      ],
    });
    const svc = TestBed.inject(HabitsService);
    TestBed.tick();
    const saves: { value: HabitWeek; done: () => void; fail: () => void }[] = [];
    const store = {
      saveWeek: (_w: string, value: HabitWeek) =>
        new Promise<void>((done, fail) => saves.push({ value: structuredClone(value), done, fail: () => fail(new Error('rede')) })),
    };
    Object.assign(svc as object, { store });
    svc.habits.set([{ id: 'h1', name: 'Água', emoji: 'agua', unit: 'ml', usual: 250 } as never]);
    const day = svc.today();
    const valueOf = () => Object.values(svc.weeks())[0]?.logs[day]?.['h1'];
    return { svc, saves, valueOf };
  }
  const flush = () => new Promise((r) => setTimeout(r));

  it('grava em ordem, uma por vez, sempre com o total mais novo', async () => {
    const { svc, saves, valueOf } = setup();
    const p1 = svc.log('h1', 500);
    const p2 = svc.log('h1', 1000);
    expect(valueOf()).toBe(1000);
    await flush();
    expect(saves.length).toBe(1);
    saves[0].done();
    await flush();
    expect(saves.length).toBe(2);
    saves[1].done();
    expect(await p1).toBe(0);
    expect(await p2).toBe(500);
    expect(Object.values(saves[1].value.logs)[0]['h1']).toBe(1000);
  });

  it('falha na 1ª com a 2ª na fila: não volta o valor velho', async () => {
    const { svc, saves, valueOf } = setup();
    const p1 = svc.log('h1', 500);
    const p2 = svc.log('h1', 1000);
    await flush();
    saves[0].fail();
    await expect(p1).rejects.toThrow('rede');
    expect(valueOf()).toBe(1000);
    await flush();
    saves[1].done();
    await p2;
    expect(valueOf()).toBe(1000);
  });

  it('falha sem nada depois: desfaz', async () => {
    const { svc, saves, valueOf } = setup();
    const p1 = svc.log('h1', 500);
    await flush();
    saves[0].fail();
    await expect(p1).rejects.toThrow('rede');
    expect(valueOf()).toBeUndefined();
  });
});
