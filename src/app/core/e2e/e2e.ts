/**
 * Cifragem de ponta a ponta: o banco só recebe texto embaralhado, quem abre é o aparelho de cada pessoa.
 * Carregado sob demanda (a libsodium é grande). Quem guarda as chaves é o KeysService.
 *
 * Só usa construções prontas da libsodium, nada inventado:
 *   par de chaves e acordo entre duas pessoas   crypto_kx (X25519 + BLAKE2b)
 *   uma chave por assunto                       crypto_kdf (BLAKE2b)
 *   cifra do conteúdo                           XChaCha20-Poly1305 IETF, nonce sorteado a cada gravação
 *   tamanho fixo                                sodium.pad (ISO/IEC 7816-4)
 *   denúncia que não dá pra forjar              HMAC-SHA512-256 (crypto_auth) com chave por recado ("message franking")
 *   envelope pra moderação                      crypto_box_seal
 *
 * Limites conhecidos:
 *   - quem descobre a chave de uma pessoa lê também o passado dela (não há troca de chave por recado);
 *   - quem controla o banco pode devolver uma versão antiga e verdadeira do mesmo documento;
 *   - quem controla o banco pode trocar a chave pública de alguém no primeiro contato: por isso `safetyNumber`.
 *     Depois do primeiro contato a chave fica fixada, e a troca vira aviso;
 *   - quem publica o código do app consegue mudar este arquivo.
 */
import sodium from 'libsodium-wrappers';

export const VERSION = 1;

/** Assunto do texto cifrado. O número é o da subchave: nunca reaproveitar nem trocar. */
const PAIR_KINDS = { mood: 1, wants: 2, intimate: 3, facts: 4, mural: 5, reaction: 6, name: 7, photo: 8, asks: 9, face: 10, habitDay: 11, points: 12, habitAsk: 13 } as const;
const VAULT_KINDS = { profile: 1, moodPhoto: 2, blockName: 3, draft: 4, status: 5, contact: 6, invite: 7, keptPhoto: 8, habit: 9, habitWeek: 10 } as const;
export type PairKind = keyof typeof PAIR_KINDS;
export type VaultKind = keyof typeof VAULT_KINDS;

/**
 * Tamanhos possíveis antes de cifrar, em bytes. O texto é completado até o menor que couber, pra o tamanho
 * não entregar o conteúdo. Onde há dois, quem vê o banco sabe só se é pequeno ou grande: desenho curto parece texto,
 * e só o desenho comprido passa do primeiro. Mais degraus contariam mais, não menos.
 */
const SIZES: Record<PairKind | VaultKind, readonly number[]> = {
  mood: [4096, 8192],
  mural: [4096, 36_864],
  wants: [512],
  intimate: [512],
  facts: [4096],
  reaction: [128],
  name: [512],
  photo: [36_864],
  asks: [4096],
  face: [36_864],
  profile: [4096],
  moodPhoto: [512],
  blockName: [512],
  draft: [4096],
  status: [8192],
  contact: [1024],
  invite: [1024],
  keptPhoto: [36_864],
  // Aba Hábitos
  habit: [512],
  habitWeek: [4096],
  habitDay: [512],
  points: [128],
  habitAsk: [2048],
};

/** Onde o texto mora e quem escreveu. Vai amarrado à cifra: mudar de lugar ou de autor quebra a leitura. */
export interface Place {
  /** Caminho do documento no Firestore. */
  path: string;
  author: string;
}

// Sem "parameter properties" nas classes daqui: o Node roda este arquivo direto nos scripts, só tirando os tipos.
export class E2eError extends Error {
  readonly code: 'wrong-key' | 'tampered' | 'too-big' | 'bad-code' | 'bad-format' | 'not-reportable';
  constructor(code: E2eError['code']) {
    super(code);
    this.code = code;
  }
}

export const ready = (): Promise<void> => sodium.ready;

const b64 = (bytes: Uint8Array) => sodium.to_base64(bytes, sodium.base64_variants.URLSAFE_NO_PADDING);
const unb64 = (text: string) => {
  try {
    return sodium.from_base64(text, sodium.base64_variants.URLSAFE_NO_PADDING);
  } catch {
    throw new E2eError('bad-format');
  }
};
/** Lista em JSON: duas listas diferentes nunca viram o mesmo texto. */
const label = (...parts: (string | number)[]) => JSON.stringify(['circulo/e2e', VERSION, ...parts]);

// ---------- cifra com tamanho fixo ----------

