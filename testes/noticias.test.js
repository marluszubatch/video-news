// Testes das regras do que aparece na TV (app/js/noticias.js): node --test testes/
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const n = require('../app/js/noticias.js');

const AGORA = new Date(2026, 11, 14, 21, 0).getTime(); /* 14/12/2026 21h00, hora local */
const HORA = 3600;
const s = (ms) => Math.floor(ms / 1000);
const CANAL_A = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const CANAL_B = 'UCbbbbbbbbbbbbbbbbbbbbbb';

function video(id, titulo, extra) {
  return Object.assign({
    youtubeId: id, canalId: CANAL_A, canal: 'Canal A', titulo,
    publicadoEm: s(AGORA) - HORA, duracao: 600, aoVivo: false
  }, extra || {});
}

function catalogo(extra) {
  return Object.assign({
    canais: [
      { canalId: CANAL_A, titulo: 'Canal A', tema: 'Geral', bloquear: [] },
      { canalId: CANAL_B, titulo: 'Canal B', tema: '', bloquear: ['futebol'] }
    ],
    videos: [], temas: [], bloquear: [], ocultos: [], liberados: [], ajustes: {}
  }, extra || {});
}

const ids = (lista) => lista.map((v) => v.youtubeId);

test('mostra os vídeos dos canais aprovados, do mais novo para o mais antigo', () => {
  const r = n.montar(catalogo(), [
    video('aaaaaaaaaa1', 'Velho', { publicadoEm: s(AGORA) - 5 * HORA }),
    video('aaaaaaaaaa2', 'Novo', { publicadoEm: s(AGORA) - HORA })
  ], AGORA);
  assert.deepStrictEqual(ids(r.visiveis), ['aaaaaaaaaa2', 'aaaaaaaaaa1']);
  assert.strictEqual(r.escondidos.length, 0);
});

test('ignora vídeo de canal que saiu da curadoria', () => {
  const r = n.montar(catalogo(), [video('ccccccccccc', 'De outro canal', { canalId: 'UCcccccccccccccccccccccc' })], AGORA);
  assert.strictEqual(r.visiveis.length, 0);
  assert.strictEqual(r.escondidos.length, 0);
});

test('vídeos mais velhos que os dias da curadoria somem; live no ar fica', () => {
  const velho = s(AGORA) - 8 * 86400;
  const r = n.montar(catalogo(), [
    video('aaaaaaaaaa1', 'Velho', { publicadoEm: velho }),
    video('aaaaaaaaaa2', 'Live antiga no ar', { publicadoEm: velho, aoVivo: true })
  ], AGORA);
  assert.deepStrictEqual(ids(r.visiveis), ['aaaaaaaaaa2']);
  const r30 = n.montar(catalogo({ ajustes: { dias: 30 } }), [video('aaaaaaaaaa1', 'Velho', { publicadoEm: velho })], AGORA);
  assert.deepStrictEqual(ids(r30.visiveis), ['aaaaaaaaaa1']);
});

test('lives no ar vêm primeiro', () => {
  const r = n.montar(catalogo(), [
    video('aaaaaaaaaa1', 'Recente', { publicadoEm: s(AGORA) - 60 }),
    video('aaaaaaaaaa2', 'Live', { publicadoEm: s(AGORA) - 3 * HORA, aoVivo: true, duracao: 0 })
  ], AGORA);
  assert.deepStrictEqual(ids(r.visiveis), ['aaaaaaaaaa2', 'aaaaaaaaaa1']);
});

