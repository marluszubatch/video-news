/*
 * Video News (nuvem) — Worker da Cloudflare.
 *
 * Serve o app (pasta app/, como arquivos estáticos) e a API em /api/*:
 *   contas de quem faz a curadoria (e-mail e senha), regras da curadoria,
 *   pareamento de TVs, os vídeos coletados dos canais aprovados (/api/noticias)
 *   e o acesso à YouTube Data API com a chave guardada no servidor.
 * E a coleta agendada (scheduled, ver nuvem/coleta.js e wrangler.jsonc).
 *
 * Segredos (nunca no repositório): YOUTUBE_API_KEY e CODIGO_CADASTRO,
 * gravados com "wrangler secret put" (na máquina local, em .dev.vars).
 */
import { gerarHashSenha, conferirSenha, tokenAleatorio, hashToken, textosIguais, codigoDeTv } from './senha.js';
import { coletar, MAX_DIAS } from './coleta.js';

const SESSAO_DIAS = 30;
const PAREAMENTO_MINUTOS = 10;
const MAX_CORPO = 1900000;          /* o catálogo inteiro cabe com folga (linha do D1: 2 MB) */
const MAX_VIDEOS = 5000;            /* vídeos avulsos */
const MAX_CANAIS = 100;
const DIAS_PADRAO = 7;              /* quanto tempo um vídeo coletado fica na TV */
const MAX_NOTICIAS = 3000;
const COLETA_MANUAL_SEGUNDOS = 60;  /* "Atualizar agora": no máximo uma por minuto */
const JANELA_FALHAS = 15 * 60;      /* segundos */
const MAX_FALHAS_EMAIL = 5;
const MAX_FALHAS_IP = 20;
const MAX_CODIGOS_IP = 15;          /* códigos de TV por IP a cada 10 minutos */
const COOKIE = 'vn_sessao';

/* Só estes recursos e parâmetros da YouTube Data API passam pelo servidor. */
const YOUTUBE = {
  channels: ['part', 'id', 'forHandle', 'forUsername'],
  playlistItems: ['part', 'playlistId', 'maxResults', 'pageToken'],
  videos: ['part', 'id', 'maxResults']
};

class Recusa extends Error {
  constructor(status, mensagem, extra) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

const agora = () => Math.floor(Date.now() / 1000);

function json(corpo, status = 200, cabecalhos = {}) {
  return new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cabecalhos
    }
  });
}

async function lerJson(req) {
  const texto = await req.text();
  if (texto.length > MAX_CORPO) throw new Recusa(413, 'A lista ficou grande demais para guardar.');
  try {
    const dados = JSON.parse(texto || '{}');
    if (dados && typeof dados === 'object') return dados;
  } catch (e) { /* cai no erro abaixo */ }
  throw new Recusa(400, 'Pedido inválido.');
}

function ipDe(req) {
  return req.headers.get('CF-Connecting-IP') || 'local';
}

function cookieDe(req, nome) {
  const linha = req.headers.get('Cookie') || '';
  for (const parte of linha.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nome) return v.join('=');
  }
  return '';
}

function cookieSessao(token, maxAge) {
  return COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAge;
}

/* ---------------- Tentativas que falharam ---------------- */

async function falhasRecentes(env, chave) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM tentativas WHERE chave = ? AND quando > ?')
    .bind(chave, agora() - JANELA_FALHAS).first();
  return r ? r.n : 0;
}

async function registrarFalha(env, ...chaves) {
  await env.DB.batch(chaves.map((c) => env.DB.prepare('INSERT INTO tentativas (chave, quando) VALUES (?, ?)').bind(c, agora())));
}

async function frear(env, chave, maximo) {
  if (await falhasRecentes(env, chave) >= maximo) {
    throw new Recusa(429, 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.');
  }
}

/* Limpeza oportunista do que já venceu (não precisa de tarefa agendada). */
async function limparVencidos(env) {
  const t = agora();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM tentativas WHERE quando < ?').bind(t - JANELA_FALHAS),
    env.DB.prepare('DELETE FROM sessoes WHERE expira_em < ?').bind(t),
    env.DB.prepare('DELETE FROM pareamentos WHERE expira_em < ?').bind(t)
  ]);
}