function encrypt(key: Uint8Array, kid: string, kind: PairKind | VaultKind, place: Place, value: unknown): string {
  const plain = sodium.from_string(JSON.stringify(value));
  const size = SIZES[kind].find((s) => plain.length < s);
  if (!size) throw new E2eError('too-big');
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const cipher = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    sodium.pad(plain, size), label(kid, kind, place.path, place.author), null, nonce, key,
  );
  const out = new Uint8Array(nonce.length + cipher.length);
  out.set(nonce);
  out.set(cipher, nonce.length);
  return `v${VERSION}.${kid}.${b64(out)}`;
}

function decrypt<T>(key: Uint8Array, kid: string, kind: PairKind | VaultKind, place: Place, sealed: string): T {
  const [version, theirKid, body, extra] = sealed.split('.');
  if (version !== `v${VERSION}` || !theirKid || !body || extra !== undefined) throw new E2eError('bad-format');
  if (theirKid !== kid) throw new E2eError('wrong-key');
  const bytes = unb64(body);
  const size = bytes.length - sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES - sodium.crypto_aead_xchacha20poly1305_ietf_ABYTES;
  if (!SIZES[kind].includes(size)) throw new E2eError('bad-format');
  let padded: Uint8Array;
  try {
    padded = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      bytes.subarray(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES),
      label(kid, kind, place.path, place.author),
      bytes.subarray(0, sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES),
      key,
    );
  } catch {
    throw new E2eError('tampered');
  }
  return JSON.parse(sodium.to_string(sodium.unpad(padded, size))) as T;
}

// ---------- identidade e código de recuperação ----------

/** Segredos de uma conta. `root` é o único que precisa ser guardado: o resto sai dele. */
export interface Identity {
  uid: string;
  root: Uint8Array;
  publicKey: Uint8Array;
  privateKey: Uint8Array;
  vaultKey: Uint8Array;
}

function identityFrom(uid: string, root: Uint8Array): Identity {
  const seed = sodium.crypto_kdf_derive_from_key(sodium.crypto_kx_SEEDBYTES, 1, 'mm-ident', root);
  const { publicKey, privateKey } = sodium.crypto_kx_seed_keypair(seed);
  sodium.memzero(seed);
  return { uid, root, publicKey, privateKey, vaultKey: sodium.crypto_kdf_derive_from_key(32, 2, 'mm-ident', root) };
}

export const newIdentity = (uid: string): Identity => identityFrom(uid, sodium.crypto_kdf_keygen());

/** O segredo da conta em texto, pra guardar no aparelho (DeviceKeys). Nunca vai pro banco. */
export const exportRoot = (id: Identity): string => b64(id.root);
export function importRoot(uid: string, text: string): Identity {
  const root = unb64(text);
  if (root.length !== sodium.crypto_kdf_KEYBYTES) throw new E2eError('bad-format');
  return identityFrom(uid, root);
}

export const exportPublicKey = (id: Identity): string => b64(id.publicKey);
export function importPublicKey(text: string): Uint8Array {
  const key = unb64(text);
  if (key.length !== sodium.crypto_kx_PUBLICKEYBYTES) throw new E2eError('bad-format');
  return key;
}