test('palavra bloqueada esconde: sem acento, sem maiúscula, começo de palavra', () => {
  const cat = catalogo({ bloquear: ['Tragédia', 'eleic', 'bolsa família'] });
  const r = n.montar(cat, [
    video('aaaaaaaaaa1', 'TRAGEDIA na estrada'),
    video('aaaaaaaaaa2', 'Resultado das eleições'),
    video('aaaaaaaaaa3', 'Novo valor do Bolsa Familia'),
    video('aaaaaaaaaa4', 'Previsão: tempo bom'),
    video('aaaaaaaaaa5', 'Bolsa de valores sobe') /* "bolsa familia" é expressão inteira */
  ], AGORA);
  assert.deepStrictEqual(ids(r.visiveis).sort(), ['aaaaaaaaaa4', 'aaaaaaaaaa5']);
  const motivos = {};
  r.escondidos.forEach((v) => { motivos[v.youtubeId] = v.motivo; });
  assert.deepStrictEqual(motivos.aaaaaaaaaa1, { tipo: 'palavra', palavra: 'tragedia' });
  assert.deepStrictEqual(motivos.aaaaaaaaaa2, { tipo: 'palavra', palavra: 'eleic' });
});

test('palavra no meio de outra não bloqueia', () => {
  const r = n.montar(catalogo({ bloquear: ['ator'] }), [video('aaaaaaaaaa1', 'Senador fala sobre o projeto')], AGORA);
  assert.strictEqual(r.visiveis.length, 1);
});

test('palavra bloqueada só de um canal não vale para os outros', () => {
  const r = n.montar(catalogo(), [
    video('bbbbbbbbbb1', 'Futebol: resultado', { canalId: CANAL_B, canal: 'Canal B' }),
    video('aaaaaaaaaa1', 'Futebol: resultado')
  ], AGORA);
  assert.deepStrictEqual(ids(r.visiveis), ['aaaaaaaaaa1']);
  assert.deepStrictEqual(ids(r.escondidos), ['bbbbbbbbbb1']);
});

test('duração acima do limite esconde, mas não a live no ar; 0 = sem limite', () => {
  const longo = video('aaaaaaaaaa1', 'Programa longo', { duracao: 4 * HORA });
  const vivo = video('aaaaaaaaaa2', 'Live', { duracao: 5 * HORA, aoVivo: true });
  const r = n.montar(catalogo(), [longo, vivo], AGORA);
  assert.deepStrictEqual(ids(r.visiveis), ['aaaaaaaaaa2']);
  assert.deepStrictEqual(r.escondidos[0].motivo, { tipo: 'duracao', limite: 180 });
  const semLimite = n.montar(catalogo({ ajustes: { duracaoMaxMin: 0 } }), [longo], AGORA);
  assert.strictEqual(semLimite.visiveis.length, 1);
});

test('"liberar mesmo assim" vence palavra e duração; "esconder" vence tudo', () => {
  const cat = catalogo({ bloquear: ['crime'], liberados: ['aaaaaaaaaa1', 'aaaaaaaaaa2'], ocultos: ['aaaaaaaaaa3'] });
  const r = n.montar(cat, [
    video('aaaaaaaaaa1', 'Crime resolvido'),
    video('aaaaaaaaaa2', 'Longo', { duracao: 9 * HORA }),
    video('aaaaaaaaaa3', 'Escondido por mim')
  ], AGORA);
  assert.deepStrictEqual(ids(r.visiveis).sort(), ['aaaaaaaaaa1', 'aaaaaaaaaa2']);
  assert.deepStrictEqual(r.escondidos[0].motivo, { tipo: 'oculto' });
});

test('tema: primeiro tema com palavra no título; senão o tema padrão do canal', () => {
  const cat = catalogo({
    temas: [
      { nome: 'Política', palavras: ['senado', 'governo'] },
      { nome: 'Economia', palavras: ['governo', 'dólar'] }
    ]
  });
  const r = n.montar(cat, [
    video('aaaaaaaaaa1', 'Governo anuncia medida', { publicadoEm: s(AGORA) - 10 }),
    video('aaaaaaaaaa2', 'Dólar cai', { publicadoEm: s(AGORA) - 20 }),
    video('aaaaaaaaaa3', 'Chuva forte', { publicadoEm: s(AGORA) - 30 }),
    video('bbbbbbbbbb1', 'Chuva forte', { canalId: CANAL_B, publicadoEm: s(AGORA) - 40 })
  ], AGORA);
  assert.deepStrictEqual(r.visiveis.map((v) => v.tema), ['Política', 'Economia', 'Geral', '']);
  assert.deepStrictEqual(n.temasComVideo(r.visiveis, cat), ['Política', 'Economia', 'Geral']);
});

