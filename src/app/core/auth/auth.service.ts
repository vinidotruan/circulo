import { computed, Injectable, signal } from '@angular/core';
import { isFirebaseMode } from '../config';
import { DemoAuthBackend } from '../ambiente-local';
import { FirebaseAuthBackend } from './firebase-auth';
import { AuthBackend, AuthError, AuthUser } from './auth.types';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly backend: AuthBackend =
    isFirebaseMode ? new FirebaseAuthBackend() : new DemoAuthBackend();

  private readonly _user = signal<AuthUser | null>(null);
  private readonly _ready = signal(false);
  private initPromise?: Promise<void>;

  readonly user = this._user.asReadonly();
  readonly ready = this._ready.asReadonly();
  readonly signedIn = computed(() => this._user() !== null);
  readonly isDemo = this.backend.kind === 'demo';

  /** Chamado pelo guard; resolve quando a sessão salva foi restaurada. */
  whenReady(): Promise<void> {
    this.initPromise ??= this.backend
      .init((u) => this._user.set(u))
      .finally(() => this._ready.set(true));
    return this.initPromise;
  }

  signIn(username: string, password: string): Promise<AuthUser> {
    return this.run(() => this.backend.signIn(username, password));
  }

  signUp(username: string, name: string, password: string): Promise<AuthUser> {
    return this.run(() => this.backend.signUp(username, name, password));
  }

  private async run(fn: () => Promise<AuthUser>): Promise<AuthUser> {
    await this.whenReady();
    try {
      return await fn();
    } catch (e) {
      throw e instanceof AuthError ? e : new AuthError('Não deu pra entrar agora.', 'unknown');
    }
  }

  async confirmPassword(password: string): Promise<void> {
    await this.whenReady();
    await this.backend.confirmPassword(password);
  }

  /** Só o login. Quem exclui a conta inteira é DataService.deleteAccount. */
  deleteUser(): Promise<void> {
    return this.backend.deleteUser();
  }

  hideName(): Promise<void> {
    return this.backend.hideName();
  }

  /** Só a sessão. Pra sair de verdade, e limpar o aparelho, é DataService.signOut. */
  async signOut(): Promise<void> {
    await this.whenReady();
    await this.backend.signOut();
  }
}
