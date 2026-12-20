import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { DataService } from './data.service';
import { HapticsService } from './haptics.service';
import { InviteService, inviteUrl, parseInvite } from './invite.service';
import { ToastService } from './toast.service';

describe('convite com um toque', () => {
  const people = signal<{ inviteCode: string }[]>([]);
  let n = 0;
  const createInvite = vi.fn((label: string, relation: string) => {
    const code = 'c' + ++n;
    people.update((l) => [...l, { inviteCode: code, name: label, relation }]);
    return { code, saved: Promise.resolve() };
  });
  const toast = { show: vi.fn() };
  let share: ReturnType<typeof vi.fn>;
  let copy: ReturnType<typeof vi.fn>;
  let s: InviteService;
  const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  const sent = () => share.mock.calls.map((c) => (c[0] as { url: string }).url);

  beforeEach(() => {
    n = 0;
    people.set([]);
    createInvite.mockClear();
    toast.show.mockClear();
    share = vi.fn().mockResolvedValue(undefined);
    copy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: copy }, configurable: true });
    TestBed.configureTestingModule({
      providers: [
        { provide: DataService, useValue: { people, createInvite } },
        { provide: ToastService, useValue: toast },
        { provide: HapticsService, useValue: { success: () => {} } },
      ],
    });
    s = TestBed.inject(InviteService);
  });

  it('um toque cria e abre o compartilhar com a relação no link; apelido é opcional', async () => {
    await s.invite('namoro');
    expect(createInvite).toHaveBeenCalledWith('Convite de namoro', 'namoro');
    expect(sent()[0]).toMatch(/#\/convite\/c1\?r=namoro$/);
    await s.invite('amizade', ' Bia ');
    expect(createInvite).toHaveBeenLastCalledWith('Bia', 'amizade');
  });

  it('fechou sem mandar: o próximo toque usa o mesmo convite; depois de mandado, cria outro', async () => {
    share.mockRejectedValueOnce(abort);
    await s.invite('amizade');
    await s.invite('amizade');
    expect(createInvite).toHaveBeenCalledTimes(1);
    expect(sent()[0]).toBe(sent()[1]);
    await s.invite('amizade');
    expect(createInvite).toHaveBeenCalledTimes(2);
  });

  it('não reaproveita entre namoro e amizade, nem convite que saiu da lista', async () => {
    share.mockRejectedValue(abort);
    await s.invite('amizade');
    await s.invite('namoro');
    expect(createInvite).toHaveBeenCalledTimes(2);
    people.set([]);
    await s.invite('amizade');
    expect(createInvite).toHaveBeenCalledTimes(3);
  });

  it('sem compartilhar no aparelho: copia o link e avisa', async () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    await s.invite('amizade');
    expect(copy.mock.calls[0][0]).toContain('#/convite/c1?r=amizade');
    expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('Link copiado'));
  });

  it('lê o link do convite, com e sem a relação, e ignora o resto', () => {
    const r = TestBed.inject(Router);
    expect(parseInvite(r, '/convite/abc?r=namoro')).toEqual({ code: 'abc', relation: 'namoro' });
    expect(parseInvite(r, '/convite/abc')).toEqual({ code: 'abc', relation: null });
    expect(parseInvite(r, '/convite/abc?r=outra')).toEqual({ code: 'abc', relation: null });
    expect(parseInvite(r, '/pessoas/abc')).toBeNull();
    expect(parseInvite(r, undefined)).toBeNull();
    expect(inviteUrl('abc', 'amizade')).toBe(new URL('.', document.baseURI).href + '#/convite/abc?r=amizade');
  });
});
