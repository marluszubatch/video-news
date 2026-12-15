/*
 * Video News — utilidades do YouTube.
 * Extrai o ID de qualquer formato de link, monta a miniatura e busca título
 * e canal pelo oEmbed público do YouTube (não precisa de chave de API).
 * Funciona no navegador (VN.youtube) e no Node (para os testes).
 */
(function (raiz) {
  'use strict';

  var ID_VALIDO = /^[A-Za-z0-9_-]{11}$/;

  function extrairId(texto) {
    if (!texto) return null;
    texto = String(texto).trim();
    if (ID_VALIDO.test(texto)) return texto;

    var url;
    try {
      url = new URL(/^https?:\/\//i.test(texto) ? texto : 'https://' + texto);
    } catch (e) {
      return null;
    }

    var host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    var partes = url.pathname.split('/').filter(Boolean);
    var id = null;

    if (host === 'youtu.be') {
      id = partes[0];
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (partes[0] === 'watch') id = url.searchParams.get('v');
      else if (['shorts', 'embed', 'live', 'v'].indexOf(partes[0]) >= 0) id = partes[1];
    }

    return id && ID_VALIDO.test(id) ? id : null;
  }

  function miniatura(id) {
    return 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
  }

  /*
   * Endereço do vídeo no YouTube, usado SÓ como parâmetro da consulta oEmbed.
   * Fica fora da API de propósito: o Video News nunca leva ninguém ao YouTube.
   */
  function enderecoNoYoutube(id) {
    return 'https://www.youtube.com/watch?v=' + id;
  }

  /*
   * Resolve com { titulo, canal }. Em erro, o Error leva .status:
   * 401/403 = o dono bloqueou a exibição fora do YouTube (não vai tocar aqui);
   * 400/404 = vídeo removido, privado ou inexistente.
   */
  function buscarInfo(id) {
    var endereco = 'https://www.youtube.com/oembed?format=json&url=' +
      encodeURIComponent(enderecoNoYoutube(id));
    return fetch(endereco).then(function (resposta) {
      if (!resposta.ok) {
        var erro = new Error('HTTP ' + resposta.status);
        erro.status = resposta.status;
        throw erro;
      }
      return resposta.json();
    }).then(function (dados) {
      return { titulo: dados.title || '', canal: dados.author_name || '' };
    });
  }

  /*
   * Entende o que a curadoria colou para indicar um canal. Devolve
   * { tipo, valor } ou null:
   *   'handle'  → @nomedocanal (youtube.com/@nome ou só @nome)
   *   'id'      → UC... (youtube.com/channel/UC...)
   *   'usuario' → endereço antigo youtube.com/user/nome
   *   'video'   → link de um vídeo do canal (descobre o canal pelo vídeo)
   *   'custom'  → endereço antigo youtube.com/c/nome, que a API não resolve
   */
  var ID_CANAL = /^UC[A-Za-z0-9_-]{22}$/;
  var HANDLE = /^@[^\s\/?#]{3,100}$/;

  function interpretarCanal(texto) {
    if (!texto) return null;
    texto = String(texto).trim();
    if (HANDLE.test(texto)) return { tipo: 'handle', valor: texto };
    if (ID_CANAL.test(texto)) return { tipo: 'id', valor: texto };

    var url;
    try {
      url = new URL(/^https?:\/\//i.test(texto) ? texto : 'https://' + texto);
    } catch (e) {
      return null;
    }
    var host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
    if (host !== 'youtube.com' && host !== 'youtu.be') return null;

    var partes = url.pathname.split('/').filter(Boolean).map(function (p) {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });
    if (host === 'youtube.com' && partes[0]) {
      if (partes[0].charAt(0) === '@' && HANDLE.test(partes[0])) return { tipo: 'handle', valor: partes[0] };
      if (partes[0] === 'channel' && ID_CANAL.test(partes[1] || '')) return { tipo: 'id', valor: partes[1] };
      if (partes[0] === 'user' && partes[1]) return { tipo: 'usuario', valor: partes[1] };
      if (partes[0] === 'c' && partes[1]) return { tipo: 'custom', valor: partes[1] };
    }
    var video = extrairId(texto);
    return video ? { tipo: 'video', valor: video } : null;
  }

  /* "PT1H2M3S" → 3723 segundos. */
  function duracaoEmSegundos(iso) {
    var m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
    if (!m) return 0;
    return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
  }

  /*
   * Listas automáticas que o YouTube mantém para cada canal (UC + 22 caracteres):
   * UU = todos os envios, UULF = só vídeos longos (sem Shorts e sem lives),
   * UUSH = só Shorts. UULF e UUSH não estão na documentação oficial; foram
   * conferidas num canal real em 2026-12-10 (listas sem vídeo em comum).
   */
  function listasDoCanal(canalId) {
    var resto = canalId.slice(2);
    return { todos: 'UU' + resto, longos: 'UULF' + resto, shorts: 'UUSH' + resto };
  }

  var api = {
    extrairId: extrairId,
    miniatura: miniatura,
    buscarInfo: buscarInfo,
    interpretarCanal: interpretarCanal,
    duracaoEmSegundos: duracaoEmSegundos,
    listasDoCanal: listasDoCanal
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    raiz.VN = raiz.VN || {};
    raiz.VN.youtube = api;
  }
})(this);