test('vídeo avulso aparece sempre, não vence e ganha do mesmo vídeo vindo do canal', () => {
  const cat = catalogo({
    bloquear: ['crime'],
    videos: [{ youtubeId: 'aaaaaaaaaa1', titulo: 'Entrevista sobre crime', canal: 'X', tema: 'Entrevistas',
      adicionadoEm: new Date(AGORA - 60 * 86400000).toISOString() }]
  });
  const r = n.montar(cat, [video('aaaaaaaaaa1', 'Entrevista sobre crime', { aoVivo: true })], AGORA);
  assert.strictEqual(r.visiveis.length, 1);
  assert.strictEqual(r.visiveis[0].origem, 'avulso');
  assert.strictEqual(r.visiveis[0].aoVivo, true); /* herda do coletado */
  assert.strictEqual(r.visiveis[0].tema, 'Entrevistas');
  assert.strictEqual(r.escondidos.length, 0);
});

test('filtros da TV e canais com vídeo', () => {
  const cat = catalogo();
  const r = n.montar(cat, [
    video('aaaaaaaaaa1', 'A', { aoVivo: true }),
    video('bbbbbbbbbb1', 'B', { canalId: CANAL_B, canal: 'Canal B' })
  ], AGORA);
  assert.deepStrictEqual(ids(n.filtrar(r.visiveis, { tipo: 'aovivo' })), ['aaaaaaaaaa1']);
  assert.deepStrictEqual(ids(n.filtrar(r.visiveis, { tipo: 'canal', valor: CANAL_B })), ['bbbbbbbbbb1']);
  assert.deepStrictEqual(n.canaisComVideo(r.visiveis, cat.canais).map((c) => c.total), [1, 1]);
});

test('busca: todas as palavras, sem acento, em título, canal e tema', () => {
  const lista = [
    { titulo: 'Previsão do tempo', canal: 'Canal A', tema: 'Tempo' },
    { titulo: 'Política hoje', canal: 'Canal B', tema: 'Política' }
  ];
  assert.strictEqual(n.buscar(lista, 'PREVISAO').length, 1);
  assert.strictEqual(n.buscar(lista, 'politica canal b').length, 1);
  assert.strictEqual(n.buscar(lista, 'previsao politica').length, 0);
});

test('datas relativas e duração', () => {
  const hoje = new Date(2026, 11, 14, 14, 5).getTime();
  const ontem = new Date(2026, 11, 13, 20, 10).getTime();
  const tres = new Date(2026, 11, 11, 9, 0).getTime();
  const antigo = new Date(2026, 11, 2, 9, 0).getTime();
  assert.strictEqual(n.dataRelativa(hoje, AGORA), 'Hoje, 14h05');
  assert.strictEqual(n.dataRelativa(ontem, AGORA), 'Ontem, 20h10');
  assert.strictEqual(n.dataRelativa(tres, AGORA), 'Há 3 dias');
  assert.strictEqual(n.dataRelativa(antigo, AGORA), '02/12');
  assert.strictEqual(n.duracaoTexto(45), '1 min');
  assert.strictEqual(n.duracaoTexto(750), '13 min');
  assert.strictEqual(n.duracaoTexto(3900), '1h05');
  assert.strictEqual(n.duracaoTexto(0), '');
});

test('lista de palavras digitada: linhas e vírgulas, sem repetir nem vazias', () => {
  assert.deepStrictEqual(n.lerListaDePalavras('crime, Tragédia\n\n tragedia ;  acidente  grave '),
    ['crime', 'Tragédia', 'acidente grave']);
});

test('ajustes inválidos voltam ao padrão', () => {
  assert.deepStrictEqual(n.ajustesDe({ ajustes: { dias: 'x', duracaoMaxMin: -3 } }), { dias: 7, duracaoMaxMin: 180 });
  assert.deepStrictEqual(n.ajustesDe({ ajustes: { dias: 90, duracaoMaxMin: 0 } }), { dias: 30, duracaoMaxMin: 0 });
});
