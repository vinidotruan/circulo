import type { Auth, User } from 'firebase/auth';
import { firebaseAuth } from '../firebase';
import { pendingNameKey } from '../account-storage';
import { storage } from '../storage';
import { AuthBackend, AuthError, AuthUser, checkNewAccount, normalizeUsername, WEAK_PASSWORD } from './auth.types';

/**
 * Login real via Firebase Authentication com usuário e senha.
 * O Firebase só tem e-mail + senha, então o usuário vira um e-mail sintético
 * (`mari@usuarios.moodometro.app`): o próprio Firebase garante que ele é único.
 * No console: Authentication → Sign-in method → ative "E-mail/senha".
 * O SDK é carregado sob demanda: no modo demo ele nem é baixado.
 */
const DOMAIN = 'usuarios.moodometro.app';
const toEmail = (username: string) => `${username}@${DOMAIN}`;

export class FirebaseAuthBackend implements AuthBackend {
  readonly kind = 'firebase' as const;
  private auth?: Auth;
  private sdk?: typeof import('firebase/auth');
  private onChange?: (user: AuthUser | null) => void;
  /** Durante o cadastro o Firebase avisa do login antes de o nome estar guardado; o próprio signUp avisa depois. */
  private creating = false;

  async init(onChange: (user: AuthUser | null) => void): Promise<void> {
    const [auth, sdk] = await Promise.all([firebaseAuth(), import('firebase/auth')]);
    this.sdk = sdk;
    this.auth = auth;
    this.onChange = onChange;
    await new Promise<void>((resolve) => {
      sdk.onAuthStateChanged(this.auth!, (u) => {
        if (!this.creating) onChange(u ? this.toUser(u) : null);
        resolve();
      });
    });
  }

  async signUp(rawUsername: string, name: string, password: string): Promise<AuthUser> {
    const username = normalizeUsername(rawUsername);
    checkNewAccount(username, name, password);
    const { auth, sdk } = this.ready();
    this.creating = true;
    try {
      const cred = await sdk.createUserWithEmailAndPassword(auth, toEmail(username), password);
      // O nome não vai pro login, que fica aberto no servidor: espera aqui até o perfil cifrado existir.
      storage.set(pendingNameKey(cred.user.uid), name.trim().slice(0, 40));
      const user = this.toUser(cred.user);
      this.onChange?.(user);
      return user;
    } catch (e) {
      throw this.mapError(e);
    } finally {
      this.creating = false;
    }
  }

  async signIn(rawUsername: string, password: string): Promise<AuthUser> {
    const { auth, sdk } = this.ready();
    try {
      const cred = await sdk.signInWithEmailAndPassword(auth, toEmail(normalizeUsername(rawUsername)), password);
      return this.toUser(cred.user);
    } catch (e) {
      throw e instanceof AuthError ? new AuthError('Usuário ou senha incorretos.', 'wrong-credentials') : this.mapError(e);
    }
  }

  async signOut(): Promise<void> {
    const { auth, sdk } = this.ready();
    await sdk.signOut(auth);
  }

  async hideName(): Promise<void> {
    const { auth, sdk } = this.ready();
    const user = auth.currentUser;
    if (!user?.displayName) return;
    // Troca pelo @, que já é público: gravar por cima é mais garantido que pedir pra apagar.
    const username = this.toUser(user).username;
    if (user.displayName !== username) await sdk.updateProfile(user, { displayName: username });
  }

  async confirmPassword(password: string): Promise<void> {
    const { auth, sdk } = this.ready();
    const user = auth.currentUser;
    if (!user?.email) throw new AuthError('Entre na sua conta primeiro.', 'wrong-credentials');
    try {
      await sdk.reauthenticateWithCredential(user, sdk.EmailAuthProvider.credential(user.email, password));
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code === 'auth/too-many-requests') throw new AuthError('Muitas tentativas. Espera alguns minutos e tenta de novo.', 'too-many-requests');
      if (code === 'auth/network-request-failed') throw new AuthError('Sem internet agora. Conecta e tenta de novo.', 'offline');
      const mapped = this.mapError(e);
      throw mapped.code === 'wrong-credentials' ? new AuthError('Senha incorreta.', 'wrong-credentials') : mapped;
    }
  }

  async deleteUser(): Promise<void> {
    const { auth, sdk } = this.ready();
    if (auth.currentUser) await sdk.deleteUser(auth.currentUser);
  }

  private ready() {
    if (!this.auth || !this.sdk) throw new AuthError('Firebase não inicializado', 'not-configured');
    return { auth: this.auth, sdk: this.sdk };
  }

  private mapError(e: unknown): AuthError {
    const code = (e as { code?: string }).code ?? '';
    if (code === 'auth/email-already-in-use') return new AuthError('Esse usuário já existe. Se é seu (do Círculo ou do Moodômetro), toque em Entrar.', 'username-taken');
    if (code === 'auth/weak-password') return new AuthError(WEAK_PASSWORD, 'weak-password');
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return new AuthError('Usuário ou senha incorretos.', 'wrong-credentials');
    }
    return new AuthError('Não deu pra entrar agora. Tenta de novo?', 'unknown');
  }

  private toUser(u: User): AuthUser {
    const username = (u.email ?? '').split('@')[0];
    return { uid: u.uid, name: u.displayName || username || 'Você', username };
  }
}
