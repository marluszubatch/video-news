/*
 * Video News — conversa com o servidor (Worker da Cloudflare).
 *
 * Ao carregar, pergunta /api/sessao. Com o servidor respondendo, modo
 * 'nuvem': a curadoria entra com e-mail e senha, cada alteração das regras
 * vai para o servidor, e a TV pareada lê as regras e as notícias de lá.
 * Sem servidor (página aberta como arquivo ou num servidor qualquer), modo
 * 'local': as telas avisam que é preciso rodar "npm run local".
 *
 * Sem rede, um aparelho que já esteve conectado continua em 'nuvem' com
 * offline = true e mostra a última lista recebida.
 */
(function () {
  'use strict';

  var CHAVE_TV = 'videonews.tv.token';
  var CHAVE_MODO = 'videonews.modo';
  var CHAVE_VERSAO = 'videonews.nuvem.versao';
  var CHAVE_NOTICIAS = 'videonews.noticias';

  var estado = { modo: 'local', usuario: null, tv: null, offline: false };

  function versaoGuardada() {
    var v = localStorage.getItem(CHAVE_VERSAO);
    return v === null || v === '' || isNaN(Number(v)) ? null : Number(v);
  }

  function guardarVersao(v) {
    if (v === null) localStorage.removeItem(CHAVE_VERSAO);
    else localStorage.setItem(CHAVE_VERSAO, String(v));
  }

  /* Pedido à API. TVs antigas (Chromium 56) não mandam cookie no fetch sem
     credentials: 'same-origin'. O cabeçalho X-VN é exigido pelo servidor em
     tudo o que muda dados (proteção contra pedidos de outros sites). */
  function pedir(metodo, caminho, corpo) {
    var cabecalhos = { 'X-VN': '1' };
    var token = localStorage.getItem(CHAVE_TV);
    if (token) cabecalhos.Authorization = 'Bearer ' + token;
    var opcoes = { method: metodo, credentials: 'same-origin', headers: cabecalhos };
    if (corpo !== undefined) {
      cabecalhos['Content-Type'] = 'application/json';
      opcoes.body = JSON.stringify(corpo);
    }
    return fetch(caminho, opcoes).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) {
        if (!r.ok) {
          var e = new Error(b.erro || 'O servidor recusou o pedido (erro ' + r.status + ').');
          e.status = r.status;
          e.corpo = b;
          throw e;
        }
        return b;
      });
    }, function () {
      var e = new Error('Sem conexão com a internet. Confira a rede e tente de novo.');
      e.semRede = true;
      throw e;
    });
  }

  /* Ninguém conectado neste aparelho: a lista guardada não pertence a ninguém. */
  function esquecerTudo() {
    localStorage.removeItem(CHAVE_TV);
    localStorage.removeItem(CHAVE_NOTICIAS);
    guardarVersao(null);
    VN.catalogo.esquecer();
  }

  var pronto = fetch('/api/sessao', {
    credentials: 'same-origin',
    headers: localStorage.getItem(CHAVE_TV) ? { Authorization: 'Bearer ' + localStorage.getItem(CHAVE_TV) } : {}
  }).then(function (r) {
    var tipo = r.headers.get('Content-Type') || '';
    if (!r.ok || tipo.indexOf('application/json') < 0) return null;
    return r.json().catch(function () { return null; });
  }, function () {
    return localStorage.getItem(CHAVE_MODO) === 'nuvem' ? 'sem-rede' : null;
  }).then(function (resposta) {
    if (resposta === 'sem-rede') {
      estado.modo = 'nuvem';
      estado.offline = true;
    } else if (resposta && resposta.modo === 'nuvem') {
      estado.modo = 'nuvem';
      estado.usuario = resposta.usuario || null;
      estado.tv = resposta.tv || null;
      localStorage.setItem(CHAVE_MODO, 'nuvem');
      if (!estado.usuario && !estado.tv) esquecerTudo(); /* TV desconectada ou sessão vencida */
    } else {
      localStorage.removeItem(CHAVE_MODO);
    }
    return estado;
  });

  /* ---------------- Catálogo ---------------- */

  /* Busca a lista no servidor. Devolve true se ela mudou. */
  function carregar() {
    var v = versaoGuardada();
    return pedir('GET', '/api/catalogo' + (v !== null ? '?versao=' + v : '')).then(function (r) {
      if (r.igual) return false;
      VN.catalogo.receberDaNuvem(r.dados);
      guardarVersao(r.versao);
      return true;
    }, function (e) {
      if (e.status === 401) {
        esquecerTudo();
        e.desconectado = true;
      }
      throw e;
    });
  }

  /* ---------------- Notícias (vídeos coletados dos canais) ---------------- */

  /* Última lista recebida: { marca, ultimaColeta, videos }. */
  function noticiasGuardadas() {
    try {
      var n = JSON.parse(localStorage.getItem(CHAVE_NOTICIAS));
      if (n && Array.isArray(n.videos)) return n;
    } catch (e) { /* guardado estragado: começa de novo */ }
    return { marca: '', ultimaColeta: 0, videos: [] };
  }

  /* Busca as notícias no servidor. Devolve true se a lista mudou. */
  function carregarNoticias() {
    var atual = noticiasGuardadas();
    var caminho = '/api/noticias' + (atual.marca ? '?marca=' + encodeURIComponent(atual.marca) : '');
    return pedir('GET', caminho).then(function (r) {
      if (r.igual) {
        if (r.ultimaColeta !== atual.ultimaColeta) {
          atual.ultimaColeta = r.ultimaColeta;
          localStorage.setItem(CHAVE_NOTICIAS, JSON.stringify(atual));
        }
        return false;
      }
      var nova = { marca: r.marca, ultimaColeta: r.ultimaColeta || 0, videos: r.videos || [] };
      try {
        localStorage.setItem(CHAVE_NOTICIAS, JSON.stringify(nova));
      } catch (e) {
        /* localStorage cheio (TV antiga): guarda só os 300 mais novos */
        nova.videos = nova.videos.slice(0, 300);
        nova.marca = '';
        try { localStorage.setItem(CHAVE_NOTICIAS, JSON.stringify(nova)); } catch (e2) { /* segue sem cópia */ }
      }
      return true;
    }, function (e) {
      if (e.status === 401) {
        esquecerTudo();
        e.desconectado = true;
      }
      throw e;
    });
  }

  /* "Atualizar agora" da curadoria: o servidor consulta os canais na hora. */
  function coletarAgora() {
    return pedir('POST', '/api/coletar', {});
  }

  /* ---------------- Enviar o que a curadoria muda ---------------- */

  var enviando = false;
  var pendente = false;
  var nova = null;   /* tentativa agendada depois de falha de rede */
  var ouvintesSincronia = [];

  function avisarSincronia(situacao, texto) {
    ouvintesSincronia.forEach(function (f) { f(situacao, texto || ''); });
  }

  function enviar() {
    clearTimeout(nova);
    nova = null;
    enviando = true;
    pendente = false;
    avisarSincronia('salvando');
    var dados = JSON.parse(VN.catalogo.exportar());
    pedir('PUT', '/api/catalogo', { versao: versaoGuardada(), dados: dados }).then(function (r) {
      guardarVersao(r.versao);
      enviando = false;
      if (pendente) enviar();
      else avisarSincronia('salvo');
    }, function (e) {
      enviando = false;
      if (e.status === 409) {
        /* Outro aparelho gravou antes. A versão do servidor vale; a última
           alteração daqui se perde e a curadoria refaz. */
        pendente = false;
        carregar().then(function () {
          avisarSincronia('conflito', 'A lista foi mudada em outro aparelho. Carreguei a versão mais nova: ' +
            'confira e refaça sua última alteração.');
        }, function (e2) {
          avisarSincronia('erro', e2.message);
        });
      } else if (e.status === 401) {
        avisarSincronia('sessao', 'Sua sessão terminou: a última alteração não foi salva. Entre de novo.');
      } else {
        pendente = true;
        avisarSincronia('erro', (e.semRede ? 'Sem conexão: ' : e.message + ' ') +
          'a alteração ficou só neste aparelho. Tentando de novo…');
        nova = setTimeout(function () { if (!enviando) enviar(); }, 10000);
      }
    });
  }

  VN.catalogo.aoGravar(function () {
    if (estado.modo !== 'nuvem' || !estado.usuario) return;
    if (enviando) { pendente = true; return; }
    enviar();
  });

  window.addEventListener('beforeunload', function (ev) {
    if (enviando || pendente) {
      ev.preventDefault();
      ev.returnValue = 'A última alteração ainda não chegou ao servidor.';
      return ev.returnValue;
    }
  });

  /* ---------------- Conta da curadoria ---------------- */

  function aoEntrar(r) {
    estado.usuario = r.usuario;
    estado.tv = null;
    estado.offline = false;
    localStorage.removeItem(CHAVE_TV); /* este aparelho agora é da curadoria */
    guardarVersao(null);               /* a lista guardada pode ser de outra conta */
    return carregar().then(function () { return estado; });
  }

  function entrar(email, senha) {
    return pedir('POST', '/api/entrar', { email: email, senha: senha }).then(aoEntrar);
  }

  function criarConta(email, senha, codigo) {
    return pedir('POST', '/api/conta', { email: email, senha: senha, codigo: codigo }).then(aoEntrar);
  }

  function sair() {
    return pedir('POST', '/api/sair', {}).then(null, function () {}).then(function () {
      estado.usuario = null;
      esquecerTudo();
    });
  }

  function trocarSenha(atual, nova) {
    return pedir('POST', '/api/senha', { atual: atual, nova: nova });
  }

  /* ---------------- TVs ---------------- */

  function novoCodigoTv() {
    return pedir('POST', '/api/tv/codigo', {});
  }

  /* A TV pergunta se o código já foi digitado; pareada, guarda o token. */
  function aguardarTv(segredo) {
    return pedir('POST', '/api/tv/aguardar', { segredo: segredo }).then(function (r) {
      if (r.estado === 'pareada') {
        localStorage.setItem(CHAVE_TV, r.token);
        localStorage.setItem(CHAVE_MODO, 'nuvem');
        guardarVersao(null);
      }
      return r;
    });
  }

  function parearTv(codigo, nome) {
    return pedir('POST', '/api/tvs', { codigo: codigo, nome: nome });
  }

  function listarTvs() {
    return pedir('GET', '/api/tvs').then(function (r) { return r.tvs; });
  }

  function desconectarTv(id) {
    return pedir('DELETE', '/api/tvs/' + encodeURIComponent(id));
  }

  window.VN = window.VN || {};
  window.VN.nuvem = {
    pronto: pronto,
    modo: function () { return estado.modo; },
    estado: function () { return estado; },
    carregar: carregar,
    carregarNoticias: carregarNoticias,
    noticiasGuardadas: noticiasGuardadas,
    coletarAgora: coletarAgora,
    aoMudarSincronia: function (f) { ouvintesSincronia.push(f); },
    entrar: entrar,
    criarConta: criarConta,
    sair: sair,
    trocarSenha: trocarSenha,
    novoCodigoTv: novoCodigoTv,
    aguardarTv: aguardarTv,
    parearTv: parearTv,
    listarTvs: listarTvs,
    desconectarTv: desconectarTv
  };
})();
