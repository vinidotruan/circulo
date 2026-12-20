// @vitest-environment node
// No jsdom, TextEncoder devolve um Uint8Array de outro contexto e a libsodium recusa. Em navegador real funciona.
import sodium from 'libsodium-wrappers';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  E2eError, exportPublicKey, importPublicKey, lockIdentity, newIdentity, newRecoveryCode, openMine, openReport, Pair, photoHash, ready, sealMine, sealReport,
  unlockIdentity, type Identity,
} from './e2e';

const PATH = 'connections/alice_bob/mural/1';
let alice: Identity, bob: Identity, carol: Identity, ab: Pair, ba: Pair, cb: Pair;
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof E2eError ? e.code : String(e);
  }
  return 'abriu';
};

beforeAll(async () => {
  await ready();
  [alice, bob, carol] = ['alice', 'bob', 'carol'].map(newIdentity);
  ab = new Pair(alice, 'bob', bob.publicKey);
  ba = new Pair(bob, 'alice', alice.publicKey);
  cb = new Pair(carol, 'bob', bob.publicKey);
});

describe('entre duas pessoas', () => {
  it('a outra pessoa abre, e quem escreveu também', () => {
    const value = { text: 'Saudade 💜 çãé', emoji: '🥰' };
    const sealed = ab.seal('mural', PATH, value);
    expect(sealed).not.toContain('Saudade');
    expect(ba.open('mural', { path: PATH, author: 'alice' }, sealed)).toEqual(value);
    expect(ab.open('mural', { path: PATH, author: 'alice' }, sealed)).toEqual(value);
  });

  it('terceiro não abre, nem fingindo ser do par', () => {
    const sealed = ab.seal('intimate', PATH, { sexo: 73 });
    expect(code(() => cb.open('intimate', { path: PATH, author: 'carol' }, sealed))).toBe('wrong-key');
    const fake = new Pair({ ...carol, uid: 'alice' }, 'bob', bob.publicKey);
    expect(code(() => fake.open('intimate', { path: PATH, author: 'alice' }, sealed))).toBe('wrong-key');
    // Mesmo trocando o número da chave pra passar da primeira checagem.
    const kid = fake.seal('intimate', PATH, 1).split('.')[1];
    const forged = sealed.replace(sealed.split('.')[1], kid);
    expect(code(() => fake.open('intimate', { path: PATH, author: 'alice' }, forged))).toBe('tampered');
  });

  it('não abre em outro lugar, com outro autor, em outro assunto nem com um byte mudado', () => {
    const sealed = ab.seal('wants', PATH, { carinho: 90 });
    expect(code(() => ba.open('wants', { path: PATH + '2', author: 'alice' }, sealed))).toBe('tampered');
    expect(code(() => ba.open('wants', { path: PATH, author: 'bob' }, sealed))).toBe('tampered');
    expect(code(() => ba.open('intimate', { path: PATH, author: 'alice' }, sealed))).toBe('tampered');
    const i = sealed.length - 40;
    const broken = sealed.slice(0, i) + (sealed[i] === 'A' ? 'B' : 'A') + sealed.slice(i + 1);
    expect(code(() => ba.open('wants', { path: PATH, author: 'alice' }, broken))).toBe('tampered');
    for (const bad of ['', 'oi', 'v1.x', 'v2.a.b', 'v1.' + sealed.split('.')[1] + '.!!!', sealed + '.x']) {
      expect(code(() => ba.open('wants', { path: PATH, author: 'alice' }, bad))).toBe('bad-format');
    }
  });

  it('o mesmo texto nunca sai igual, e o tamanho não entrega o conteúdo', () => {
    const size = (v: unknown) => ab.seal('intimate', PATH, v).length;
    expect(ab.seal('intimate', PATH, { sexo: 1 })).not.toBe(ab.seal('intimate', PATH, { sexo: 1 }));
    expect(size({ sexo: 1 })).toBe(size({ sexo: 100, intensidade: 100 }));
    expect(ab.seal('mood', PATH, { mood: 'alegre' }).length).toBe(ab.seal('mood', PATH, { mood: 'irritado', note: 'x'.repeat(280) }).length);
  });

  it('cabe o maior conteúdo que o app aceita hoje, e recusa acima disso', () => {
    const photo = 'data:image/jpeg;base64,' + 'A'.repeat(32_000 - 23);
    expect(ba.open('photo', { path: PATH, author: 'alice' }, ab.seal('photo', PATH, { photo }))).toEqual({ photo });
    const big = { text: '💜'.repeat(140), emoji: '👩‍❤️‍💋‍👨', pic: photoHash(photo) };
    const msg = ab.sealReportable('mural', PATH, big);
    expect(ba.openReportable('mural', { path: PATH, author: 'alice' }, msg).value).toEqual(big);
    const facts = Object.fromEntries(['cor', 'serie', 'filme', 'musica', 'comida', 'doce', 'tamanho', 'presente'].map((k) => [k, '漢'.repeat(80)]));
    expect(ba.open('facts', { path: PATH, author: 'alice' }, ab.seal('facts', PATH, facts))).toEqual(facts);
    expect(code(() => ab.seal('wants', PATH, 'x'.repeat(600)))).toBe('too-big');
  });

  it('o número de segurança é igual nos dois, e muda se alguém trocar a chave', () => {
    expect(ab.safetyNumber()).toBe(ba.safetyNumber());
    expect(ab.safetyNumber()).toMatch(/^(\d{5} ){7}\d{5}$/);
    expect(new Pair(alice, 'bob', carol.publicKey).safetyNumber()).not.toBe(ba.safetyNumber());
  });

  it('recusa chave pública fraca ou de tamanho errado', () => {
    expect(code(() => new Pair(alice, 'bob', new Uint8Array(32)))).toBe('wrong-key');
    expect(code(() => importPublicKey('AAAA'))).toBe('bad-format');
    expect(importPublicKey(exportPublicKey(bob))).toEqual(bob.publicKey);
  });
});

