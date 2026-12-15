// Hash de senha e tokens do servidor (nuvem/senha.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarHashSenha, conferirSenha, tokenAleatorio, hashToken, textosIguais, codigoDeTv, ITERACOES } from '../nuvem/senha.js';

test('senha certa confere, errada não', async () => {
  const guardado = await gerarHashSenha('cavalo correto bateria');
  assert.match(guardado, new RegExp('^pbkdf2-sha256\\$' + ITERACOES + '\\$'));
  assert.equal(await conferirSenha('cavalo correto bateria', guardado), true);
  assert.equal(await conferirSenha('cavalo correto Bateria', guardado), false);
  assert.equal(await conferirSenha('', guardado), false);
});

test('a mesma senha gera hashes diferentes (sal aleatório) e não aparece no hash', async () => {
  const a = await gerarHashSenha('segredo123');
  const b = await gerarHashSenha('segredo123');
  assert.notEqual(a, b);
  assert.equal(a.includes('segredo123'), false);
});

test('hash guardado estragado ou com iterações demais é recusado', async () => {
  assert.equal(await conferirSenha('x', ''), false);
  assert.equal(await conferirSenha('x', 'texto-qualquer'), false);
  assert.equal(await conferirSenha('x', 'pbkdf2-sha256$999999999$AAAA$AAAA'), false);
});

test('tokens: aleatórios, seguros para URL e com hash fixo', async () => {
  const t1 = tokenAleatorio();
  const t2 = tokenAleatorio();
  assert.notEqual(t1, t2);
  assert.match(t1, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await hashToken(t1), await hashToken(t1));
  assert.match(await hashToken(t1), /^[0-9a-f]{64}$/);
});

test('textosIguais compara exatamente', () => {
  assert.equal(textosIguais('convite', 'convite'), true);
  assert.equal(textosIguais('convite', 'Convite'), false);
  assert.equal(textosIguais('convite', 'convite '), false);
});

test('código da TV: 6 caracteres sem 0, O, 1 e I', () => {
  for (let i = 0; i < 300; i++) {
    const c = codigoDeTv();
    assert.match(c, /^[A-HJ-NP-Z2-9]{6}$/);
  }
});
