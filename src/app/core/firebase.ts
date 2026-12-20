import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { APP_CONFIG } from './config';
import { storage } from './storage';

/** Instâncias do Firebase criadas sob demanda (o SDK nem é baixado no modo demo). */
let app: Promise<FirebaseApp> | undefined;
let auth: Promise<Auth> | undefined;
let db: Promise<Firestore> | undefined;
let erasing: Promise<void> | undefined;
/** Só existe quando a cópia offline do banco foi mesmo apagada. Sem a marca, ainda pode ter sobra de alguém. */
const CLEAN_KEY = 'mm.limpo';

export function firebaseApp(): Promise<FirebaseApp> {
  if (!APP_CONFIG.firebase) throw new Error('APP_CONFIG.firebase não configurado');
  const cfg = APP_CONFIG.firebase;
  app ??= import('firebase/app').then(({ initializeApp }) => initializeApp(cfg));
  return app;
}

export function firebaseAuth(): Promise<Auth> {
  auth ??= Promise.all([firebaseApp(), import('firebase/auth')]).then(([a, sdk]) => {
    const release = limitSessionCheck();
    // O mesmo que getAuth(), sem a parte de login por janela (Google etc.), que o app não usa: no celular
    // ela carrega uma página do Google antes de dizer quem está logado, e o app esperava por isso ao abrir.
    const instance = sdk.initializeAuth(a, {
      persistence: [sdk.indexedDBLocalPersistence, sdk.browserLocalPersistence, sdk.browserSessionPersistence],
    });
    void instance.authStateReady().finally(release);
    instance.languageCode = 'pt-BR';
    if (APP_CONFIG.useEmulators) sdk.connectAuthEmulator(instance, `http://${APP_CONFIG.emulatorHost}:9199`, { disableWarnings: true });
    return instance;
  });
  return auth;
}

/** Quanto a abertura espera o Google confirmar a sessão salva. Menor que a abertura animada (SAFETY_MS em splash.ts). */
const SESSION_CHECK_MS = 3500;
const AUTH_HOSTS = ['identitytoolkit.googleapis.com', 'securetoken.googleapis.com'];

/**
 * Ao abrir, o Firebase confere a sessão na rede antes de dizer quem está logado, e espera até 30 s
 * (60 s no celular) se a resposta não vem: o app ficava em branco. Não há opção pra mudar esse prazo,
 * então os pedidos de login feitos durante a abertura são cancelados depois de SESSION_CHECK_MS.
 * O Firebase trata o cancelamento como falta de internet e segue com a sessão salva no aparelho.
 * Devolve a função que desfaz a troca do fetch.
 */
function limitSessionCheck(): () => void {
  const original = globalThis.fetch;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SESSION_CHECK_MS);
  const limited: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const isAuth = AUTH_HOSTS.some((host) => url.startsWith(`https://${host}/`));
    return original.call(globalThis, input, isAuth ? { ...init, signal: abort.signal } : init);
  };
  globalThis.fetch = limited;
  return () => {
    clearTimeout(timer);
    if (globalThis.fetch === limited) globalThis.fetch = original;
  };
}

/**
 * Apaga a cópia offline do banco neste aparelho. Com o app aberto em outra aba o navegador não deixa: aí quem
 * apaga é a outra aba, que também percebe a saída, ou este app na próxima abertura sem ninguém logado.
 */
export function eraseLocalFirestore(): Promise<void> {
  if (!db && storage.get(CLEAN_KEY, false)) return Promise.resolve();
  erasing ??= erase().finally(() => (erasing = undefined));
  return erasing;
}

async function erase(): Promise<void> {
  const [instance, sdk] = await Promise.all([openFirestore(), import('firebase/firestore')]);
  db = undefined;
  await sdk.terminate(instance);
  await sdk.clearIndexedDbPersistence(instance);
  storage.set(CLEAN_KEY, true);
}

export async function firestore(): Promise<Firestore> {
  // Entrar logo depois de sair: abrir no meio da limpeza travaria os dois.
  await erasing?.catch(() => {});
  return openFirestore();
}

function openFirestore(): Promise<Firestore> {
  db ??= Promise.all([firebaseApp(), import('firebase/firestore')]).then(([a, sdk]) => {
    storage.remove(CLEAN_KEY);
    // Cache persistente: o app abre com os últimos dados mesmo offline.
    const instance = sdk.initializeFirestore(a, {
      localCache: sdk.persistentLocalCache({ tabManager: sdk.persistentMultipleTabManager() }),
    });
    if (APP_CONFIG.useEmulators) sdk.connectFirestoreEmulator(instance, APP_CONFIG.emulatorHost!, 8181);
    return instance;
  });
  return db;
}
