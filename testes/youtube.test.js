// Testes do leitor de links do YouTube: node --test testes/
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const yt = require('../app/js/youtube.js');

const ID = 'dQw4w9WgXcQ';

test('reconhece os formatos de link do YouTube', () => {
  const links = [
    ID,
    'https://www.youtube.com/watch?v=' + ID,
    'https://youtube.com/watch?v=' + ID + '&t=42s&list=PL123',
    'youtube.com/watch?v=' + ID,
    'https://m.youtube.com/watch?v=' + ID,
    'https://music.youtube.com/watch?v=' + ID,
    'https://youtu.be/' + ID,
    'https://youtu.be/' + ID + '?si=abc&t=10',
    'https://www.youtube.com/shorts/' + ID,
    'https://www.youtube.com/embed/' + ID,
    'https://www.youtube-nocookie.com/embed/' + ID,
    'https://www.youtube.com/live/' + ID + '?feature=share',
    '  https://www.youtube.com/watch?v=' + ID + '  '
  ];
  links.forEach((link) => assert.strictEqual(yt.extrairId(link), ID, link));
});

test('recusa o que não é vídeo do YouTube', () => {
  const ruins = [
    '',
    null,
    'olá',
    'https://vimeo.com/123456789',
    'https://www.youtube.com/@canal',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/watch?v=curto',
    'https://youtube.com.golpe.com/watch?v=' + ID,
    'https://example.com/?v=' + ID
  ];
  ruins.forEach((link) => assert.strictEqual(yt.extrairId(link), null, String(link)));
});

test('monta a miniatura', () => {
  assert.strictEqual(yt.miniatura(ID), 'https://i.ytimg.com/vi/' + ID + '/hqdefault.jpg');
});

const CANAL = 'UC_x5XG1OV2P6uZZ5FSM9Ttw';

test('entende os jeitos de indicar um canal', () => {
  const casos = [
    ['@mundobita', { tipo: 'handle', valor: '@mundobita' }],
    ['https://www.youtube.com/@mundobita', { tipo: 'handle', valor: '@mundobita' }],
    ['youtube.com/@mundobita/videos', { tipo: 'handle', valor: '@mundobita' }],
    ['https://m.youtube.com/@Canal.Legal-1?si=x', { tipo: 'handle', valor: '@Canal.Legal-1' }],
    ['https://www.youtube.com/@%C3%A9canal', { tipo: 'handle', valor: '@écanal' }],
    [CANAL, { tipo: 'id', valor: CANAL }],
    ['https://www.youtube.com/channel/' + CANAL, { tipo: 'id', valor: CANAL }],
    ['https://www.youtube.com/user/GoogleDevelopers', { tipo: 'usuario', valor: 'GoogleDevelopers' }],
    ['https://www.youtube.com/c/NomeAntigo', { tipo: 'custom', valor: 'NomeAntigo' }],
    ['https://www.youtube.com/watch?v=' + ID, { tipo: 'video', valor: ID }],
    ['https://youtu.be/' + ID, { tipo: 'video', valor: ID }]
  ];
  casos.forEach(([entrada, esperado]) => assert.deepStrictEqual(yt.interpretarCanal(entrada), esperado, entrada));
});

test('recusa o que não é canal', () => {
  ['', null, 'mundobita', '@a', 'https://vimeo.com/@x', 'https://youtube.com.golpe.com/@x',
    'https://www.youtube.com/channel/curto', 'https://www.youtube.com/']
    .forEach((e) => assert.strictEqual(yt.interpretarCanal(e), null, String(e)));
});

test('converte a duração do YouTube em segundos', () => {
  assert.strictEqual(yt.duracaoEmSegundos('PT4M13S'), 253);
  assert.strictEqual(yt.duracaoEmSegundos('PT1H2M3S'), 3723);
  assert.strictEqual(yt.duracaoEmSegundos('PT45S'), 45);
  assert.strictEqual(yt.duracaoEmSegundos('P1DT1S'), 86401);
  assert.strictEqual(yt.duracaoEmSegundos('P0D'), 0);
  assert.strictEqual(yt.duracaoEmSegundos('lixo'), 0);
});

test('monta as listas automáticas do canal', () => {
  assert.deepStrictEqual(yt.listasDoCanal(CANAL), {
    todos: 'UU_x5XG1OV2P6uZZ5FSM9Ttw', longos: 'UULF_x5XG1OV2P6uZZ5FSM9Ttw', shorts: 'UUSH_x5XG1OV2P6uZZ5FSM9Ttw'
  });
});

test('não expõe link para assistir no YouTube', () => {
  assert.strictEqual(yt.linkAssistir, undefined);
});