/** Sem I, L, O e U: não confunde na hora de copiar à mão (base32 de Crockford). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_SECRET = 17; // 136 bits sorteados
const CODE_CHECK = 3; // só pra avisar de erro de digitação

const codeCheck = (secret: Uint8Array) =>
  sodium.crypto_generichash(16, label('codigo-conferencia'), secret).subarray(0, CODE_CHECK);

/** 32 letras e números em 8 grupos. É sorteado, não escolhido: ninguém chuta, nem tentando por anos. */
export function newRecoveryCode(): string {
  const secret = sodium.randombytes_buf(CODE_SECRET);
  const bytes = new Uint8Array([...secret, ...codeCheck(secret)]);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  const chars = bits.match(/.{5}/g)!.map((five) => ALPHABET[parseInt(five, 2)]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

function parseRecoveryCode(code: string): Uint8Array {
  const clean = code.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  if (clean.length !== ((CODE_SECRET + CODE_CHECK) * 8) / 5 || [...clean].some((c) => !ALPHABET.includes(c))) throw new E2eError('bad-code');
  const bits = [...clean].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  const bytes = new Uint8Array(bits.match(/.{8}/g)!.map((eight) => parseInt(eight, 2)));
  const secret = bytes.slice(0, CODE_SECRET);
  if (!sodium.memcmp(codeCheck(secret), bytes.slice(CODE_SECRET))) throw new E2eError('bad-code');
  return secret;
}

const recoveryKey = (uid: string, code: string) =>
  sodium.crypto_generichash(32, label('codigo-chave', uid), parseRecoveryCode(code));

/** Cópia da identidade trancada com o código. Pode ir pro banco: sem o código não abre. */
export function lockIdentity(id: Identity, code: string): string {
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const cipher = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(id.root, label('identidade', id.uid), null, nonce, recoveryKey(id.uid, code));
  return `v${VERSION}.${b64(new Uint8Array([...nonce, ...cipher]))}`;
}

export function unlockIdentity(uid: string, locked: string, code: string): Identity {
  const key = recoveryKey(uid, code);
  const [version, body, extra] = locked.split('.');
  if (version !== `v${VERSION}` || !body || extra !== undefined) throw new E2eError('bad-format');
  const bytes = unb64(body);
  const n = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES;
  try {
    return identityFrom(
      uid,
      sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, bytes.subarray(n), label('identidade', uid), bytes.subarray(0, n), key),
    );
  } catch {
    throw new E2eError('wrong-key');
  }
}

// ---------- só meu: nomes dos humores, nomes de bloqueados, contatos, rascunho, fotos guardadas no aparelho ----------

export const sealMine = (id: Identity, kind: VaultKind, path: string, value: unknown): string =>
  encrypt(sodium.crypto_kdf_derive_from_key(32, VAULT_KINDS[kind], 'mm-cofre', id.vaultKey), 'meu', kind, { path, author: id.uid }, value);

export const openMine = <T>(id: Identity, kind: VaultKind, path: string, sealed: string): T =>
  decrypt<T>(sodium.crypto_kdf_derive_from_key(32, VAULT_KINDS[kind], 'mm-cofre', id.vaultKey), 'meu', kind, { path, author: id.uid }, sealed);

/** Nome de documento que não conta do que se trata. Só eu chego nele de novo, porque depende da minha chave. */
export const hiddenId = (id: Identity, kind: VaultKind, name: string): string =>
  b64(sodium.crypto_generichash(16, label(kind, name), sodium.crypto_kdf_derive_from_key(32, 3, 'mm-ident', id.root)));

/**
 * O que fica no banco no lugar da foto: com isto o aparelho confere se a foto que chegou é a certa.
 * Só vai dentro do texto cifrado. Aberto, quem tivesse uma cópia da foto saberia quem mandou.
 */
export const photoHash = (photo: string): string => b64(sodium.crypto_generichash(32, label('foto', photo), null));

// ---------- convite por link ----------

/** Vai no próprio link, depois do código. Fica no pedaço do endereço que o navegador não manda pro servidor. */
export const newLinkSecret = (): string => b64(sodium.crypto_kdf_keygen());

function linkKey(secret: string): Uint8Array {
  const key = unb64(secret);
  if (key.length !== sodium.crypto_kdf_KEYBYTES) throw new E2eError('bad-format');
  return sodium.crypto_kdf_derive_from_key(32, 1, 'mm-link1', key);
}
/** Quem tem o link inteiro abre. O banco só conhece o código, então não abre. */
export const sealLink = (secret: string, place: Place, value: unknown): string => encrypt(linkKey(secret), 'link', 'invite', place, value);
export const openLink = <T>(secret: string, place: Place, sealed: string): T => decrypt<T>(linkKey(secret), 'link', 'invite', place, sealed);

// ---------- entre duas pessoas ----------

/** O que vai pro banco quando o conteúdo pode ser denunciado. */
export interface Reportable {
  sealed: string;
  /** Compromisso com o conteúdo. Não revela nada sem a chave, que está dentro de `sealed`. */
  commit: string;
}

export interface Opened<T> {
  value: T;
  /** Chave que abre o compromisso. Só sai do aparelho dentro de uma denúncia. */
  opening: string;
}

const commitTo = (opening: Uint8Array, place: Place, value: unknown) =>
  sodium.crypto_auth(label('compromisso', place.path, place.author, JSON.stringify(value)), opening);

export class Pair {
  readonly otherUid: string;
  private readonly me: Identity;
  private readonly tx: Uint8Array;
  private readonly rx: Uint8Array;
  private readonly kid: string;
  private readonly safety: string;

  constructor(me: Identity, otherUid: string, otherKey: Uint8Array) {
    if (me.uid === otherUid) throw new E2eError('bad-format');
    this.me = me;
    this.otherUid = otherUid;
    const first = me.uid < otherUid;
    const derive = first ? sodium.crypto_kx_client_session_keys : sodium.crypto_kx_server_session_keys;
    let keys: { sharedRx: Uint8Array; sharedTx: Uint8Array };
    try {
      // A libsodium recusa aqui as chaves públicas "fracas", que dariam um segredo previsível.
      keys = derive(me.publicKey, me.privateKey, otherKey);
    } catch {
      throw new E2eError('wrong-key');
    }
    this.tx = keys.sharedTx;
    this.rx = keys.sharedRx;
    const [a, b] = first ? [me.publicKey, otherKey] : [otherKey, me.publicKey];
    const [uidA, uidB] = first ? [me.uid, otherUid] : [otherUid, me.uid];
    const print = sodium.crypto_generichash(48, label('par', uidA, b64(a), uidB, b64(b)), null);
    this.kid = b64(print.subarray(0, 6));
    this.safety = Array.from({ length: 8 }, (_, i) => {
      const n = print.subarray(8 + i * 5, 13 + i * 5).reduce((sum, byte) => sum * 256 + byte, 0);
      return String(n % 100_000).padStart(5, '0');
    }).join(' ');
  }

  /** Os dois veem o mesmo número. Se for diferente, alguém trocou uma chave no caminho. */
  safetyNumber(): string {
    return this.safety;
  }

  private key(kind: PairKind, author: string): Uint8Array {
    if (author !== this.me.uid && author !== this.otherUid) throw new E2eError('bad-format');
    return sodium.crypto_kdf_derive_from_key(32, PAIR_KINDS[kind], 'mm-par-1', author === this.me.uid ? this.tx : this.rx);
  }

  seal(kind: PairKind, path: string, value: unknown): string {
    return encrypt(this.key(kind, this.me.uid), this.kid, kind, { path, author: this.me.uid }, value);
  }

  /** Abre o que a outra pessoa escreveu, ou o que eu mesmo escrevi (`author` = eu). */
  open<T>(kind: PairKind, place: Place, sealed: string): T {
    return decrypt<T>(this.key(kind, place.author), this.kid, kind, place, sealed);
  }

  sealReportable(kind: ReportableKind, path: string, value: unknown): Reportable {
    const opening = sodium.crypto_auth_keygen();
    return {
      sealed: this.seal(kind, path, { value, opening: b64(opening) }),
      commit: b64(commitTo(opening, { path, author: this.me.uid }, value)),
    };
  }

  /** Recusa conteúdo cujo compromisso não confere: seria um recado impossível de denunciar. */
  openReportable<T>(kind: ReportableKind, place: Place, msg: Reportable): Opened<T> {
    const opened = this.open<Opened<T>>(kind, place, msg.sealed);
    if (!commitMatches(opened, place, msg.commit)) throw new E2eError('not-reportable');
    return opened;
  }
}

function commitMatches(opened: Opened<unknown>, place: Place, commit: string): boolean {
  const opening = unb64(opened.opening);
  const given = unb64(commit);
  if (opening.length !== sodium.crypto_auth_KEYBYTES || given.length !== sodium.crypto_auth_BYTES) return false;
  return sodium.memcmp(commitTo(opening, place, opened.value), given);
}

// ---------- denúncia ----------

/** O que pode ser denunciado: vai com compromisso, que a moderação confere. */
export type ReportableKind = 'mood' | 'mural' | 'face';

export interface ReportContent extends Opened<unknown> {
  /** De onde veio o que foi denunciado. Sem nada anexado, `path` fica vazio. */
  place: Place;
  againstName: string;
  reason: string;
  details: string;
  /** A foto não está no banco: sai do aparelho de quem denuncia. O conteúdo denunciado traz o hash dela (`pic`). */
  photo?: string;
  /** Denúncia da pessoa: a foto de perfil que eu via, cifrada só pra nós dois, com a abertura do compromisso. */
  face?: Opened<unknown> & { place: Place };
}

/** Só a moderação abre. A chave privada dela fica fora do banco e fora do app. */
export const sealReport = (moderationKey: Uint8Array, content: ReportContent): string =>
  b64(sodium.crypto_box_seal(JSON.stringify(content), moderationKey));

/** Na moderação: abre e confere com o compromisso que as regras copiaram do recado original. */
export function openReport(moderation: { publicKey: Uint8Array; privateKey: Uint8Array }, sealed: string, commit: string, faceCommit = '') {
  let content: ReportContent;
  try {
    content = JSON.parse(sodium.to_string(sodium.crypto_box_seal_open(unb64(sealed), moderation.publicKey, moderation.privateKey))) as ReportContent;
  } catch {
    throw new E2eError('tampered');
  }
  const pic = (content.value as { pic?: unknown } | null)?.pic;
  return {
    ...content,
    authentic: commitMatches(content, content.place, commit),
    /** A foto que veio é a que estava no recado. Só prova alguma coisa junto com `authentic`. */
    photoMatches: typeof content.photo === 'string' && typeof pic === 'string' && photoHash(content.photo) === pic,
    /** A foto de perfil confere com o compromisso que as regras copiaram do perfil dela. */
    faceAuthentic: !!content.face && !!faceCommit && commitMatches(content.face, content.face.place, faceCommit),
  };
}