/* ---------------- Quem está pedindo ---------------- */

async function sessaoDe(req, env) {
  const token = cookieDe(req, COOKIE);
  if (!token) return null;
  const tokenHash = await hashToken(token);
  const r = await env.DB.prepare(
    'SELECT u.id AS usuario_id, u.familia_id, u.email FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id ' +
    'WHERE s.token_hash = ? AND s.expira_em > ?').bind(tokenHash, agora()).first();
  return r ? { usuarioId: r.usuario_id, familiaId: r.familia_id, email: r.email, tokenHash } : null;
}

async function tvDe(req, env) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.get('Authorization') || '');
  if (!m) return null;
  const r = await env.DB.prepare('SELECT id, familia_id, nome FROM tvs WHERE token_hash = ?')
    .bind(await hashToken(m[1])).first();
  return r ? { tvId: r.id, familiaId: r.familia_id, nome: r.nome } : null;
}

async function exigirSessao(req, env) {
  const s = await sessaoDe(req, env);
  if (!s) throw new Recusa(401, 'Sua sessão terminou. Entre de novo.');
  return s;
}

async function criarSessao(env, usuarioId) {
  const token = tokenAleatorio();
  const t = agora();
  await env.DB.prepare('INSERT INTO sessoes (token_hash, usuario_id, criada_em, expira_em) VALUES (?, ?, ?, ?)')
    .bind(await hashToken(token), usuarioId, t, t + SESSAO_DIAS * 86400).run();
  return cookieSessao(token, SESSAO_DIAS * 86400);
}

/* ---------------- Contas ---------------- */

function validarEmail(valor) {
  const email = String(valor || '').trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Recusa(400, 'Digite um e-mail válido.');
  }
  return email;
}

function validarSenhaNova(valor) {
  const senha = String(valor || '');
  if (senha.length < 8) throw new Recusa(400, 'A senha precisa ter pelo menos 8 caracteres.');
  if (senha.length > 200) throw new Recusa(400, 'A senha pode ter no máximo 200 caracteres.');
  return senha;
}

/* Formato das regras da curadoria: ver app/js/catalogo.js. */
const CATALOGO_VAZIO = JSON.stringify({
  versao: 1, canais: [], videos: [], temas: [], bloquear: [], ocultos: [], liberados: [], ajustes: {}
});

async function criarConta(req, env) {
  const corpo = await lerJson(req);
  const ip = 'ip:' + ipDe(req);
  await frear(env, ip, MAX_FALHAS_IP);
  /* Cadastro só com o código de convite de quem mantém o Video News. */
  if (!env.CODIGO_CADASTRO) throw new Recusa(403, 'O cadastro de contas novas está fechado.');
  if (!textosIguais(String(corpo.codigo || '').trim(), env.CODIGO_CADASTRO)) {
    await registrarFalha(env, ip);
    throw new Recusa(403, 'Código de convite errado.');
  }
  const email = validarEmail(corpo.email);
  const senha = validarSenhaNova(corpo.senha);
  const existe = await env.DB.prepare('SELECT 1 FROM usuarios WHERE email = ?').bind(email).first();
  if (existe) throw new Recusa(409, 'Já existe uma conta com esse e-mail. Use "Entrar".');

  const t = agora();
  const familiaId = crypto.randomUUID();
  const usuarioId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO familias (id, criada_em) VALUES (?, ?)').bind(familiaId, t),
    env.DB.prepare('INSERT INTO usuarios (id, familia_id, email, senha, criado_em) VALUES (?, ?, ?, ?, ?)')
      .bind(usuarioId, familiaId, email, await gerarHashSenha(senha), t),
    env.DB.prepare('INSERT INTO catalogos (familia_id, dados, versao, atualizado_em) VALUES (?, ?, 0, ?)')
      .bind(familiaId, CATALOGO_VAZIO, t)
  ]);
  const cookie = await criarSessao(env, usuarioId);
  return json({ usuario: { email } }, 201, { 'Set-Cookie': cookie });
}

/* Hash de uma senha qualquer: quem não existe leva o mesmo tempo que quem erra a senha. */
let hashFalso = null;

