/*
 * Video News — acha um canal do YouTube a partir do link que a curadoria colou.
 *
 * O pedido vai para /api/youtube/ e o servidor põe a chave dele (o navegador
 * nunca vê a chave). A lista de vídeos do canal não é buscada aqui: quem traz
 * os vídeos novos é a coleta do servidor (nuvem/coleta.js).
 */
(function () {
  'use strict';

  /* Traduz o erro do YouTube para uma frase que a curadoria consegue resolver. */
  function erroDaApi(status, corpo) {
    var erro = (corpo && corpo.error) || {};
    var motivos = (erro.errors || []).map(function (e) { return e.reason; })
      .concat((erro.details || []).map(function (d) { return d.reason; }));
    function tem(m) { return motivos.indexOf(m) >= 0; }
    var texto;
    if (tem('API_KEY_INVALID') || tem('keyInvalid') || tem('accessNotConfigured') || tem('SERVICE_DISABLED') ||
        tem('API_KEY_HTTP_REFERRER_BLOCKED') || tem('API_KEY_SERVICE_BLOCKED')) {
      texto = 'A chave do YouTube do servidor não está funcionando (' + (motivos[0] || 'erro ' + status) + '). ' +
        'Confira YOUTUBE_API_KEY: ela precisa ter a YouTube Data API v3 ativada e nenhuma restrição de sites.';
    } else if (tem('quotaExceeded') || tem('dailyLimitExceeded') || tem('rateLimitExceeded')) {
      texto = 'A cota diária grátis do YouTube acabou. Tente de novo amanhã.';
    } else {
      texto = 'O YouTube recusou o pedido (erro ' + status + ').';
    }
    var e = new Error(texto);
    e.status = status;
    return e;
  }

  function chamar(recurso, parametros) {
    var partes = Object.keys(parametros).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(parametros[k]);
    });
    return fetch('/api/youtube/' + recurso + '?' + partes.join('&'), { credentials: 'same-origin' }).then(function (resposta) {
      return resposta.json().catch(function () { return {}; }).then(function (corpo) {
        if (!resposta.ok) {
          if (corpo.erro) {
            var e = new Error(corpo.erro);
            e.status = resposta.status;
            throw e;
          }
          throw erroDaApi(resposta.status, corpo);
        }
        return corpo;
      });
    }, function () {
      throw new Error('Sem conexão com a internet. Confira a rede e tente de novo.');
    });
  }

  /* Resolve com { canalId, titulo, logo }. */
  function buscarCanal(entrada) {
    var alvo = VN.youtube.interpretarCanal(entrada);
    if (!alvo) {
      return Promise.reject(new Error('Não reconheci esse canal. Cole o endereço do canal, ' +
        'como https://www.youtube.com/@nomedocanal.'));
    }
    if (alvo.tipo === 'custom') {
      return Promise.reject(new Error('Esse endereço antigo (/c/...) não dá para usar. Abra o canal no ' +
        'YouTube e copie o endereço que começa com youtube.com/@.'));
    }

    var obterId;
    if (alvo.tipo === 'video') {
      obterId = chamar('videos', { part: 'snippet', id: alvo.valor }).then(function (r) {
        var item = (r.items || [])[0];
        if (!item) throw new Error('Não encontrei esse vídeo, então não descobri o canal.');
        return { id: item.snippet.channelId };
      });
    } else if (alvo.tipo === 'handle') {
      obterId = Promise.resolve({ forHandle: alvo.valor });
    } else if (alvo.tipo === 'usuario') {
      obterId = Promise.resolve({ forUsername: alvo.valor });
    } else {
      obterId = Promise.resolve({ id: alvo.valor });
    }

    return obterId.then(function (filtro) {
      var parametros = { part: 'snippet' };
      Object.keys(filtro).forEach(function (k) { parametros[k] = filtro[k]; });
      return chamar('channels', parametros);
    }).then(function (r) {
      var item = (r.items || [])[0];
      if (!item) throw new Error('Canal não encontrado. Confira o endereço.');
      var miniaturas = item.snippet.thumbnails || {};
      return {
        canalId: item.id,
        titulo: item.snippet.title || 'Canal sem nome',
        /* logo do canal: a de 240px fica nítida na TV */
        logo: (miniaturas.medium || miniaturas.high || miniaturas.default || {}).url || ''
      };
    });
  }

  window.VN = window.VN || {};
  window.VN.canal = { buscarCanal: buscarCanal };
})();