describe('código de recuperação', () => {
  it('aparelho novo com o código volta a ler tudo', () => {
    const recovery = newRecoveryCode();
    expect(recovery).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    const locked = lockIdentity(alice, recovery);
    const again = unlockIdentity('alice', locked, ' ' + recovery.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l'));
    expect(again).toEqual(alice);
    const fromBob = ba.seal('mural', PATH, 'oi');
    expect(new Pair(again, 'bob', bob.publicKey).open('mural', { path: PATH, author: 'bob' }, fromBob)).toBe('oi');
  });

  it('código errado, de outra pessoa ou com erro de digitação não abre', () => {
    const recovery = newRecoveryCode();
    const locked = lockIdentity(alice, recovery);
    expect(code(() => unlockIdentity('alice', locked, newRecoveryCode()))).toBe('wrong-key');
    expect(code(() => unlockIdentity('bob', locked, recovery))).toBe('wrong-key');
    const typo = (recovery[0] === 'A' ? 'B' : 'A') + recovery.slice(1);
    expect(code(() => unlockIdentity('alice', locked, typo))).toBe('bad-code');
    expect(code(() => unlockIdentity('alice', locked, 'curto'))).toBe('bad-code');
  });
});

describe('só meu', () => {
  it('abre comigo e com mais ninguém', () => {
    const path = 'users/alice';
    const sealed = sealMine(alice, 'profile', path, { choroso: 'APELIDO' });
    expect(openMine(alice, 'profile', path, sealed)).toEqual({ choroso: 'APELIDO' });
    expect(code(() => openMine({ ...bob, uid: 'alice' }, 'profile', path, sealed))).toBe('tampered');
    expect(code(() => openMine(alice, 'draft', path, sealed))).toBe('tampered');
  });
});

describe('denúncia', () => {
  const place = { path: PATH, author: 'alice' };
  it('a moderação lê e confirma que o recado é verdadeiro', () => {
    const moderation = sodium.crypto_box_keypair();
    const msg = ab.sealReportable('mural', PATH, { text: 'AMEAÇA' });
    const opened = ba.openReportable('mural', place, msg);
    const report = sealReport(moderation.publicKey, { ...opened, place, againstName: 'Lucas', reason: 'outro', details: 'me ameaçou' });
    expect(openReport(moderation, report, msg.commit)).toMatchObject({ value: { text: 'AMEAÇA' }, againstName: 'Lucas', reason: 'outro', details: 'me ameaçou', authentic: true });
    expect(code(() => openReport(sodium.crypto_box_keypair(), report, msg.commit))).toBe('tampered');
  });

  it('quem denuncia não consegue inventar o texto', () => {
    const moderation = sodium.crypto_box_keypair();
    const msg = ab.sealReportable('mural', PATH, { text: 'bom dia' });
    const opened = ba.openReportable('mural', place, msg);
    const lie = sealReport(moderation.publicKey, { ...opened, value: { text: 'AMEAÇA INVENTADA' }, place, againstName: 'Lucas', reason: 'outro', details: '' });
    expect(openReport(moderation, lie, msg.commit).authentic).toBe(false);
  });

  it('a foto da denúncia confere só se for a do recado', () => {
    const moderation = sodium.crypto_box_keypair();
    const photo = 'data:image/jpeg;base64,AAAA';
    const msg = ab.sealReportable('mural', PATH, { text: '', pic: photoHash(photo) });
    const opened = ba.openReportable('mural', place, msg);
    const about = { ...opened, place, againstName: 'Lucas', reason: 'outro', details: '' };
    expect(openReport(moderation, sealReport(moderation.publicKey, { ...about, photo }), msg.commit)).toMatchObject({ authentic: true, photoMatches: true });
    expect(openReport(moderation, sealReport(moderation.publicKey, { ...about, photo: `${photo}BBBB` }), msg.commit)).toMatchObject({ authentic: true, photoMatches: false });
  });

  it('quem escreve não consegue mandar um recado impossível de denunciar', () => {
    const good = ab.sealReportable('mural', PATH, { text: 'AMEAÇA' });
    const other = ab.sealReportable('mural', PATH, { text: 'bom dia' });
    expect(code(() => ba.openReportable('mural', place, { sealed: good.sealed, commit: other.commit }))).toBe('not-reportable');
  });
});