async function entrar(req, env) {
  const corpo = await lerJson(req);
  const email = String(corpo.email || '').trim().toLowerCase();
  const ip = 'ip:' + ipDe(req);
  await frear(env, ip, MAX_FALHAS_IP);
  await frear(env, 'email:' + email, MAX_FALHAS_EMAIL);
  await limparVencidos(env);

  const u = await env.DB.prepare('SELECT id, senha FROM usuarios WHERE email = ?').bind(email).first();
  if (!hashFalso) hashFalso = await gerarHashSenha(tokenAleatorio());
  const certa = await conferirSenha(String(corpo.senha || ''), u ? u.senha : hashFalso);
  if (!u || !certa) {
    await registrarFalha(env, ip, 'email:' + email);
    throw new Recusa(401, 'E-mail ou senha errados.');
  }
  await env.DB.prepare('DELETE FROM tentativas WHERE chave = ?').bind('email:' + email).run();
  return json({ usuario: { email } }, 200, { 'Set-Cookie': await criarSessao(env, u.id) });
}

async function sair(req, env) {
  const s = await sessaoDe(req, env);
  if (s) await env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(s.tokenHash).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao('', 0) });
}

async function trocarSenha(req, env) {
  const s = await exigirSessao(req, env);
  const corpo = await lerJson(req);
  /* Contador próprio: quem erra o login de fora não impede o dono, já
     logado, de trocar a senha. */
  await frear(env, 'senha:' + s.usuarioId, MAX_FALHAS_EMAIL);
  const u = await env.DB.prepare('SELECT senha FROM usuarios WHERE id = ?').bind(s.usuarioId).first();
  if (!await conferirSenha(String(corpo.atual || ''), u.senha)) {
    await registrarFalha(env, 'senha:' + s.usuarioId);
    throw new Recusa(400, 'A senha atual está errada.');
  }
  const nova = validarSenhaNova(corpo.nova);
  /* Senha nova derruba as outras sessões (outro celular, computador emprestado). */
  await env.DB.batch([
    env.DB.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').bind(await gerarHashSenha(nova), s.usuarioId),
    env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token_hash <> ?').bind(s.usuarioId, s.tokenHash)
  ]);
  return json({ ok: true });
}

/* ---------------- Catálogo ---------------- */

async function lerCatalogo(req, env, url) {
  const s = await sessaoDe(req, env);
  const tv = s ? null : await tvDe(req, env);
  if (!s && !tv) throw new Recusa(401, 'Esta TV não está mais conectada.');
  const familiaId = s ? s.familiaId : tv.familiaId;
  if (tv) await env.DB.prepare('UPDATE tvs SET ultimo_acesso = ? WHERE id = ?').bind(agora(), tv.tvId).run();

  const r = await env.DB.prepare('SELECT dados, versao FROM catalogos WHERE familia_id = ?').bind(familiaId).first();
  if (!r) return json({ versao: 0, dados: JSON.parse(CATALOGO_VAZIO) });
  /* A TV pergunta de tempos em tempos: se nada mudou, não manda a lista de novo. */
  if (url.searchParams.get('versao') === String(r.versao)) return json({ versao: r.versao, igual: true });
  return json('{"versao":' + r.versao + ',"dados":' + r.dados + '}');
}

async function gravarCatalogo(req, env) {
  const s = await exigirSessao(req, env);
  const corpo = await lerJson(req);
  const d = corpo.dados;
  const lista = (x) => (Array.isArray(x) ? x : []);
  if (!d || typeof d !== 'object' || !Array.isArray(d.videos) || !Array.isArray(d.canais || [])) {
    throw new Recusa(400, 'Lista inválida.');
  }
  if (d.videos.length > MAX_VIDEOS) throw new Recusa(413, 'A lista passou de ' + MAX_VIDEOS + ' vídeos avulsos.');
  if (lista(d.canais).length > MAX_CANAIS) throw new Recusa(413, 'O máximo é de ' + MAX_CANAIS + ' canais.');
  const texto = JSON.stringify({
    versao: 1,
    canais: lista(d.canais),
    videos: d.videos,
    temas: lista(d.temas),
    bloquear: lista(d.bloquear),
    ocultos: lista(d.ocultos),
    liberados: lista(d.liberados),
    ajustes: d.ajustes && typeof d.ajustes === 'object' && !Array.isArray(d.ajustes) ? d.ajustes : {}
  });
  if (texto.length > MAX_CORPO) throw new Recusa(413, 'A lista ficou grande demais para guardar.');

  const base = Number(corpo.versao);
  const r = await env.DB.prepare(
    'UPDATE catalogos SET dados = ?, versao = versao + 1, atualizado_em = ? WHERE familia_id = ? AND versao = ?')
    .bind(texto, agora(), s.familiaId, base).run();
  if (!r.meta.changes) {
    /* Outro aparelho gravou antes: quem chamou recarrega e refaz. */
    const atual = await env.DB.prepare('SELECT versao FROM catalogos WHERE familia_id = ?').bind(s.familiaId).first();
    throw new Recusa(409, 'A lista foi mudada em outro aparelho.', { versao: atual ? atual.versao : 0 });
  }
  return json({ versao: base + 1 });
}

