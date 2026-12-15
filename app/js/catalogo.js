/*
 * Video News — regras da curadoria (o "catálogo").
 * Toda leitura e escrita passa por aqui. A cópia de trabalho fica no
 * localStorage do aparelho; nuvem.js ouve as gravações (aoGravar), manda
 * para o servidor e entrega a versão do servidor por receberDaNuvem.
 *
 * Formato (o mesmo do backup):
 * {
 *   versao: 1,
 *   canais:    [{ canalId, titulo, logo, tema, bloquear: [palavras], adicionadoEm }],
 *   videos:    [{ youtubeId, titulo, canal, tema, adicionadoEm }]   ← avulsos
 *   temas:     [{ nome, palavras: [...] }]       ← a ordem conta
 *   bloquear:  [palavras]                        ← valem para todos os canais
 *   ocultos:   [youtubeId]                       ← escondidos um a um
 *   liberados: [youtubeId]                       ← "liberar mesmo assim"
 *   ajustes:   { dias, duracaoMaxMin }
 * }
 * Os vídeos dos canais não ficam aqui: o servidor coleta (nuvem/coleta.js)
 * e noticias.js junta as duas coisas.
 */
(function () {
  'use strict';

  var CHAVE = 'videonews.catalogo.v1';
  var ID_CANAL = /^UC[A-Za-z0-9_-]{22}$/;
  var MAX_MARCADOS = 3000; /* ocultos e liberados: os mais antigos saem */

  /* Nomes dos filtros fixos da TV: não podem ser nome de tema. */
  var RESERVADOS = ['Últimas', 'Ao vivo', 'Canais'];

  function mesmoNome(a, b) {
    return String(a || '').trim().localeCompare(String(b || '').trim(), 'pt-BR', { sensitivity: 'base' }) === 0;
  }

  function recusarReservado(nome) {
    var r = RESERVADOS.filter(function (x) { return mesmoNome(x, nome); })[0];
    if (r) throw new Error('"' + r + '" já é um filtro fixo da TV. Escolha outro nome para o tema.');
  }

  function texto(valor, limite) {
    return String(valor || '').replace(/\s+/g, ' ').trim().slice(0, limite);
  }

  function palavras(lista) {
    return VN.noticias.lerListaDePalavras((Array.isArray(lista) ? lista : []).join('\n'));
  }

  function logoValido(url) {
    url = String(url || '');
    return /^https:\/\/[^\s"'<>]+$/.test(url) && url.length <= 500 ? url : '';
  }

  function idsValidos(lista) {
    var vistos = {};
    return (Array.isArray(lista) ? lista : []).filter(function (id) {
      if (VN.youtube.extrairId(id) !== id || vistos[id]) return false;
      vistos[id] = true;
      return true;
    }).slice(-MAX_MARCADOS);
  }

  function normalizarCanal(c) {
    if (!c || !ID_CANAL.test(c.canalId || '')) return null;
    return {
      canalId: c.canalId,
      titulo: texto(c.titulo, 200) || 'Canal sem nome',
      logo: logoValido(c.logo),
      tema: texto(c.tema, 60),
      bloquear: palavras(c.bloquear),
      adicionadoEm: c.adicionadoEm || new Date().toISOString()
    };
  }

  function normalizarVideo(v) {
    if (!v || typeof v !== 'object') return null;
    var id = VN.youtube.extrairId(v.youtubeId);
    if (!id) return null;
    return {
      youtubeId: id,
      titulo: texto(v.titulo, 300) || 'Vídeo sem título',
      canal: texto(v.canal, 200),
      tema: texto(v.tema, 60),
      adicionadoEm: v.adicionadoEm || new Date().toISOString()
    };
  }

  function normalizarTema(t) {
    var nome = texto(t && t.nome, 60);
    if (!nome) return null;
    return { nome: nome, palavras: palavras(t.palavras) };
  }

  function normalizarAjustes(a) {
    var certo = VN.noticias.ajustesDe({ ajustes: a || {} });
    return { dias: certo.dias, duracaoMaxMin: certo.duracaoMaxMin };
  }

  /* Qualquer coisa (backup, servidor, localStorage) → catálogo válido. */
  function normalizar(dados) {
    dados = dados && typeof dados === 'object' ? dados : {};
    function unicos(lista, normalizador, chave) {
      var vistos = {};
      var saida = [];
      (Array.isArray(lista) ? lista : []).forEach(function (x) {
        var n = normalizador(x);
        if (n && !vistos[chave(n)]) { vistos[chave(n)] = true; saida.push(n); }
      });
      return saida;
    }
    return {
      versao: 1,
      canais: unicos(dados.canais, normalizarCanal, function (c) { return c.canalId; }),
      videos: unicos(dados.videos, normalizarVideo, function (v) { return v.youtubeId; }),
      temas: unicos(dados.temas, normalizarTema, function (t) { return VN.noticias.semAcento(t.nome); }),
      bloquear: palavras(dados.bloquear),
      ocultos: idsValidos(dados.ocultos),
      liberados: idsValidos(dados.liberados),
      ajustes: normalizarAjustes(dados.ajustes)
    };
  }

  function ler() {
    var dados = null;
    try {
      dados = JSON.parse(localStorage.getItem(CHAVE));
    } catch (e) {
      dados = null;
    }
    return normalizar(dados);
  }

  var ouvintes = [];

  function gravar(dados) {
    localStorage.setItem(CHAVE, JSON.stringify(normalizar(dados)));
    ouvintes.forEach(function (f) { f(); });
  }

  /* nuvem.js: avisa a cada gravação da curadoria. */
  function aoGravar(funcao) {
    ouvintes.push(funcao);
  }

  /* nuvem.js: troca a cópia local pela do servidor, sem avisar os ouvintes. */
  function receberDaNuvem(dados) {
    localStorage.setItem(CHAVE, JSON.stringify(normalizar(dados)));
  }

  function esquecer() {
    localStorage.removeItem(CHAVE);
  }

  function acharCanal(dados, canalId) {
    var c = dados.canais.filter(function (x) { return x.canalId === canalId; })[0];
    if (!c) throw new Error('Esse canal não está mais na lista.');
    return c;
  }

  /* ---------------- Canais ---------------- */

  function adicionarCanal(canal, tema) {
    var dados = ler();
    if (dados.canais.some(function (c) { return c.canalId === canal.canalId; })) {
      throw new Error('O canal "' + canal.titulo + '" já está aprovado.');
    }
    var novo = normalizarCanal({ canalId: canal.canalId, titulo: canal.titulo, logo: canal.logo, tema: tema });
    if (!novo) throw new Error('Canal inválido.');
    novo.tema = grafiaDoTema(novo.tema, dados);
    dados.canais.push(novo);
    gravar(dados);
    return novo;
  }

  /* campos: { tema, bloquear: [palavras] } (os dois opcionais) */
  function atualizarCanal(canalId, campos) {
    var dados = ler();
    var c = acharCanal(dados, canalId);
    if (campos.tema !== undefined) c.tema = grafiaDoTema(texto(campos.tema, 60), dados);
    if (campos.bloquear !== undefined) c.bloquear = palavras(campos.bloquear);
    if (campos.titulo) c.titulo = texto(campos.titulo, 200);
    if (logoValido(campos.logo)) c.logo = logoValido(campos.logo);
    gravar(dados);
    return c;
  }

  function removerCanal(canalId) {
    var dados = ler();
    dados.canais = dados.canais.filter(function (c) { return c.canalId !== canalId; });
    gravar(dados);
  }

  function canais() {
    return ler().canais.sort(function (a, b) { return a.titulo.localeCompare(b.titulo, 'pt-BR'); });
  }

  /* ---------------- Temas ---------------- */

  /* Tema digitado num canal ou vídeo: usa a grafia de um tema que já existe. */
  function grafiaDoTema(nome, dados) {
    if (!nome) return '';
    recusarReservado(nome);
    var conhecidos = dados.temas.map(function (t) { return t.nome; })
      .concat(dados.canais.map(function (c) { return c.tema; }))
      .concat(dados.videos.map(function (v) { return v.tema; }));
    for (var i = 0; i < conhecidos.length; i++) {
      if (conhecidos[i] && mesmoNome(conhecidos[i], nome)) return conhecidos[i];
    }
    return nome;
  }

  function temas() {
    return ler().temas;
  }

  /* Nomes para sugerir nos campos de tema: temas, e os já usados em canais e vídeos. */
  function nomesDeTemas() {
    var dados = ler();
    var nomes = [];
    dados.temas.map(function (t) { return t.nome; })
      .concat(dados.canais.map(function (c) { return c.tema; }))
      .concat(dados.videos.map(function (v) { return v.tema; }))
      .forEach(function (n) {
        if (n && !nomes.some(function (x) { return mesmoNome(x, n); })) nomes.push(n);
      });
    return nomes;
  }

  /* indice: posição na lista, ou -1 para um tema novo (vai para o fim).
     Renomear o tema renomeia também canais e vídeos avulsos que o usavam. */
  function salvarTema(indice, nome, listaDePalavras) {
    var dados = ler();
    var limpo = texto(nome, 60);
    if (!limpo) throw new Error('Dê um nome ao tema.');
    recusarReservado(limpo);
    var repetido = dados.temas.some(function (t, i) { return i !== indice && mesmoNome(t.nome, limpo); });
    if (repetido) throw new Error('Já existe um tema "' + limpo + '".');
    var tema = { nome: limpo, palavras: palavras(listaDePalavras) };
    if (indice < 0 || indice >= dados.temas.length) {
      dados.temas.push(tema);
    } else {
      var antigo = dados.temas[indice].nome;
      dados.temas[indice] = tema;
      if (antigo !== limpo) {
        dados.canais.forEach(function (c) { if (c.tema === antigo) c.tema = limpo; });
        dados.videos.forEach(function (v) { if (v.tema === antigo) v.tema = limpo; });
      }
    }
    gravar(dados);
    return tema;
  }

  /* Excluir o tema não mexe nos canais e vídeos que têm esse tema como padrão. */
  function removerTema(indice) {
    var dados = ler();
    dados.temas.splice(indice, 1);
    gravar(dados);
  }

  /* A ordem decide qual tema vale quando o título tem palavras de dois. */
  function moverTema(indice, passo) {
    var dados = ler();
    var destino = indice + passo;
    if (destino < 0 || destino >= dados.temas.length) return;
    var t = dados.temas[indice];
    dados.temas[indice] = dados.temas[destino];
    dados.temas[destino] = t;
    gravar(dados);
  }

  /* Junta os temas sugeridos aos que já existem (não repete nem apaga). */
  function usarTemasSugeridos() {
    var dados = ler();
    var antes = dados.temas.length;
    VN.noticias.TEMAS_SUGERIDOS.forEach(function (s) {
      if (!dados.temas.some(function (t) { return mesmoNome(t.nome, s.nome); })) {
        dados.temas.push({ nome: s.nome, palavras: s.palavras.slice() });
      }
    });
    gravar(dados);
    return ler().temas.length - antes;
  }

  /* ---------------- Palavras bloqueadas e ajustes ---------------- */

  function definirBloqueio(lista) {
    var dados = ler();
    dados.bloquear = palavras(lista);
    gravar(dados);
    return ler().bloquear;
  }

  function definirAjustes(ajustes) {
    var dados = ler();
    var dias = Math.floor(Number(ajustes.dias));
    if (!dias || dias < 1 || dias > VN.noticias.MAX_DIAS) {
      throw new Error('Os dias na TV vão de 1 a ' + VN.noticias.MAX_DIAS + '.');
    }
    var duracao = Math.floor(Number(ajustes.duracaoMaxMin));
    if (isNaN(duracao) || duracao < 0 || duracao > 1440) {
      throw new Error('A duração máxima vai de 0 (sem limite) a 1440 minutos.');
    }
    dados.ajustes = { dias: dias, duracaoMaxMin: duracao };
    gravar(dados);
    return dados.ajustes;
  }

  function ajustes() {
    return ler().ajustes;
  }

  /* ---------------- Escondidos e liberados ---------------- */

  function marcar(lista, id, ligado) {
    var sem = lista.filter(function (x) { return x !== id; });
    if (ligado) sem.push(id);
    return sem;
  }

  /* Esconde um vídeo de canal (some da TV, mesmo se liberado antes). */
  function esconder(youtubeId) {
    var dados = ler();
    dados.ocultos = marcar(dados.ocultos, youtubeId, true);
    dados.liberados = marcar(dados.liberados, youtubeId, false);
    gravar(dados);
  }

  /* Desfaz o "esconder". */
  function mostrar(youtubeId) {
    var dados = ler();
    dados.ocultos = marcar(dados.ocultos, youtubeId, false);
    gravar(dados);
  }

  /* Passa por cima do filtro de palavras e de duração. */
  function liberar(youtubeId, ligado) {
    var dados = ler();
    dados.liberados = marcar(dados.liberados, youtubeId, ligado !== false);
    if (ligado !== false) dados.ocultos = marcar(dados.ocultos, youtubeId, false);
    gravar(dados);
  }

  function liberado(youtubeId) {
    return ler().liberados.indexOf(youtubeId) >= 0;
  }

  /* ---------------- Vídeos avulsos ---------------- */

  function adicionarVideo(video) {
    var novo = normalizarVideo(video);
    if (!novo) throw new Error('Link do YouTube inválido.');
    var dados = ler();
    if (dados.videos.some(function (v) { return v.youtubeId === novo.youtubeId; })) {
      throw new Error('Esse vídeo já está na lista.');
    }
    novo.tema = grafiaDoTema(novo.tema, dados);
    dados.videos.unshift(novo);
    dados.ocultos = marcar(dados.ocultos, novo.youtubeId, false);
    gravar(dados);
    return novo;
  }

  function atualizarVideo(youtubeId, campos) {
    var dados = ler();
    var v = dados.videos.filter(function (x) { return x.youtubeId === youtubeId; })[0];
    if (!v) throw new Error('Esse vídeo não está mais na lista.');
    var titulo = texto(campos.titulo, 300);
    if (!titulo) throw new Error('O título não pode ficar vazio.');
    v.titulo = titulo;
    v.tema = grafiaDoTema(texto(campos.tema, 60), dados);
    gravar(dados);
  }

  function removerVideo(youtubeId) {
    var dados = ler();
    dados.videos = dados.videos.filter(function (v) { return v.youtubeId !== youtubeId; });
    gravar(dados);
  }

  /* ---------------- Backup ---------------- */

  function exportar() {
    return JSON.stringify(ler(), null, 2);
  }

  /* Substitui tudo pelo conteúdo de um backup. Devolve o resumo. */
  function importar(conteudo) {
    var dados;
    try {
      dados = JSON.parse(conteudo);
    } catch (e) {
      throw new Error('O arquivo não é um backup do Video News.');
    }
    if (!dados || !Array.isArray(dados.canais) || !Array.isArray(dados.videos)) {
      throw new Error('O arquivo não é um backup do Video News.');
    }
    var limpo = normalizar(dados);
    gravar(limpo);
    return { canais: limpo.canais.length, videos: limpo.videos.length, temas: limpo.temas.length };
  }

  window.VN = window.VN || {};
  window.VN.catalogo = {
    CHAVE: CHAVE,
    RESERVADOS: RESERVADOS,
    ler: ler,
    aoGravar: aoGravar,
    receberDaNuvem: receberDaNuvem,
    esquecer: esquecer,
    adicionarCanal: adicionarCanal,
    atualizarCanal: atualizarCanal,
    removerCanal: removerCanal,
    canais: canais,
    temas: temas,
    nomesDeTemas: nomesDeTemas,
    salvarTema: salvarTema,
    removerTema: removerTema,
    moverTema: moverTema,
    usarTemasSugeridos: usarTemasSugeridos,
    definirBloqueio: definirBloqueio,
    definirAjustes: definirAjustes,
    ajustes: ajustes,
    esconder: esconder,
    mostrar: mostrar,
    liberar: liberar,
    liberado: liberado,
    adicionarVideo: adicionarVideo,
    atualizarVideo: atualizarVideo,
    removerVideo: removerVideo,
    exportar: exportar,
    importar: importar
  };
})();
