import { Capacitor, registerPlugin } from '@capacitor/core';
import { storage } from '../storage';

/**
 * Onde o segredo da conta fica neste aparelho.
 *   Android e iPhone: no cofre do sistema (Keystore e Keychain), só neste aparelho e fora do backup.
 *     Pontes: DeviceKeysPlugin.java e DeviceKeysPlugin.swift.
 *   Site: no armazenamento do navegador, o mesmo lugar onde o Firebase guarda o login. É mais fraco, e o
 *     app avisa: quem roda código nesta página alcança a chave, não importa o jeito de guardar.
 */
interface NativeKeys {
  get(options: { name: string }): Promise<{ value?: string | null }>;
  set(options: { name: string; value: string }): Promise<void>;
  remove(options: { name: string }): Promise<void>;
}

const native = registerPlugin<NativeKeys>('DeviceKeys');
const inApp = () => Capacitor.getPlatform() !== 'web';
const name = (uid: string) => `mm.chave.${uid}`;

export const deviceKeys = {
  get: async (uid: string): Promise<string | null> =>
    (inApp() ? (await native.get({ name: name(uid) })).value : storage.get<string | null>(name(uid), null)) || null,
  async set(uid: string, root: string): Promise<void> {
    if (inApp()) return native.set({ name: name(uid), value: root });
    storage.set(name(uid), root);
    // Navegação privada pode recusar em silêncio: melhor avisar agora do que pedir o código a cada visita.
    if (storage.get(name(uid), null) !== root) throw new Error('Este navegador não deixa guardar a chave. Tenta fora da janela anônima?');
  },
  remove: async (uid: string): Promise<void> => (inApp() ? native.remove({ name: name(uid) }) : storage.remove(name(uid))),
};