/* ---------------- Notícias (vídeos coletados) ---------------- */

function familiaDoPedido(s, tv) {
  if (!s && !tv) throw new Recusa(401, 'Esta TV não está mais conectada.');
  return s ? s.familiaId : tv.familiaId;
}

/*
 * Vídeos recentes dos canais aprovados pela família. Os filtros (palavras,
 * temas, duração, escondidos) são aplicados no aparelho, por app/js/noticias.js:
 * assim uma regra nova vale na hora para tudo o que já foi coletado.
 */
async function lerNoticias(req, env, url) {
  const s = await sessaoDe(req, env);
  const tv = s ? null : await tvDe(req, env);
  const familiaId = familiaDoPedido(s, tv);

  const cat = await env.DB.prepare('SELECT dados FROM catalogos WHERE familia_id = ?').bind(familiaId).first();
  let dados = {};
  try { dados = cat ? JSON.parse(cat.dados) : {}; } catch (e) { dados = {}; }
  const canais = (Array.isArray(dados.canais) ? dados.canais : [])
    .map((c) => c && c.canalId).filter((id) => /^UC[A-Za-z0-9_-]{22}$/.test(id || ''));
  const ajustes = dados.ajustes || {};
  const dias = Math.min(MAX_DIAS, Math.max(1, Math.floor(Number(ajustes.dias)) || DIAS_PADRAO));
  const desde = agora() - dias * 86400;

  const [r, ultima] = await Promise.all([
    env.DB.prepare(
      'SELECT youtube_id, canal_id, canal_titulo, titulo, publicado_em, duracao, ao_vivo, coletado_em FROM videos_canal ' +
      "WHERE situacao = 'ok' AND canal_id IN (SELECT value FROM json_each(?)) AND (publicado_em > ? OR ao_vivo = 1) " +
      'ORDER BY publicado_em DESC LIMIT ?').bind(JSON.stringify(canais), desde, MAX_NOTICIAS).all(),
    env.DB.prepare('SELECT MAX(coletado_em) AS t FROM canais_coleta WHERE canal_id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(canais)).first()
  ]);
  /* Marca da lista: muda quando entra, sai ou muda algum vídeo. A TV manda
     a última que recebeu e, se nada mudou, não baixa a lista de novo. */
  let maior = 0;
  for (const v of r.results) if (v.coletado_em > maior) maior = v.coletado_em;
  const marca = [r.results.length, maior, r.results.length ? r.results[r.results.length - 1].youtube_id : '', dias].join('-');
  const ultimaColeta = ultima && ultima.t ? ultima.t : 0;
  if (url.searchParams.get('marca') === marca) return json({ marca, igual: true, ultimaColeta });

  return json({
    marca,
    ultimaColeta,
    videos: r.results.map((v) => ({
      youtubeId: v.youtube_id,
      canalId: v.canal_id,
      canal: v.canal_titulo,
      titulo: v.titulo,
      publicadoEm: v.publicado_em,
      duracao: v.duracao,
      aoVivo: v.ao_vivo === 1
    }))
  });
}

/* "Atualizar agora": coleta só os canais desta família. */
async function coletarAgora(req, env) {
  const s = await exigirSessao(req, env);
  const chave = 'coleta:' + s.familiaId;
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM tentativas WHERE chave = ? AND quando > ?')
    .bind(chave, agora() - COLETA_MANUAL_SEGUNDOS).first();
  if (r && r.n) throw new Recusa(429, 'Acabei de buscar. Espere um minuto para buscar de novo.');
  await registrarFalha(env, chave);
  const resumo = await coletar(env, { familiaId: s.familiaId });
  if (resumo.erro && !resumo.consultados) throw new Recusa(502, 'Não consegui buscar no YouTube: ' + resumo.erro);
  return json(resumo);
}

/* ---------------- TVs ---------------- */

async function novoCodigoTv(req, env) {
  const ip = ipDe(req);
  await limparVencidos(env);
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM pareamentos WHERE ip = ? AND criado_em > ?')
    .bind(ip, agora() - PAREAMENTO_MINUTOS * 60).first();
  if (r && r.n >= MAX_CODIGOS_IP) throw new Recusa(429, 'Muitos códigos pedidos. Espere alguns minutos.');

  const segredo = tokenAleatorio();
  const t = agora();
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const codigo = codigoDeTv();
    try {
      await env.DB.prepare('INSERT INTO pareamentos (codigo, segredo_hash, ip, criado_em, expira_em) VALUES (?, ?, ?, ?, ?)')
        .bind(codigo, await hashToken(segredo), ip, t, t + PAREAMENTO_MINUTOS * 60).run();
      return json({ codigo, segredo, expiraEmSegundos: PAREAMENTO_MINUTOS * 60 });
    } catch (e) {
      if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    }
  }
  throw new Recusa(503, 'Não consegui gerar um código. Tente de novo.');
}

