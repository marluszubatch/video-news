/*
 * Video News — o que aparece na TV: filtros, temas, ordem e textos de data.
 * Funciona no navegador (window.VN.noticias) e no Node (testes).
 *
 * Entram na TV:
 * - os vídeos coletados dos canais aprovados (servidor, /api/noticias),
 *   publicados nos últimos "dias" (padrão 7), e as lives no ar;
 * - os vídeos avulsos adicionados pela curadoria (não vencem).
 *
 * Ficam escondidos (e aparecem na curadoria em "Escondidos pelo filtro"):
 * - título com uma palavra bloqueada (lista geral ou do canal);
 * - duração acima do limite (padrão 180 min; 0 = sem limite). Live no ar
 *   não tem duração e nunca é barrada por isso;
 * - os que a curadoria escondeu um a um ("ocultos").
 * "Liberar mesmo assim" (liberados) vence a palavra e a duração.
 *
 * Palavras: sem ligar para maiúscula e acento, e valem para o COMEÇO de uma
 * palavra do título: "guerra" pega "guerras"; "eleic" pega "eleição" e
 * "eleições". Expressões com espaço também valem ("bolsa familia").
 *
 * Tema do vídeo: o primeiro tema (na ordem da curadoria) com uma palavra no
 * título; se nenhum, o tema padrão do canal; se não houver, fica sem tema
 * (aparece só em "Últimas", no canal e na busca).
 */
