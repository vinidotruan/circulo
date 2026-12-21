import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';
import { APP_CONFIG } from '../core/config';
import { KeysService } from '../core/e2e/keys.service';
import { ThemeService } from '../core/theme.service';
import { LoginPage } from './login.page';

const FRASE = 'Pra criar a conta, marque que você tem 18 anos ou mais.';

describe('LoginPage: trava dos 18 anos', () => {
  const auth = { isDemo: false, signUp: vi.fn(), signIn: vi.fn() };
  let el: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<LoginPage>>;

  const q = <T extends HTMLElement>(s: string) => el.querySelector(s) as T | null;
  const modo = async (i: number) => {
    el.querySelectorAll<HTMLButtonElement>('.seg button')[i].click();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const preencher = () => {
    q<HTMLInputElement>('[name=username]')!.value = 'ana';
    q<HTMLInputElement>('[name=name]')!.value = 'Ana';
    q<HTMLInputElement>('[name=password]')!.value = 'segredo123';
  };
  const enviar = async () => {
    q<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    auth.signUp.mockReset().mockResolvedValue({ uid: 'x' });
    auth.signIn.mockReset().mockResolvedValue({ uid: 'x' });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: KeysService, useValue: { state: () => 'ready', whenReady: async () => 'ready', backHere: async () => undefined } },
        { provide: ThemeService, useValue: { toggle: () => {}, dark: () => false } },
        { provide: Router, useValue: { url: '/', parseUrl: () => ({ queryParams: {} }), navigateByUrl: vi.fn().mockResolvedValue(true) } },
      ],
    });
    fixture = TestBed.createComponent(LoginPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await modo(1);
  });

  it('tema: botão com ícone e nome acessível, sem rótulo de depuração', () => {
    const b = q<HTMLButtonElement>('.foot button.mode')!;
    expect(b.getAttribute('aria-label')).toBe('Usar tema escuro');
    expect(b.querySelector('svg')).not.toBeNull();
    expect(el.textContent).not.toMatch(/Tema:/);
  });

  it('só aparece em Criar conta e começa desmarcada', async () => {
    expect(q<HTMLInputElement>('[name=maior]')!.checked).toBe(false);
    await modo(0);
    expect(q('[name=maior]')).toBeNull();
  });

  it('sem marcar, não cria a conta e mostra a frase ligada à caixa', async () => {
    preencher();
    await enviar();
    const box = q<HTMLInputElement>('[name=maior]')!;
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(q('[role=alert]')!.textContent!.trim()).toBe(FRASE);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(box.getAttribute('aria-describedby')).toBe(q('[role=alert]')!.id);
    expect(document.activeElement).toBe(box);
  });

  it('marcar limpa a frase e permite criar', async () => {
    preencher();
    await enviar();
    q<HTMLInputElement>('[name=maior]')!.click();
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent!.trim()).toBe('');
    expect(q('[name=maior]')!.getAttribute('aria-invalid')).toBeNull();
    await enviar();
    expect(auth.signUp).toHaveBeenCalledWith('ana', 'Ana', 'segredo123');
  });

  it('entrar não depende da caixa', async () => {
    await modo(0);
    q<HTMLInputElement>('[name=username]')!.value = 'ana';
    q<HTMLInputElement>('[name=password]')!.value = 'segredo123';
    await enviar();
    expect(auth.signIn).toHaveBeenCalledWith('ana', 'segredo123');
  });

  it('conta demo não depende da caixa', async () => {
    const demo = APP_CONFIG.demoAccounts?.[0];
    if (!demo) return;
    el.querySelector<HTMLButtonElement>('.quick')!.click();
    await fixture.whenStable();
    expect(auth.signIn).toHaveBeenCalledWith(demo.username, demo.password);
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('trocar de modo desmarca a caixa e some a frase', async () => {
    q<HTMLInputElement>('[name=maior]')!.click();
    await modo(0);
    await modo(1);
    expect(q<HTMLInputElement>('[name=maior]')!.checked).toBe(false);
    preencher();
    await enviar();
    expect(q('[role=alert]')!.textContent!.trim()).toBe(FRASE);
    await modo(0);
    expect(q('[role=alert]')!.textContent!.trim()).toBe('');
  });
});

describe('LoginPage: chegou por um convite', () => {
  const auth = { isDemo: false, signUp: vi.fn().mockResolvedValue({ uid: 'nova' }), signIn: vi.fn().mockResolvedValue({ uid: 'velha' }) };
  const go = vi.fn().mockResolvedValue(true);
  let el: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<LoginPage>>;

  const open = async (volta: string) => {
    go.mockClear();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/entrar?volta=' + encodeURIComponent(volta));
    vi.spyOn(router, 'navigateByUrl').mockImplementation(go);
    fixture = TestBed.createComponent(LoginPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const fill = async (criar: boolean) => {
    el.querySelector<HTMLInputElement>('[name=username]')!.value = 'ana';
    el.querySelector<HTMLInputElement>('[name=password]')!.value = 'segredo123';
    if (criar) {
      el.querySelector<HTMLInputElement>('[name=name]')!.value = 'Ana';
      el.querySelector<HTMLInputElement>('[name=maior]')!.click();
    }
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: KeysService, useValue: { state: () => 'ready', whenReady: async () => 'ready', backHere: async () => undefined } },
        { provide: ThemeService, useValue: { toggle: () => {}, dark: () => false } },
      ],
    });
  });

  it('abre em Criar conta, diz do que é o convite e o que a dupla vê', async () => {
    await open('/convite/abc?r=namoro');
    expect(el.querySelector('[name=maior]')).not.toBeNull();
    expect(el.querySelector('.invite')!.textContent).toContain('convite de namoro');
    expect(el.querySelector('.invite')!.textContent).toContain('nunca quanto');
    expect(el.querySelector('button[type=submit]')!.textContent).toContain('Criar conta e aceitar');
  });

  it('no Círculo não há parte íntima, nem no namoro nem na amizade', async () => {
    await open('/convite/abc?r=amizade');
    expect(el.querySelector('.invite')!.textContent).toContain('convite de amizade');
    expect(el.querySelector('.invite')!.textContent).not.toContain('íntima');
  });

  it('conta criada ali volta pro convite marcada como nova', async () => {
    await open('/convite/abc?r=amizade');
    await fill(true);
    expect(go).toHaveBeenCalledWith('/convite/abc?r=amizade', { replaceUrl: true, state: { contaNova: 'nova' } });
  });

  it('quem já tem conta volta pro convite sem a marca', async () => {
    await open('/convite/abc?r=amizade');
    el.querySelector<HTMLButtonElement>('.have')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[name=maior]')).toBeNull();
    await fill(false);
    expect(go).toHaveBeenCalledWith('/convite/abc?r=amizade', { replaceUrl: true, state: undefined });
  });

  it('link antigo, sem a relação: não promete aceitar, e a conta nova confirma na outra tela', async () => {
    await open('/convite/abc');
    expect(el.querySelector('button[type=submit]')!.textContent!.trim()).toBe('Criar conta');
    await fill(true);
    expect(go).toHaveBeenCalledWith('/convite/abc', { replaceUrl: true, state: undefined });
  });

  it('sem convite, segue abrindo em Entrar', async () => {
    await open('/pessoas');
    expect(el.querySelector('.invite')).toBeNull();
    expect(el.querySelector('[name=maior]')).toBeNull();
  });
});
