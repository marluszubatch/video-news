// Testes das partes puras da coleta (nuvem/coleta.js): node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duracaoEmSegundos, canaisDosCatalogos, linhaDoVideo } from '../nuvem/coleta.js';

const CANAL = 'UCaaaaaaaaaaaaaaaaaaaaaa';

test('duração ISO 8601 em segundos', () => {
  assert.equal(duracaoEmSegundos('PT1H2M3S'), 3723);
  assert.equal(duracaoEmSegundos('PT45S'), 45);
  assert.equal(duracaoEmSegundos('P0D'), 0);
  assert.equal(duracaoEmSegundos(''), 0);
});

test('canais de todos os catálogos, sem repetir e só ids válidos', () => {
  const linhas = [
    { dados: JSON.stringify({ canais: [{ canalId: CANAL }, { canalId: 'invalido' }] }) },
    { dados: JSON.stringify({ canais: [{ canalId: CANAL }, { canalId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }] }) },
    { dados: 'json quebrado' }
  ];
  assert.deepEqual(canaisDosCatalogos(linhas), [CANAL, 'UCbbbbbbbbbbbbbbbbbbbbbb']);
});

test('vídeo comum vira linha "ok"', () => {
  const l = linhaDoVideo({
    id: 'abcdefghijk',
    snippet: { channelId: CANAL, channelTitle: 'Canal', title: 'Jornal', publishedAt: '2026-12-14T20:40:09Z', liveBroadcastContent: 'none' },
    contentDetails: { duration: 'PT58M' },
    status: { privacyStatus: 'public', embeddable: true }
  }, CANAL, 100);
  assert.equal(l.situacao, 'ok');
  assert.equal(l.aoVivo, 0);
  assert.equal(l.duracao, 3480);
  assert.equal(l.publicado, Date.parse('2026-12-14T20:40:09Z') / 1000);
});

test('live no ar: ao_vivo = 1 e vale a hora em que começou', () => {
  const l = linhaDoVideo({
    id: 'abcdefghijk',
    snippet: { channelId: CANAL, title: 'AO VIVO', publishedAt: '2026-12-10T10:00:00Z', liveBroadcastContent: 'live' },
    contentDetails: { duration: 'P0D' },
    status: { privacyStatus: 'public', embeddable: true },
    liveStreamingDetails: { actualStartTime: '2026-12-14T23:07:39Z' }
  }, CANAL, 100);
  assert.equal(l.aoVivo, 1);
  assert.equal(l.publicado, Date.parse('2026-12-14T23:07:39Z') / 1000);
});

test('live só agendada não é guardada; bloqueado e privado ficam marcados', () => {
  assert.equal(linhaDoVideo({ id: 'abcdefghijk', snippet: { liveBroadcastContent: 'upcoming' } }, CANAL, 1), null);
  const bloqueado = linhaDoVideo({ id: 'abcdefghijk', snippet: {}, status: { privacyStatus: 'public', embeddable: false } }, CANAL, 1);
  assert.equal(bloqueado.situacao, 'bloqueado');
  const privado = linhaDoVideo({ id: 'abcdefghijk', snippet: {}, status: { privacyStatus: 'private', embeddable: true } }, CANAL, 1);
  assert.equal(privado.situacao, 'bloqueado');
});