(function (raiz) {
  'use strict';

  var DIAS_PADRAO = 7;
  var MAX_DIAS = 30;
  var DURACAO_PADRAO_MIN = 180;
  var MAXIMO_NA_TELA = 60;

  /* Sugestão para a curadoria começar (botão "Usar temas sugeridos"). */
  var TEMAS_SUGERIDOS = [
    { nome: 'Política', palavras: ['política', 'politica', 'governo', 'presidente', 'congresso', 'câmara', 'senado', 'stf', 'ministro', 'eleiç', 'deputad', 'senador', 'prefeit'] },
    { nome: 'Economia', palavras: ['economia', 'dólar', 'inflação', 'juros', 'imposto', 'salário', 'aposentad', 'inss', 'bolsa', 'preço', 'gasolina'] },
    { nome: 'Saúde', palavras: ['saúde', 'sus', 'vacina', 'doença', 'hospital', 'médic', 'remédio', 'dengue'] },
    { nome: 'Mundo', palavras: ['mundo', 'eua', 'estados unidos', 'china', 'europa', 'argentina', 'israel', 'ucrânia', 'rússia', 'g20', 'onu'] },
    { nome: 'Tempo', palavras: ['previsão do tempo', 'chuva', 'calor', 'frio', 'temporal', 'clima', 'meteorolog'] },
    { nome: 'Esporte', palavras: ['futebol', 'esporte', 'copa', 'brasileirão', 'seleção', 'campeonato', 'olimpíad'] }
  ];

  function semAcento(texto) {
    var s = String(texto || '').toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return s;
  }

  /* " palavra1 palavra2 " sem acento, sem pontuação: para achar começo de palavra. */
  function normalizar(texto) {
    return ' ' + semAcento(texto).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  }

  /* Lista de palavras da curadoria, já normalizada, sem vazias nem repetidas. */
  function normalizarPalavras(lista) {
    var vistas = {};
    var saida = [];
    (Array.isArray(lista) ? lista : []).forEach(function (p) {
      var n = normalizar(p).trim();
      if (n && !vistas[n]) { vistas[n] = true; saida.push(n); }
    });
    return saida;
  }

  /* Primeira palavra (já normalizada) que aparece no texto, ou ''. */
  function palavraNoTexto(textoNormalizado, palavras) {
    for (var i = 0; i < palavras.length; i++) {
      if (textoNormalizado.indexOf(' ' + palavras[i]) >= 0) return palavras[i];
    }
    return '';
  }

  function ajustesDe(catalogo) {
    var a = (catalogo && catalogo.ajustes) || {};
    var dias = Math.floor(Number(a.dias));
    if (!dias || dias < 1) dias = DIAS_PADRAO;
    if (dias > MAX_DIAS) dias = MAX_DIAS;
    var duracao = a.duracaoMaxMin === undefined || a.duracaoMaxMin === null || a.duracaoMaxMin === ''
      ? DURACAO_PADRAO_MIN : Math.floor(Number(a.duracaoMaxMin));
    if (isNaN(duracao) || duracao < 0) duracao = DURACAO_PADRAO_MIN;
    return { dias: dias, duracaoMaxMin: duracao };
  }

  function conjunto(lista) {
    var c = {};
    (Array.isArray(lista) ? lista : []).forEach(function (x) { c[x] = true; });
    return c;
  }

  function temaPorPalavras(tituloNormalizado, temas) {
    for (var i = 0; i < temas.length; i++) {
      if (palavraNoTexto(tituloNormalizado, temas[i].palavras)) return temas[i].nome;
    }
    return '';
  }

  /*
   * Junta o catálogo (regras) e os vídeos coletados.
   * coletados: [{ youtubeId, canalId, canal, titulo, publicadoEm (segundos),
   *   duracao (segundos), aoVivo }]
   * Devolve { visiveis, escondidos }, cada item:
   *   { youtubeId, titulo, canal, canalId, quando (ms), duracao, aoVivo,
   *     tema, origem: 'canal' | 'avulso', motivo (só nos escondidos) }
   * motivo: { tipo: 'oculto' } | { tipo: 'palavra', palavra } | { tipo: 'duracao', limite }
   */
  function montar(catalogo, coletados, agoraMs) {
    catalogo = catalogo || {};
    var agora = agoraMs || Date.now();
    var ajustes = ajustesDe(catalogo);
    var desde = agora - ajustes.dias * 86400000;
    var bloqueioGeral = normalizarPalavras(catalogo.bloquear);
    var temas = (Array.isArray(catalogo.temas) ? catalogo.temas : []).filter(function (t) {
      return t && String(t.nome || '').trim();
    }).map(function (t) {
      return { nome: String(t.nome).trim(), palavras: normalizarPalavras(t.palavras) };
    });
    var canais = {};
    (Array.isArray(catalogo.canais) ? catalogo.canais : []).forEach(function (c) {
      if (c && c.canalId) {
        canais[c.canalId] = { titulo: c.titulo || '', tema: c.tema || '', bloquear: normalizarPalavras(c.bloquear) };
      }
    });
    var ocultos = conjunto(catalogo.ocultos);
    var liberados = conjunto(catalogo.liberados);
    var visiveis = [];
    var escondidos = [];
    var vistos = {};

    /* Avulsos primeiro: se o mesmo vídeo também veio de um canal, vale o avulso. */
    (Array.isArray(catalogo.videos) ? catalogo.videos : []).forEach(function (v) {
      if (!v || !v.youtubeId || vistos[v.youtubeId]) return;
      vistos[v.youtubeId] = true;
      var quando = Date.parse(v.adicionadoEm || '') || 0;
      visiveis.push({
        youtubeId: v.youtubeId,
        titulo: v.titulo || 'Vídeo sem título',
        canal: v.canal || '',
        canalId: v.canalId || '',
        quando: quando,
        duracao: 0,
        aoVivo: false,
        tema: v.tema || temaPorPalavras(normalizar(v.titulo), temas),
        origem: 'avulso'
      });
    });

    var avulsoPorId = {};
    visiveis.forEach(function (a) { avulsoPorId[a.youtubeId] = a; });

    (Array.isArray(coletados) ? coletados : []).forEach(function (v) {
      if (!v || !v.youtubeId) return;
      /* O avulso que também veio de um canal herda se está ao vivo e a duração. */
      if (avulsoPorId[v.youtubeId]) {
        avulsoPorId[v.youtubeId].aoVivo = !!v.aoVivo;
        avulsoPorId[v.youtubeId].duracao = Number(v.duracao) || 0;
        return;
      }
      if (vistos[v.youtubeId]) return;
      var canal = canais[v.canalId];
      if (!canal) return; /* canal que saiu da curadoria */
      var quando = (Number(v.publicadoEm) || 0) * 1000;
      if (!v.aoVivo && quando < desde) return; /* venceu */
      vistos[v.youtubeId] = true;
      var tituloN = normalizar(v.titulo);
      var item = {
        youtubeId: v.youtubeId,
        titulo: v.titulo || 'Vídeo sem título',
        canal: v.canal || canal.titulo,
        canalId: v.canalId,
        quando: quando,
        duracao: Number(v.duracao) || 0,
        aoVivo: !!v.aoVivo,
        tema: temaPorPalavras(tituloN, temas) || canal.tema,
        origem: 'canal'
      };
      var motivo = null;
      if (ocultos[v.youtubeId]) {
        motivo = { tipo: 'oculto' };
      } else if (!liberados[v.youtubeId]) {
        var palavra = palavraNoTexto(tituloN, bloqueioGeral) || palavraNoTexto(tituloN, canal.bloquear);
        if (palavra) motivo = { tipo: 'palavra', palavra: palavra };
        else if (!item.aoVivo && ajustes.duracaoMaxMin && item.duracao > ajustes.duracaoMaxMin * 60) {
          motivo = { tipo: 'duracao', limite: ajustes.duracaoMaxMin };
        }
      }
      if (motivo) {
        item.motivo = motivo;
        escondidos.push(item);
      } else {
        visiveis.push(item);
      }
    });

    visiveis.sort(ordemDaTela);
    escondidos.sort(ordemDaTela);
    return { visiveis: visiveis, escondidos: escondidos };
  }

  /* Lives no ar primeiro; depois, do mais novo para o mais antigo. */
  function ordemDaTela(a, b) {
    if (a.aoVivo !== b.aoVivo) return a.aoVivo ? -1 : 1;
    return b.quando - a.quando;
  }

  /* Temas que têm vídeo, na ordem da curadoria; os demais (tema padrão de
     canal ou de vídeo avulso) depois, em ordem alfabética. */
  function temasComVideo(videos, catalogo) {
    var uso = {};
    videos.forEach(function (v) { if (v.tema) uso[v.tema] = true; });
    var ordem = [];
    ((catalogo && catalogo.temas) || []).forEach(function (t) {
      var nome = String((t && t.nome) || '').trim();
      if (nome && uso[nome] && ordem.indexOf(nome) < 0) ordem.push(nome);
    });
    var resto = Object.keys(uso).filter(function (n) { return ordem.indexOf(n) < 0; })
      .sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
    return ordem.concat(resto);
  }

  function canaisComVideo(videos, canais) {
    var contagem = {};
    videos.forEach(function (v) { if (v.canalId) contagem[v.canalId] = (contagem[v.canalId] || 0) + 1; });
    return (canais || []).filter(function (c) { return contagem[c.canalId]; })
      .map(function (c) { return { canalId: c.canalId, titulo: c.titulo, logo: c.logo || '', total: contagem[c.canalId] }; })
      .sort(function (a, b) { return a.titulo.localeCompare(b.titulo, 'pt-BR'); });
  }

  /* filtro: { tipo: 'ultimas' | 'aovivo' | 'tema' | 'canal', valor } */
  function filtrar(videos, filtro) {
    if (!filtro || filtro.tipo === 'ultimas') return videos.slice();
    if (filtro.tipo === 'aovivo') return videos.filter(function (v) { return v.aoVivo; });
    if (filtro.tipo === 'tema') return videos.filter(function (v) { return v.tema === filtro.valor; });
    if (filtro.tipo === 'canal') return videos.filter(function (v) { return v.canalId === filtro.valor; });
    return videos.slice();
  }

  function palavrasDaBusca(termo) {
    return semAcento(termo).split(/\s+/).filter(Boolean);
  }

  /* Busca: título, canal e tema; todas as palavras precisam aparecer. */
  function buscar(videos, termo) {
    var ps = palavrasDaBusca(termo);
    if (!ps.length) return videos.slice();
    return videos.filter(function (v) {
      var onde = semAcento([v.titulo, v.canal, v.tema].join(' '));
      return ps.every(function (p) { return onde.indexOf(p) >= 0; });
    });
  }

  /* ---------------- Textos ---------------- */

  function dois(n) { return (n < 10 ? '0' : '') + n; }

  function inicioDoDia(ms) {
    var d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  /* "Hoje, 14h05" · "Ontem, 20h10" · "Há 3 dias" · "02/12". Hora do aparelho. */
  function dataRelativa(ms, agoraMs) {
    if (!ms) return '';
    var agora = agoraMs || Date.now();
    var d = new Date(ms);
    var hora = d.getHours() + 'h' + dois(d.getMinutes());
    var dias = Math.round((inicioDoDia(agora) - inicioDoDia(ms)) / 86400000);
    if (dias <= 0) return 'Hoje, ' + hora;
    if (dias === 1) return 'Ontem, ' + hora;
    if (dias < 7) return 'Há ' + dias + ' dias';
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1);
  }

  /* 45 → "1 min" · 750 → "12 min" · 3900 → "1h05" */
  function duracaoTexto(segundos) {
    segundos = Number(segundos) || 0;
    if (!segundos) return '';
    var min = Math.max(1, Math.round(segundos / 60));
    if (min < 60) return min + ' min';
    return Math.floor(min / 60) + 'h' + dois(min % 60);
  }

  function motivoTexto(motivo) {
    if (!motivo) return '';
    if (motivo.tipo === 'oculto') return 'Escondido por você';
    if (motivo.tipo === 'palavra') return 'Palavra bloqueada: "' + motivo.palavra + '"';
    if (motivo.tipo === 'duracao') return 'Mais longo que ' + motivo.limite + ' min';
    return '';
  }

  /* Texto de palavras digitado pela curadoria (uma por linha ou separadas
     por vírgula) → lista limpa, sem repetir. */
  function lerListaDePalavras(texto) {
    var vistas = {};
    var saida = [];
    String(texto || '').split(/[\n,;]+/).forEach(function (p) {
      var limpa = p.replace(/\s+/g, ' ').trim().slice(0, 60);
      var chave = normalizar(limpa).trim();
      if (chave && !vistas[chave]) { vistas[chave] = true; saida.push(limpa); }
    });
    return saida.slice(0, 300);
  }

  var api = {
    DIAS_PADRAO: DIAS_PADRAO,
    MAX_DIAS: MAX_DIAS,
    DURACAO_PADRAO_MIN: DURACAO_PADRAO_MIN,
    MAXIMO_NA_TELA: MAXIMO_NA_TELA,
    TEMAS_SUGERIDOS: TEMAS_SUGERIDOS,
    semAcento: semAcento,
    normalizar: normalizar,
    ajustesDe: ajustesDe,
    montar: montar,
    temasComVideo: temasComVideo,
    canaisComVideo: canaisComVideo,
    filtrar: filtrar,
    buscar: buscar,
    temTermo: function (termo) { return palavrasDaBusca(termo).length > 0; },
    dataRelativa: dataRelativa,
    duracaoTexto: duracaoTexto,
    motivoTexto: motivoTexto,
    lerListaDePalavras: lerListaDePalavras
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    raiz.VN = raiz.VN || {};
    raiz.VN.noticias = api;
  }
})(this);
