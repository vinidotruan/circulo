import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { DataService } from './data.service';
import { pageBusy, RETURN_GRACE_MS, UpdateService } from './update.service';

@Component({ template: '' })
class Blank {}

const ready: VersionEvent = { type: 'VERSION_READY', currentVersion: { hash: 'a' }, latestVersion: { hash: 'b' } };
const tick = () => new Promise((r) => setTimeout(r));

describe('hora segura de recarregar', () => {
  afterEach(() => (document.body.innerHTML = ''));

  it('texto digitado e não guardado segura; campo que guarda sozinho, não', () => {
    document.body.innerHTML = '<textarea></textarea><textarea data-saved></textarea>';
    const [loose, saved] = [...document.querySelectorAll('textarea')];
    saved.value = 'guardado a cada letra';
    expect(pageBusy(document)).toBe(false);
    loose.value = 'recado pela metade';
    expect(pageBusy(document)).toBe(true);
  });

  it('foco num campo, janela aberta ou envio em andamento seguram', () => {
    document.body.innerHTML = '<input data-saved id="a"><button>Postar</button><div role="dialog" aria-modal="true" hidden></div>';
    document.getElementById('a')!.focus();
    expect(pageBusy(document)).toBe(true);
    (document.activeElement as HTMLElement).blur();
    expect(pageBusy(document)).toBe(true);
    document.querySelector('[aria-modal]')!.remove();
    expect(pageBusy(document)).toBe(false);
    document.querySelector('button')!.setAttribute('aria-busy', 'true');
    expect(pageBusy(document)).toBe(true);
  });
});

describe('versão nova do site', () => {
  let versions: Subject<VersionEvent>;
  let unrecoverable: Subject<unknown>;
  let checkForUpdate: ReturnType<typeof vi.fn>;
  let settled: boolean;
  let reload: ReturnType<typeof vi.spyOn>;

  const start = () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        { provide: SwUpdate, useValue: { isEnabled: true, versionUpdates: versions, unrecoverable, checkForUpdate } },
        { provide: DataService, useValue: { settle: async () => settled } },
      ],
    });
    return TestBed.inject(UpdateService);
  };
  const touch = () => document.dispatchEvent(new Event('pointerdown'));
  const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));

  beforeEach(() => {
    versions = new Subject();
    unrecoverable = new Subject();
    checkForUpdate = vi.fn(async () => true);
    settled = true;
    reload = vi.spyOn(UpdateService.prototype, 'reload').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('pronta logo ao abrir, sem a pessoa mexer: entra na hora', async () => {
    start();
    versions.next(ready);
    await tick();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('pronta com a pessoa usando: espera a troca de tela', async () => {
    const update = start();
    touch();
    versions.next(ready);
    await tick();
    expect(update.ready()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    await TestBed.inject(Router).navigateByUrl('/pessoas');
    await tick();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('nunca com recado pela metade, tela segurando ou envio por terminar', async () => {
    const update = start();
    touch();
    versions.next(ready);
    document.body.innerHTML = '<textarea></textarea>';
    document.querySelector('textarea')!.value = 'oi, tudo';
    expect(await update.applyWhenSafe()).toBe(false);
    document.body.innerHTML = '';
    let drawing = true;
    TestBed.runInInjectionContext(() => update.hold(() => drawing));
    expect(await update.applyWhenSafe()).toBe(false);
    drawing = false;
    settled = false;
    expect(await update.applyWhenSafe()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    settled = true;
    expect(await update.applyWhenSafe()).toBe(true);
  });

  it('ao voltar pro app procura versão nova, e a que já estava pronta entra', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    start();
    touch();
    vi.setSystemTime(Date.now() + RETURN_GRACE_MS + 1);
    comeBack();
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
    touch();
    versions.next(ready);
    await tick();
    expect(reload).not.toHaveBeenCalled();
    comeBack();
    await tick();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('service worker sem conserto: recarrega', () => {
    start();
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'cache apagado' });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