/* A TV pergunta se a curadoria já digitou o código. */
async function aguardarPareamento(req, env) {
  const corpo = await lerJson(req);
  const segredoHash = await hashToken(String(corpo.segredo || ''));
  const p = await env.DB.prepare('SELECT codigo, familia_id, nome FROM pareamentos WHERE segredo_hash = ? AND expira_em > ?')
    .bind(segredoHash, agora()).first();
  if (!p) return json({ estado: 'expirado' });
  if (!p.familia_id) return json({ estado: 'aguardando' });

  const token = tokenAleatorio();
  const t = agora();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO tvs (id, familia_id, nome, token_hash, criada_em, ultimo_acesso) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), p.familia_id, p.nome, await hashToken(token), t, t),
    env.DB.prepare('DELETE FROM pareamentos WHERE codigo = ?').bind(p.codigo)
  ]);
  return json({ estado: 'pareada', token, nome: p.nome });
}

/* A curadoria digita o código que aparece na TV. */
async function parearTv(req, env) {
  const s = await exigirSessao(req, env);
  const corpo = await lerJson(req);
  await frear(env, 'parear:' + s.familiaId, 10);
  const codigo = String(corpo.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const nome = String(corpo.nome || '').trim().slice(0, 60) || 'TV';
  const r = await env.DB.prepare(
    'UPDATE pareamentos SET familia_id = ?, nome = ? WHERE codigo = ? AND familia_id IS NULL AND expira_em > ?')
    .bind(s.familiaId, nome, codigo, agora()).run();
  if (!r.meta.changes) {
    await registrarFalha(env, 'parear:' + s.familiaId);
    throw new Recusa(404, 'Código não encontrado. Confira as letras na TV; o código muda a cada ' +
      PAREAMENTO_MINUTOS + ' minutos.');
  }
  return json({ nome });
}

async function listarTvs(req, env) {
  const s = await exigirSessao(req, env);
  const r = await env.DB.prepare('SELECT id, nome, criada_em, ultimo_acesso FROM tvs WHERE familia_id = ? ORDER BY criada_em')
    .bind(s.familiaId).all();
  return json({
    tvs: r.results.map((t) => ({ id: t.id, nome: t.nome, criadaEm: t.criada_em, ultimoAcesso: t.ultimo_acesso }))
  });
}

async function desconectarTv(req, env, id) {
  const s = await exigirSessao(req, env);
  await env.DB.prepare('DELETE FROM tvs WHERE id = ? AND familia_id = ?').bind(id, s.familiaId).run();
  return json({ ok: true });
}

/* ---------------- YouTube Data API (chave só aqui) ---------------- */

async function youtube(req, env, url, recurso) {
  await exigirSessao(req, env);
  const permitidos = YOUTUBE[recurso];
  if (!permitidos) throw new Recusa(404, 'Recurso do YouTube não permitido.');
  if (!env.YOUTUBE_API_KEY) {
    throw new Recusa(503, 'O servidor ainda não tem a chave do YouTube. Configure YOUTUBE_API_KEY.');
  }
  const destino = new URL(recurso, env.YOUTUBE_BASE || 'https://www.googleapis.com/youtube/v3/');
  for (const k of permitidos) {
    const v = url.searchParams.get(k);
    if (v !== null) destino.searchParams.set(k, v.slice(0, 2000));
  }
  destino.searchParams.set('key', env.YOUTUBE_API_KEY);
  let resposta;
  try {
    resposta = await fetch(destino.toString(), { headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new Recusa(502, 'O servidor não conseguiu falar com o YouTube. Tente de novo.');
  }
  /* Repassa a resposta do YouTube (inclusive os erros, que o app traduz). */
  return json(await resposta.text(), resposta.status);
}

/* ---------------- Rotas ---------------- */

async function rotear(req, env, url) {
  const metodo = req.method;
  const caminho = url.pathname;

  /* Contra pedidos forjados por outros sites: o que muda dados exige o
     cabeçalho X-VN (que outro site não consegue mandar sem permissão) e,
     se o navegador informar a origem, ela precisa ser a deste endereço. */
  if (metodo !== 'GET') {
    const origem = req.headers.get('Origin');
    if (req.headers.get('X-VN') !== '1' || (origem && origem !== url.origin)) {
      throw new Recusa(403, 'Pedido recusado.');
    }
  }

  if (caminho === '/api/sessao' && metodo === 'GET') {
    const s = await sessaoDe(req, env);
    const tv = s ? null : await tvDe(req, env);
    return json({ modo: 'nuvem', usuario: s ? { email: s.email } : null, tv: tv ? { nome: tv.nome } : null });
  }
  if (caminho === '/api/conta' && metodo === 'POST') return criarConta(req, env);
  if (caminho === '/api/entrar' && metodo === 'POST') return entrar(req, env);
  if (caminho === '/api/sair' && metodo === 'POST') return sair(req, env);
  if (caminho === '/api/senha' && metodo === 'POST') return trocarSenha(req, env);
  if (caminho === '/api/catalogo' && metodo === 'GET') return lerCatalogo(req, env, url);
  if (caminho === '/api/catalogo' && metodo === 'PUT') return gravarCatalogo(req, env);
  if (caminho === '/api/noticias' && metodo === 'GET') return lerNoticias(req, env, url);
  if (caminho === '/api/coletar' && metodo === 'POST') return coletarAgora(req, env);
  if (caminho === '/api/tv/codigo' && metodo === 'POST') return novoCodigoTv(req, env);
  if (caminho === '/api/tv/aguardar' && metodo === 'POST') return aguardarPareamento(req, env);
  if (caminho === '/api/tvs' && metodo === 'GET') return listarTvs(req, env);
  if (caminho === '/api/tvs' && metodo === 'POST') return parearTv(req, env);
  let m = /^\/api\/tvs\/([0-9a-f-]{36})$/.exec(caminho);
  if (m && metodo === 'DELETE') return desconectarTv(req, env, m[1]);
  m = /^\/api\/youtube\/([A-Za-z]+)$/.exec(caminho);
  if (m && metodo === 'GET') return youtube(req, env, url, m[1]);
  throw new Recusa(404, 'Endereço não encontrado.');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await rotear(req, env, url);
    } catch (e) {
      if (e instanceof Recusa) return json({ erro: e.message, ...(e.extra || {}) }, e.status);
      console.error(e);
      return json({ erro: 'Erro no servidor. Tente de novo em instantes.' }, 500);
    }
  },

  /* Coleta agendada (Cron Trigger do wrangler.jsonc). */
  async scheduled(evento, env, ctx) {
    ctx.waitUntil(coletar(env).then((resumo) => {
      console.log('coleta', JSON.stringify(resumo));
    }, (e) => {
      console.error('coleta falhou', e);
    }));
  }
};
