import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';
import { DataService, InvitePreview } from '../core/data.service';
import { ConvitePage } from './convite.page';

const base: InvitePreview = { code: 'abc', fromName: 'Mari', relation: 'amizade', expired: false, used: false, mine: false, from: 'mari', connected: false };

describe('ConvitePage', () => {
  const data = { readInvite: vi.fn(), acceptInvite: vi.fn() };
  const router = { navigate: vi.fn().mockResolvedValue(true) };

  /** `nova`: a conta acabou de ser criada pelo link. `r`: a relação que o link dizia. */
  const open = async (inv: Partial<InvitePreview> | null | Error, o: { nova?: string; r?: string } = {}) => {
    data.readInvite.mockReset();
    if (inv instanceof Error) data.readInvite.mockRejectedValue(inv);
    else data.readInvite.mockResolvedValue(inv && { ...base, ...inv });
    data.acceptInvite.mockReset().mockResolvedValue('mari');
    router.navigate.mockClear();
    history.replaceState(o.nova ? { contaNova: o.nova } : null, '');
    TestBed.configureTestingModule({
      providers: [
        { provide: DataService, useValue: data },
        { provide: Router, useValue: router },
        { provide: AuthService, useValue: { user: () => ({ uid: 'eu', name: 'Eu' }) } },
      ],
    });
    const f = TestBed.createComponent(ConvitePage);
    f.componentRef.setInput('code', 'abc');
    if (o.r) f.componentRef.setInput('r', o.r);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f.nativeElement.textContent as string;
  };
  afterEach(() => history.replaceState(null, ''));

  it('conta nova: aceita sozinha e vai pra tela de quem convidou', async () => {
    await open({}, { nova: 'eu', r: 'amizade' });
    expect(data.acceptInvite).toHaveBeenCalledWith('abc');
    expect(router.navigate).toHaveBeenCalledWith(['/pessoas', 'mari'], { replaceUrl: true });
  });

  it('conta que já existia: nunca aceita sozinha', async () => {
    const t = await open({}, { r: 'amizade' });
    expect(data.acceptInvite).not.toHaveBeenCalled();
    expect(t).toContain('Aceitar');
  });

  it('marca de outra conta não vale', async () => {
    await open({}, { nova: 'outra', r: 'amizade' });
    expect(data.acceptInvite).not.toHaveBeenCalled();
  });

  it('o banco diz namoro e o link dizia amizade: pergunta antes', async () => {
    const t = await open({ relation: 'namoro' }, { nova: 'eu', r: 'amizade' });
    expect(data.acceptInvite).not.toHaveBeenCalled();
    expect(t).toContain('Aceitar');
  });

  it.each([
    ['usado', { used: true }, 'já usado'],
    ['vencido', { expired: true }, 'expirado'],
    ['cancelado', null, 'não encontrado'],
  ])('%s: não aceita, e diz que a conta está pronta', async (_n, inv, frase) => {
    const t = await open(inv, { nova: 'eu', r: 'amizade' });
    expect(data.acceptInvite).not.toHaveBeenCalled();
    expect(t).toContain(frase);
    expect(t).toContain('Sua conta tá pronta');
  });

  it('já conectados: leva pra pessoa, sem aceitar de novo', async () => {
    expect(await open({ connected: true }, { nova: 'eu', r: 'amizade' })).toContain('já estão conectados');
    expect(data.acceptInvite).not.toHaveBeenCalled();
  });

  it('sem internet: oferece tentar de novo em vez de dizer que o convite não existe', async () => {
    expect(await open(new Error('offline'))).toContain('Tentar de novo');
  });
});
