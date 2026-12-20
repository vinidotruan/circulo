export type Crypto = typeof import('./e2e');

/** A libsodium é grande: só baixa quando a conta precisa dela. */
export const loadCrypto = async (): Promise<Crypto> => {
  const e2e = await import('./e2e');
  await e2e.ready();
  return e2e;
};
