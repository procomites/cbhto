/* ==========================================================================
   CBHTO: página Indicadores das bacias (indicadores.html)
   Lê os arquivos estáticos de assets/dados/indicadores/, gerados pelo
   exportador do painel (app/lib/exportar-estatico.js, "npm run exportar").
   Endereços: indicadores.html?c=<sigla> abre o comitê; #m=<ibge> abre a ficha do município.
   ========================================================================== */
(function () {
  'use strict';
  const RAIZ = document.getElementById('indicadores');
  if (!RAIZ) return;

  const DADOS = 'assets/dados/indicadores/';
  const COMITE_PADRAO = 'cbhrcc';

  const state = {
    comites: [],
    estado: null,
    meta: null,
    mapa: null,
    municipios: [],
    catalogo: null,
    statusCores: null,
    selectedComiteId: COMITE_PADRAO,
    selectedComiteDetail: null,
    mapMode: 'cbh',
    mapaComite: null,
    vista: 'geral'
  };
  const cacheComites = new Map();

  const $ = sel => RAIZ.querySelector(sel);
  const $$ = sel => [...RAIZ.querySelectorAll(sel)];

  const esc = s =>
    String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Marcador de dado ausente (norma tabular do IBGE adaptada)
  const ND = 'n/d';
  const ND_HTML = '<span title="Dado não disponível">n/d</span>';

  const temValor = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const nf = (v, dec = 2) =>
    !temValor(v) ? ND : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const ni = v => (!temValor(v) ? ND : Math.round(Number(v)).toLocaleString('pt-BR'));
  const brl = (v, dec = 0) =>
    !temValor(v) ? ND : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  // Valor formatado com unidade; sem valor, só "n/d" (sem unidade nem parênteses)
  const comUnidade = (v, fmt, sufixo) => (temValor(v) ? fmt(v) + sufixo : ND);
  const emParenteses = (v, fmt) => (temValor(v) ? ` (${fmt(v)})` : '');
  const ordinal = v => (temValor(v) ? `${v}º` : ND);
  const f1 = v => nf(v, 1);
  const f2 = v => nf(v, 2);

  const NIVEIS = [
    { min: 80, cor: '#104a12', nome: 'Muito alto' },
    { min: 60, cor: '#43a047', nome: 'Alto' },
    { min: 50, cor: '#d4a100', nome: 'Médio' },
    { min: 40, cor: '#f57c00', nome: 'Baixo' },
    { min: -1, cor: '#d32f2f', nome: 'Muito baixo' }
  ];
  const NIVEIS_IDHM = [
    { min: 0.8, cor: '#104a12', nome: 'Muito alto (≥ 0,80)' },
    { min: 0.7, cor: '#43a047', nome: 'Alto (0,70–0,79)' },
    { min: 0.6, cor: '#d4a100', nome: 'Médio (0,60–0,69)' },
    { min: 0.5, cor: '#f57c00', nome: 'Baixo (0,50–0,59)' },
    { min: -1, cor: '#d32f2f', nome: 'Muito baixo (< 0,50)' }
  ];
  const NIVEIS_PIB = [
    { min: 60000, cor: '#0c4a6e', nome: '≥ R$ 60 mil' },
    { min: 40000, cor: '#0284c7', nome: 'R$ 40–60 mil' },
    { min: 25000, cor: '#38bdf8', nome: 'R$ 25–40 mil' },
    { min: 15000, cor: '#7dd3fc', nome: 'R$ 15–25 mil' },
    { min: -1, cor: '#bae6fd', nome: '< R$ 15 mil' }
  ];
  const SEM_DADO_COR = '#cbd5e1';
  const SEM_COMITE_COR = '#dce3ec';
  const STATUS_SEM_DADO = { nome: 'Sem dado', cor: '#94a3b8' };

  const corPor = niveis => v =>
    v === null || v === undefined || !Number.isFinite(v) ? SEM_DADO_COR : (niveis.find(n => v >= n.min) || niveis[niveis.length - 1]).cor;
  const nivelCor = corPor(NIVEIS);
  const idhmCor = corPor(NIVEIS_IDHM);
  const pibCor = corPor(NIVEIS_PIB);

  function sumSanAmbPc(ex) {
    if (!ex) return null;
    if (ex.despesa_saneamento_pc == null && ex.despesa_gestao_ambiental_pc == null) return null;
    return (ex.despesa_saneamento_pc || 0) + (ex.despesa_gestao_ambiental_pc || 0);
  }
  // Despesa por habitante com a unidade em destaque; sem valor, só "n/d"
  const porHab = v => (temValor(v) ? `${brl(v, 2)}<span class="ind-unidade">/hab</span>` : ND_HTML);
  const corOds = n => ((state.estado && state.estado.ods_medias[n - 1]) || {}).cor || '#334155';

  /* ---------- avisos e dica do mapa ---------- */
  function mostrarErro(msg) {
    const el = $('#ind-erro');
    el.textContent = msg;
    el.hidden = false;
  }
  const dica = $('#ind-dica');
  function mostrarDica(e, html) {
    dica.innerHTML = html;
    dica.classList.add('ind-dica-on');
    const r = dica.getBoundingClientRect();
    let x = e.clientX + 14;
    let y = e.clientY - r.height - 12;
    if (x + r.width > window.innerWidth - 10) x = e.clientX - r.width - 14;
    if (y < 10) y = e.clientY + 18;
    dica.style.left = x + 'px';
    dica.style.top = y + 'px';
  }
  const esconderDica = () => dica.classList.remove('ind-dica-on');

  async function lerJson(arquivo) {
    const res = await fetch(DADOS + arquivo, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${arquivo}`);
    return res.json();
  }

  /* ---------- endereço (?c= e #m=) ---------- */
  function atualizarEndereco({ comite, municipio } = {}) {
    const u = new URL(location.href);
    if (comite !== undefined) {
      if (comite) u.searchParams.set('c', comite);
      else u.searchParams.delete('c');
    }
    if (municipio !== undefined) u.hash = municipio ? 'm=' + municipio : '';
    const novo = u.pathname + u.search + (u.hash && u.hash !== '#' ? u.hash : '');
    if (novo !== location.pathname + location.search + location.hash) history.replaceState(null, '', novo);
  }
  const ibgeDoEndereco = () => {
    const m = /^#m=(\d{7})$/.exec(location.hash);
    return m ? m[1] : null;
  };

  /* ---------- abas ---------- */
  function mudarVista(nome, { focarAba = false } = {}) {
    state.vista = nome;
    $$('.ind-vista').forEach(v => { v.hidden = v.id !== `ind-vista-${nome}`; });
    $$('.ind-aba').forEach(b => {
      const ativo = b.dataset.vista === nome;
      b.classList.toggle('ind-aba-ativa', ativo);
      b.setAttribute('aria-selected', ativo ? 'true' : 'false');
      b.tabIndex = ativo ? 0 : -1;
      if (ativo && focarAba) b.focus();
    });
    atualizarEndereco({ comite: nome === 'comite' ? state.selectedComiteId : null });
  }

  // Enter ou Espaço em linhas de tabela e municípios do mapa equivalem ao clique
  function ativarComTeclado(e) {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const alvo = e.target;
    if (!alvo || !alvo.matches || !alvo.matches('tr.ind-clicavel, .ind-mapa-mun')) return;
    e.preventDefault();
    alvo.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }

  /* ---------- visão geral ---------- */
  function renderOverview() {
    const e = state.estado;
    const ex = e.extras || {};
    const ed = state.meta.idsc_edicao;
    const pctCob = temValor(e.municipios_em_comites) && e.total_municipios
      ? nf((e.municipios_em_comites / e.total_municipios) * 100, 1) + '%'
      : ND;
    const sanAmbTo = sumSanAmbPc(ex);

    $('#ind-geral-kpis').innerHTML = `
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Comitês de bacia</div>
        <div class="ind-kpi-valor">${state.comites.length}</div>
        <div class="ind-kpi-sub">Abrangem ${ni(e.municipios_em_comites)} dos ${ni(e.total_municipios)} municípios (${pctCob})</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">IDSC-BR ${esc(ed)}: média do Tocantins</div>
        <div class="ind-kpi-valor" style="color:${e.nivel.cor}">${nf(e.idsc_medio)}</div>
        <div class="ind-kpi-sub">Ponderado pela população: ${nf(e.idsc_ponderado)} · Nível ${esc(e.nivel.nome).toLowerCase()}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">IDHM médio do Tocantins</div>
        <div class="ind-kpi-valor" style="color:${idhmCor(ex.idhm_medio)}">${nf(ex.idhm_medio, 3)}</div>
        <div class="ind-kpi-sub">Gini: ${nf(ex.gini_medio, 3)} · Esperança de vida: ${comUnidade(ex.esperanca_vida_media, f1, ' anos')}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">PIB per capita médio</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${brl(ex.pib_per_capita_medio, 0)}</div>
        <div class="ind-kpi-sub">Área: ${comUnidade(ex.area_total_km2, ni, ' km²')} · Densidade: ${comUnidade(ex.densidade_demografica, f1, ' hab/km²')}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Saneamento e gestão ambiental</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${sanAmbTo != null ? porHab(sanAmbTo) : ND_HTML}</div>
        <div class="ind-kpi-sub">Despesa empenhada em 2024 (${ni(ex.municipios_com_siconfi || 0)} de ${ni(e.total_municipios)} municípios)</div>
      </div>`;

    const ordenados = [...state.comites].sort((a, b) => (b.idsc_medio ?? 0) - (a.idsc_medio ?? 0));
    $('#ind-geral-comites').innerHTML = ordenados
      .map(c => {
        const cex = c.extras || {};
        const sanAmb = sumSanAmbPc(cex);
        return `
        <tr class="ind-clicavel" data-comite="${esc(c.id)}" tabindex="0" role="button" aria-label="Ver indicadores do comitê ${esc(c.sigla)}">
          <td><span class="ind-selo" style="background:${c.cor}">${esc(c.sigla)}</span><div class="ind-pequeno">${esc(c.curto)}</div></td>
          <td class="ind-num">${ni(c.total_municipios)}</td>
          <td class="ind-num"><strong style="color:${c.nivel.cor}">${nf(c.idsc_medio)}</strong></td>
          <td class="ind-num"><strong style="color:${idhmCor(cex.idhm_medio)}">${nf(cex.idhm_medio, 3)}</strong></td>
          <td class="ind-num">${brl(cex.pib_per_capita_medio, 0)}</td>
          <td class="ind-num">${sanAmb != null ? brl(sanAmb, 0) + '/hab' : ND_HTML}</td>
        </tr>`;
      })
      .join('');
    $$('#ind-geral-comites tr').forEach(tr => {
      tr.addEventListener('click', () => {
        selectComite(tr.dataset.comite);
        mudarVista('comite');
      });
    });

    $('#ind-geral-ods-sub').textContent = `Média dos ${ni(e.total_municipios)} municípios no IDSC-BR ${ed}.`;
    $('#ind-geral-ods').innerHTML = e.ods_medias
      .map(o => `
        <div class="ind-ods-linha">
          <span class="ind-ods-num" style="background:${o.cor}">ODS ${o.n}</span>
          <span class="ind-ods-nome">${esc(o.label)}</span>
          <div class="ind-ods-trilho" role="img" aria-label="ODS ${o.n}: média ${nf(o.media, 1)}">
            <div class="ind-ods-barra" style="width:${Math.min(100, o.media || 0)}%;background:${o.cor}"></div>
          </div>
          <strong class="ind-num">${nf(o.media, 1)}</strong>
        </div>`)
      .join('');
  }

  /* ---------- mapa ---------- */
  // Desenha o mapa em qualquer vista. cfg: box, legenda, resumo (opcional), modo,
  // sel (comitê destacado), prefixo (ids únicos dos padrões SVG) e aoEscolherComite.
  function desenharMapa(cfg) {
    const { box, legenda, resumo, modo, sel, prefixo, aoEscolherComite } = cfg;
    const fc = state.mapa;
    if (!fc || !fc.features || !fc.features.length) {
      box.textContent = 'Malha geográfica não disponível.';
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const varrer = coords => {
      if (typeof coords[0] === 'number') {
        if (coords[0] < minX) minX = coords[0];
        if (coords[0] > maxX) maxX = coords[0];
        if (coords[1] < minY) minY = coords[1];
        if (coords[1] > maxY) maxY = coords[1];
      } else coords.forEach(varrer);
    };
    fc.features.forEach(f => varrer(f.geometry.coordinates));

    const pad = 16, W = 440, H = 560;
    const scale = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY));
    const offX = (W - (maxX - minX) * scale) / 2;
    const offY = (H - (maxY - minY) * scale) / 2;
    const proj = ([lon, lat]) => [(offX + (lon - minX) * scale).toFixed(1), (offY + (maxY - lat) * scale).toFixed(1)];
    const anelD = anel => anel.map((pt, i) => `${i === 0 ? 'M' : 'L'}${proj(pt).join(',')}`).join('') + 'Z';
    const geomD = g => {
      if (g.type === 'Polygon') return g.coordinates.map(anelD).join(' ');
      if (g.type === 'MultiPolygon') return g.coordinates.map(p => p.map(anelD).join(' ')).join(' ');
      return '';
    };

    const corCbh = new Map(state.comites.map(c => [c.id, c.cor]));
    const siglaCbh = new Map(state.comites.map(c => [c.id, c.sigla]));

    // Município de mais de um comitê: listras diagonais com a cor de cada comitê
    const padroes = new Map();
    const listras = ids => {
      const chave = `${prefixo}-listra-${ids.join('-')}`;
      if (!padroes.has(chave)) {
        const faixa = 5;
        const rects = ids.map((id, i) => `<rect x="${i * faixa}" y="0" width="${faixa}" height="${faixa * ids.length}" fill="${corCbh.get(id) || '#64748b'}"/>`).join('');
        padroes.set(chave, `<pattern id="${chave}" patternUnits="userSpaceOnUse" width="${faixa * ids.length}" height="${faixa * ids.length}" patternTransform="rotate(45)">${rects}</pattern>`);
      }
      return `url(#${chave})`;
    };

    const caminhos = fc.features
      .map(f => {
        const p = f.properties;
        const ids = (p.comites || []).filter(id => corCbh.has(id));
        let fill = SEM_DADO_COR;
        if (modo === 'cbh') {
          if (!ids.length) fill = SEM_COMITE_COR;
          else if (sel && ids.includes(sel)) fill = corCbh.get(sel);
          else fill = ids.length > 1 ? listras(ids) : corCbh.get(ids[0]);
        } else if (modo === 'idsc') fill = nivelCor(p.idsc);
        else if (modo === 'idhm') fill = idhmCor(p.idhm);
        else if (modo === 'pib') fill = pibCor(p.pib_per_capita);
        const naBacia = sel && ids.includes(sel);
        const classe = 'ind-mapa-mun' + (sel ? (naBacia ? ' ind-mapa-destaque' : ' ind-mapa-apagado') : '');
        return { naBacia, html: `<path class="${classe}" data-ibge="${esc(p.ibge)}" fill="${fill}" role="button" tabindex="0" aria-label="${esc(p.nome)}: IDSC ${esc(nf(p.idsc))}" d="${geomD(f.geometry)}"></path>` };
      })
      // os municípios da bacia destacada vão por último, para o contorno ficar por cima
      .sort((a, b) => a.naBacia - b.naBacia)
      .map(c => c.html)
      .join('');
    const defs = padroes.size ? `<defs>${[...padroes.values()].join('')}</defs>` : '';
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Mapa dos municípios do Tocantins. Selecione um município para ver seus indicadores.">${defs}${caminhos}</svg>`;

    const props = new Map(fc.features.map(f => [f.properties.ibge, f.properties]));
    box.querySelectorAll('.ind-mapa-mun').forEach(el => {
      const p = props.get(el.dataset.ibge);
      el.addEventListener('mousemove', ev => {
        const cbhs = (p.comites || []).map(id => siglaCbh.get(id) || id).join(', ') || 'Sem comitê instalado';
        mostrarDica(ev,
          `<strong>${esc(p.nome)} (TO)</strong><br>` +
          `IDSC-BR ${esc(state.meta.idsc_edicao)}: <strong>${nf(p.idsc)}</strong><br>` +
          `IDHM: <strong>${nf(p.idhm, 3)}</strong> · PIB per capita: <strong>${brl(p.pib_per_capita, 0)}</strong><br>` +
          `População: ${ni(p.populacao)}<br>Comitê: ${esc(cbhs)}`);
      });
      el.addEventListener('mouseleave', esconderDica);
      el.addEventListener('click', () => abrirMunicipio(p.ibge));
    });

    const item = (cor, nome) => `<span class="ind-legenda-item"><i style="background:${cor}"></i>${esc(nome)}</span>`;
    let leg;
    if (modo === 'cbh') {
      leg = state.comites
        .map(c => `<button type="button" class="ind-legenda-item ind-legenda-btn${sel === c.id ? ' ind-legenda-ativo' : ''}" data-comite="${esc(c.id)}" aria-pressed="${sel === c.id}" title="Destacar no mapa os municípios do ${esc(c.sigla)}"><i style="background:${c.cor}"></i>${esc(c.sigla)}</button>`)
        .join('') +
        `<span class="ind-legenda-item"><i class="ind-legenda-listra"></i>Mais de um comitê</span>` +
        item(SEM_COMITE_COR, 'Sem comitê');
    } else {
      leg = (modo === 'idsc' ? NIVEIS : modo === 'idhm' ? NIVEIS_IDHM : NIVEIS_PIB).map(n => item(n.cor, n.nome)).join('') + item(SEM_DADO_COR, 'Sem dado');
    }
    legenda.innerHTML = leg;
    legenda.querySelectorAll('.ind-legenda-btn').forEach(b => b.addEventListener('click', () => aoEscolherComite(b.dataset.comite)));

    if (!resumo) return;
    // Resumo da bacia destacada, com atalho para os indicadores do comitê
    const c = sel && state.comites.find(x => x.id === sel);
    if (!c) {
      resumo.hidden = true;
      resumo.innerHTML = '';
      return;
    }
    const daBacia = fc.features.filter(f => (f.properties.comites || []).includes(sel));
    const compartilhados = daBacia.filter(f => f.properties.comites.length > 1).length;
    resumo.hidden = false;
    resumo.innerHTML = `
      <span><span class="ind-selo" style="background:${c.cor}">${esc(c.sigla)}</span>
      ${esc(c.curto)}: ${daBacia.length} municípios${compartilhados ? `, dos quais ${compartilhados} também pertencem a outro comitê` : ''}.</span>
      <span class="ind-mapa-selecao-acoes">
        <button type="button" class="ind-btn ind-btn-pri" data-acao="ver">Ver indicadores do comitê</button>
        <button type="button" class="ind-btn" data-acao="limpar">Mostrar todas as bacias</button>
      </span>`;
    resumo.querySelector('[data-acao="ver"]').addEventListener('click', () => {
      selectComite(sel);
      mudarVista('comite');
    });
    resumo.querySelector('[data-acao="limpar"]').addEventListener('click', () => selecionarBaciaNoMapa(null));
  }

  // Mapa da visão geral: a legenda liga e desliga o destaque da bacia
  function renderMap() {
    desenharMapa({
      box: $('#ind-mapa'),
      legenda: $('#ind-mapa-legenda'),
      resumo: $('#ind-mapa-selecao'),
      modo: state.mapMode,
      sel: state.mapaComite,
      prefixo: 'ind-geral',
      aoEscolherComite: id => selecionarBaciaNoMapa(state.mapaComite === id ? null : id)
    });
  }

  // Mapa da vista por comitê: sempre com a bacia do comitê escolhido em destaque
  function renderMapaComite() {
    const box = $('#ind-comite-mapa');
    if (!box) return;
    desenharMapa({
      box,
      legenda: $('#ind-comite-mapa-legenda'),
      modo: 'cbh',
      sel: state.selectedComiteId,
      prefixo: 'ind-comite',
      aoEscolherComite: id => {
        if (id !== state.selectedComiteId) selectComite(id);
        const b = $(`#ind-comite-mapa-legenda .ind-legenda-btn[data-comite="${id}"]`);
        if (b) b.focus();
      }
    });
  }

  function selecionarBaciaNoMapa(id) {
    state.mapaComite = id;
    renderMap();
    const ativo = id && $(`#ind-mapa-legenda .ind-legenda-btn[data-comite="${id}"]`);
    if (ativo) ativo.focus();
  }

  function setMapMode(modo) {
    state.mapMode = modo;
    $$('.ind-modos .ind-btn').forEach(b => {
      const ativo = b.dataset.modo === modo;
      b.classList.toggle('ind-btn-ativo', ativo);
      b.setAttribute('aria-pressed', ativo ? 'true' : 'false');
    });
    renderMap();
  }

  /* ---------- comitê ---------- */
  function renderComitePills() {
    $('#ind-comite-pilulas').innerHTML = state.comites
      .map(c => {
        const ativo = c.id === state.selectedComiteId;
        return `<button type="button" class="ind-pilula${ativo ? ' ind-pilula-ativa' : ''}" data-id="${esc(c.id)}" aria-pressed="${ativo}">
          <span class="ind-bolinha" style="background:${c.cor}"></span>${esc(c.sigla)} · ${esc(c.curto)}</button>`;
      })
      .join('');
    $$('#ind-comite-pilulas .ind-pilula').forEach(b => {
      b.addEventListener('click', () => selectComite(b.dataset.id, { focarPilula: true }));
    });
  }

  async function selectComite(id, { focarPilula = false } = {}) {
    if (!state.comites.some(c => c.id === id)) id = COMITE_PADRAO;
    state.selectedComiteId = id;
    renderComitePills();
    renderMapaComite();
    if (focarPilula) {
      const b = $(`#ind-comite-pilulas [data-id="${id}"]`);
      if (b) b.focus();
    }
    if (state.vista === 'comite') atualizarEndereco({ comite: id });
    $('#ind-comite-cab').innerHTML = '<p class="ind-carregando">Carregando os dados do comitê.</p>';
    try {
      if (!cacheComites.has(id)) cacheComites.set(id, (await lerJson(`comites/${encodeURIComponent(id)}.json`)).comite);
      if (state.selectedComiteId !== id) return;
      state.selectedComiteDetail = cacheComites.get(id);
      renderComiteDetail(state.selectedComiteDetail);
    } catch (err) {
      console.error(err);
      $('#ind-comite-cab').innerHTML = '<p class="ind-erro-texto">Não foi possível carregar os dados do comitê. Tente novamente mais tarde.</p>';
    }
  }

  function renderHistorySvg(baciaHist, toHist, cor) {
    const W = 540, H = 220, padL = 38, padR = 20, padT = 18, padB = 30;
    const pts = baciaHist.filter(p => p.media !== null);
    if (pts.length < 2) return '<p class="ind-pequeno">Série histórica não disponível.</p>';
    const vals = [...baciaHist.map(p => p.media), ...toHist.map(p => p.media)].filter(v => v != null);
    const minV = Math.max(0, Math.floor(Math.min(...vals) - 4));
    const maxV = Math.min(100, Math.ceil(Math.max(...vals) + 4));
    const xAt = i => padL + (i / (baciaHist.length - 1)) * (W - padL - padR);
    const yAt = v => padT + (1 - (v - minV) / (maxV - minV || 1)) * (H - padT - padB);
    const linha = arr => arr.map((p, i) => (p.media == null ? null : `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.media).toFixed(1)}`)).filter(Boolean).join(' ');
    const grade = [minV, (minV + maxV) / 2, maxV].map(v => {
      const y = yAt(v).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e1e8f0" stroke-dasharray="3,3"/>
        <text x="${padL - 6}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="#5a6676">${v.toFixed(0)}</text>`;
    }).join('');
    const anos = baciaHist.map((p, i) => `<text x="${xAt(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#5a6676">${p.ano}</text>`).join('');
    const pontos = baciaHist.map((p, i) => p.media == null ? '' :
      `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.media).toFixed(1)}" r="4.5" fill="${cor}" stroke="#fff" stroke-width="1.5"/>
       <text x="${xAt(i).toFixed(1)}" y="${(yAt(p.media) - 9).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#023971">${nf(p.media, 1)}</text>`).join('');
    const descricao = 'Evolução do IDSC-BR. ' + baciaHist.map((p, i) => `${p.ano}: bacia ${nf(p.media, 1)}, Tocantins ${nf((toHist[i] || {}).media, 1)}`).join('; ') + '.';
    return `
      <svg class="ind-grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(descricao)}">
        ${grade}
        <path d="${linha(toHist)}" fill="none" stroke="#8a95a3" stroke-width="2" stroke-dasharray="5,4"/>
        <path d="${linha(baciaHist)}" fill="none" stroke="${cor}" stroke-width="3"/>
        ${pontos}${anos}
      </svg>
      <div class="ind-legenda">
        <span class="ind-legenda-item"><i style="background:${cor}"></i>Média da bacia</span>
        <span class="ind-legenda-item"><i style="background:#8a95a3"></i>Média do Tocantins</span>
      </div>`;
  }

  function renderComiteDetail(c) {
    const ex = c.extras || {};
    const ed = state.meta.idsc_edicao;
    const edicoes = state.meta.edicoes || [];
    const ano0 = edicoes[0], anoN = edicoes[edicoes.length - 1];
    $('#ind-historico-titulo').textContent = ano0 && anoN ? `Evolução do IDSC-BR (${ano0}–${anoN})` : 'Evolução do IDSC-BR';
    const csv = `${DADOS}comites/${encodeURIComponent(c.id)}.csv`;

    $('#ind-comite-cab').innerHTML = `
      <div class="ind-card-cab">
        <div>
          <div class="ind-etiquetas">
            <span class="ind-selo ind-selo-g" style="background:${c.cor}">${esc(c.sigla)}</span>
            <span class="ind-etiqueta">${esc(c.regiao || 'Tocantins')}</span>
            ${c.area ? `<span class="ind-etiqueta">Área da bacia: ${esc(c.area)}</span>` : ''}
            ${c.sede ? `<span class="ind-etiqueta">Sede: ${esc(c.sede)}</span>` : ''}
            ${c.criacao ? `<span class="ind-etiqueta">Criação: ${esc(c.criacao)}</span>` : ''}
          </div>
          <h2 class="ind-comite-nome">${esc(c.nome)}</h2>
        </div>
        <div class="ind-acoes">
          <a class="ind-btn" href="comite.html?c=${encodeURIComponent(c.id)}">Página do comitê</a>
          <a class="ind-btn ind-btn-pri" href="${csv}" download="indicadores-${esc(c.id)}-idsc-${esc(ed)}.csv">Baixar CSV</a>
        </div>
      </div>
      <p class="ind-comite-texto">${esc(c.texto && c.texto[0] ? c.texto[0] : c.resumo)}</p>`;

    const varTxt = c.variacao_historica == null
      ? `variação ${ano0 || ''}–${anoN || ''} não disponível`
      : `variação de ${c.variacao_historica >= 0 ? '+' : ''}${nf(c.variacao_historica)} pontos entre ${ano0} e ${anoN}`;

    $('#ind-comite-kpis').innerHTML = `
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">IDSC-BR médio da bacia</div>
        <div class="ind-kpi-valor" style="color:${c.nivel.cor}">${nf(c.idsc_medio)}</div>
        <div class="ind-kpi-sub">Nível ${esc(c.nivel.nome).toLowerCase()} · ${varTxt}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">IDSC ponderado pela população</div>
        <div class="ind-kpi-valor" style="color:${nivelCor(c.idsc_ponderado)}">${nf(c.idsc_ponderado)}</div>
        <div class="ind-kpi-sub">${temValor(c.populacao_total) ? `${ni(c.populacao_total)} habitantes em ${ni(c.total_municipios)} municípios` : `${ni(c.total_municipios)} municípios · População: ${ND}`}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Municípios com maior e menor IDSC</div>
        <div class="ind-kpi-duplo">
          <span class="ind-mais">Maior IDSC: ${c.melhor_municipio && c.melhor_municipio.nome ? esc(c.melhor_municipio.nome) + emParenteses(c.melhor_municipio.idsc, f2) : ND}</span>
          <span class="ind-menos">Menor IDSC: ${c.pior_municipio && c.pior_municipio.nome ? esc(c.pior_municipio.nome) + emParenteses(c.pior_municipio.idsc, f2) : ND}</span>
        </div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">ODS com maior e menor nota</div>
        <div class="ind-kpi-duplo">
          <span class="ind-mais">ODS com maior nota: ${c.melhor_ods && c.melhor_ods.n ? c.melhor_ods.n + emParenteses(c.melhor_ods.media, f1) : ND}</span>
          <span class="ind-menos">ODS com menor nota: ${c.pior_ods && c.pior_ods.n ? c.pior_ods.n + emParenteses(c.pior_ods.media, f1) : ND}</span>
        </div>
      </div>`;

    $('#ind-comite-extras').innerHTML = `
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">IDHM médio (Atlas Brasil)</div>
        <div class="ind-kpi-valor ind-kpi-valor-m" style="color:${idhmCor(ex.idhm_medio)}">${nf(ex.idhm_medio, 3)}</div>
        <div class="ind-kpi-sub">Educação: ${nf(ex.idhm_educacao_medio, 3)} · Longevidade: ${nf(ex.idhm_longevidade_medio, 3)} · Renda: ${nf(ex.idhm_renda_medio, 3)}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Gini e esperança de vida</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${temValor(ex.gini_medio) ? `${nf(ex.gini_medio, 3)} <span class="ind-unidade">Gini</span>` : ND_HTML}</div>
        <div class="ind-kpi-sub">Esperança de vida: ${comUnidade(ex.esperanca_vida_media, f1, ' anos')}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">PIB per capita e salário (IBGE)</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${brl(ex.pib_per_capita_medio, 0)}</div>
        <div class="ind-kpi-sub">Ponderado pela população: ${brl(ex.pib_per_capita_ponderado, 0)} · Salário médio: ${comUnidade(ex.salario_medio_sm, f2, ' salários mínimos')}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Densidade e escolarização (IBGE)</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${temValor(ex.densidade_demografica) ? `${nf(ex.densidade_demografica, 1)} <span class="ind-unidade">hab/km²</span>` : ND_HTML}</div>
        <div class="ind-kpi-sub">Escolarização de 6 a 14 anos: ${comUnidade(ex.escolarizacao_media, f1, '%')} · Mortalidade infantil: ${comUnidade(ex.mortalidade_infantil_media, f1, '‰')}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Saneamento (SICONFI 2024)</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${porHab(ex.despesa_saneamento_pc)}</div>
        <div class="ind-kpi-sub">Total empenhado: ${brl(ex.despesa_saneamento_total, 0)}</div>
      </div>
      <div class="ind-kpi">
        <div class="ind-kpi-rotulo">Gestão ambiental (SICONFI 2024)</div>
        <div class="ind-kpi-valor ind-kpi-valor-m">${porHab(ex.despesa_gestao_ambiental_pc)}</div>
        <div class="ind-kpi-sub">Total empenhado: ${brl(ex.despesa_gestao_ambiental_total, 0)} (dados de ${ni(ex.municipios_com_siconfi)} dos ${ni(c.total_municipios)} municípios)</div>
      </div>`;

    $('#ind-comite-historico').innerHTML = renderHistorySvg(c.historico, state.estado.historico, c.cor);

    $('#ind-comite-municipios').innerHTML = c.municipios
      .map(m => {
        const mex = m.extras || {};
        return `
        <tr class="ind-clicavel" data-ibge="${esc(m.ibge)}" tabindex="0" role="button" aria-label="Ver indicadores de ${esc(m.nome)}">
          <td><strong>${esc(m.nome)}</strong></td>
          <td class="ind-num">${ni(m.populacao)}</td>
          <td class="ind-num"><strong style="color:${m.nivel.cor}">${nf(m.idsc)}</strong></td>
          <td class="ind-num"><strong style="color:${idhmCor(mex.idhm)}">${nf(mex.idhm, 3)}</strong></td>
          <td class="ind-num">${brl(mex.pib_per_capita, 0)}</td>
          <td><span class="ind-selo" style="background:${m.nivel.cor}">${esc(m.nivel.nome)}</span></td>
        </tr>`;
      })
      .join('');
    $$('#ind-comite-municipios tr').forEach(tr => tr.addEventListener('click', () => abrirMunicipio(tr.dataset.ibge)));

    $('#ind-comite-ods').innerHTML = c.ods_medias
      .map(o => {
        const d = o.diferenca_to;
        const dHtml = d == null ? ND_HTML : `<span class="${d >= 0 ? 'ind-mais' : 'ind-menos'}">${d >= 0 ? '+' : ''}${nf(d, 1)}</span>`;
        return `
        <div class="ind-ods-linha ind-ods-linha-dif">
          <span class="ind-ods-num" style="background:${o.cor}">ODS ${o.n}</span>
          <span class="ind-ods-nome">${esc(o.label)}</span>
          <div class="ind-ods-trilho" role="img" aria-label="ODS ${o.n}: bacia ${nf(o.media, 1)}, Tocantins ${nf(o.media_to, 1)}" title="Bacia: ${nf(o.media, 1)} | Tocantins: ${nf(o.media_to, 1)}">
            <div class="ind-ods-barra" style="width:${Math.min(100, o.media || 0)}%;background:${o.cor}"></div>
            ${o.media_to != null ? `<div class="ind-ods-ref" style="left:${Math.min(100, o.media_to)}%"></div>` : ''}
          </div>
          <strong class="ind-num">${nf(o.media, 1)}</strong>
          <span class="ind-ods-dif ind-num" title="Diferença em relação à média do Tocantins">${dHtml}</span>
        </div>`;
      })
      .join('');

    renderComiteIndicadores();
  }

  function renderComiteIndicadores() {
    const c = state.selectedComiteDetail;
    if (!c || !c.indicadores) return;
    const q = ($('#ind-busca-indicador').value || '').toLowerCase().trim();
    const ods = $('#ind-filtro-ods').value;
    const lista = c.indicadores.filter(ind => {
      if (ods && String(ind.ods) !== ods) return false;
      if (q && !`${ind.nome} ${ind.fonte} ${ind.codigo} ${ind.descricao}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!lista.length) {
      $('#ind-comite-indicadores').innerHTML = '<tr><td colspan="6" class="ind-vazio">Nenhum indicador encontrado com esses filtros.</td></tr>';
      return;
    }
    const total = c.total_municipios || 1;
    $('#ind-comite-indicadores').innerHTML = lista
      .map(ind => {
        const pct = k => ((ind.status[k] / total) * 100).toFixed(1);
        return `
        <tr>
          <td><span class="ind-selo" style="background:${corOds(ind.ods)}">ODS ${ind.ods}</span></td>
          <td><strong>${esc(ind.nome)}</strong><div class="ind-pequeno">${esc(ind.unidade || '')} · Alvo: ${temValor(ind.alvo) ? esc(ind.alvo) : ND_HTML}</div></td>
          <td class="ind-num"><strong style="color:${nivelCor(ind.media_normalizada)}">${nf(ind.media_normalizada, 1)}</strong></td>
          <td class="ind-num">${nf(ind.media_valor, 2)}</td>
          <td>
            <div class="ind-status" aria-hidden="true">
              <div style="width:${pct('g')}%;background:#43a047"></div><div style="width:${pct('y')}%;background:#fcc30b"></div><div style="width:${pct('o')}%;background:#f57c00"></div><div style="width:${pct('r')}%;background:#d32f2f"></div>
            </div>
            <div class="ind-pequeno">${ind.status.g} verde, ${ind.status.y} amarelo, ${ind.status.o} laranja, ${ind.status.r} vermelho</div>
          </td>
          <td class="ind-pequeno">${ind.fonte ? esc(ind.fonte) : ND_HTML}</td>
        </tr>`;
      })
      .join('');
  }

  /* ---------- municípios ---------- */
  const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function renderAllMunicipios() {
    const q = semAcento($('#ind-busca-municipio').value);
    const fCom = $('#ind-filtro-comite').value;
    const lista = state.municipios.filter(m => {
      if (fCom === '__sem__' && m.comites.length > 0) return false;
      if (fCom && fCom !== '__sem__' && !m.comites.some(c => c.id === fCom)) return false;
      if (q && !semAcento(m.nome).includes(q) && !m.ibge.includes(q)) return false;
      return true;
    });
    $('#ind-municipios-total').textContent = `${lista.length} de ${state.municipios.length} municípios`;
    if (!lista.length) {
      $('#ind-municipios').innerHTML = '<tr><td colspan="9" class="ind-vazio">Nenhum município encontrado.</td></tr>';
      return;
    }
    $('#ind-municipios').innerHTML = lista
      .map(m => {
        const ex = m.extras || {};
        const sanAmb = sumSanAmbPc(ex);
        const selos = m.comites.length
          ? m.comites.map(c => `<span class="ind-selo" style="background:${c.cor}">${esc(c.sigla)}</span>`).join(' ')
          : '<span class="ind-pequeno">Sem comitê</span>';
        return `
        <tr class="ind-clicavel" data-ibge="${esc(m.ibge)}" tabindex="0" role="button" aria-label="Ver indicadores de ${esc(m.nome)}">
          <td>${ordinal(m.ranking_to)}</td>
          <td><strong>${esc(m.nome)}</strong><div class="ind-pequeno">IBGE ${esc(m.ibge)}</div></td>
          <td class="ind-num">${ni(m.populacao)}</td>
          <td class="ind-num"><strong style="color:${m.nivel.cor}">${nf(m.idsc)}</strong></td>
          <td class="ind-num"><strong style="color:${idhmCor(ex.idhm)}">${nf(ex.idhm, 3)}</strong></td>
          <td class="ind-num">${brl(ex.pib_per_capita, 0)}</td>
          <td class="ind-num">${sanAmb != null ? brl(sanAmb, 2) : ND_HTML}</td>
          <td>${selos}</td>
          <td><span class="ind-selo" style="background:${m.nivel.cor}">${esc(m.nivel.nome)}</span></td>
        </tr>`;
      })
      .join('');
    $$('#ind-municipios tr.ind-clicavel').forEach(tr => tr.addEventListener('click', () => abrirMunicipio(tr.dataset.ibge)));
  }

  /* ---------- ficha do município (modal) ---------- */
  const modal = $('#ind-modal');
  let focoAntesDoModal = null;
  let pedidoModal = 0;
  const modalAberto = () => !modal.hidden;

  function fecharMunicipio() {
    if (!modalAberto()) return;
    modal.hidden = true;
    document.body.classList.remove('ind-sem-rolagem');
    pedidoModal++;
    atualizarEndereco({ municipio: null });
    const anterior = focoAntesDoModal;
    focoAntesDoModal = null;
    // Volta ao elemento que abriu a ficha; se ela abriu pelo endereço (#m=), vai para a vista atual
    const valido = anterior && anterior !== document.body && document.contains(anterior) &&
      typeof anterior.focus === 'function' && anterior.offsetParent !== null && !modal.contains(anterior);
    (valido ? anterior : $(`#ind-vista-${state.vista}`)).focus();
  }

  // Mantém o Tab dentro da ficha enquanto ela estiver aberta
  function prenderFoco(e) {
    if (e.key !== 'Tab' || !modalAberto()) return;
    const focaveis = [...modal.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (!focaveis.length) { e.preventDefault(); return; }
    const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
    const dentro = modal.contains(document.activeElement);
    if (e.shiftKey && (document.activeElement === primeiro || !dentro)) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && (document.activeElement === ultimo || !dentro)) { e.preventDefault(); primeiro.focus(); }
  }

  // Fichas enxutas trazem só os valores; nome, unidade, fonte e ODS vêm do catálogo de resumo.json
  function completarIndicador(ind) {
    const cat = (state.catalogo && state.catalogo[ind.idx]) || {};
    const statusInfo = ind.status_info || (ind.status && state.statusCores && state.statusCores[ind.status]) || STATUS_SEM_DADO;
    return { ods: cat.ods, nome: cat.nome, unidade: cat.unidade, fonte: cat.fonte, ...ind, status_info: statusInfo };
  }

  async function abrirMunicipio(ibge) {
    ibge = String(ibge || '');
    if (!/^\d{7}$/.test(ibge)) return;
    esconderDica();
    if (!modalAberto()) {
      focoAntesDoModal = document.activeElement;
      modal.hidden = false;
      document.body.classList.add('ind-sem-rolagem');
    }
    atualizarEndereco({ municipio: ibge });
    $('#ind-modal-fechar').focus();
    $('#ind-modal-titulo').textContent = 'Carregando o município';
    $('#ind-modal-sub').textContent = `IBGE ${ibge}`;
    $('#ind-modal-corpo').innerHTML = '<p class="ind-carregando">Carregando os indicadores do município.</p>';
    const pedido = ++pedidoModal;

    try {
      const { municipio: m } = await lerJson(`municipios/${ibge}.json`);
      if (pedido !== pedidoModal) return;
      const ex = m.extras || {};
      const cbhs = m.comites.length ? m.comites.map(c => c.sigla).join(', ') : 'sem comitê de bacia instalado';
      const sicAno = ex.siconfi_ano || 2024;

      $('#ind-modal-titulo').textContent = `${m.nome} (TO)`;
      $('#ind-modal-sub').textContent = `IBGE ${m.ibge} · População: ${ni(m.populacao)} · Posição no Tocantins: ${ordinal(m.ranking_to)} · Posição no Brasil: ${ordinal(m.ranking_nacional)} · Comitês: ${cbhs}`;

      const odsCards = m.ods_detalhes.map(o => `
        <div class="ind-ods-cartao">
          <div class="ind-ods-cartao-topo"><span class="ind-selo" style="background:${o.cor}">ODS ${o.n}</span><strong style="color:${o.nivel.cor}">${nf(o.nota, 1)}</strong></div>
          <div class="ind-pequeno">${esc(o.label)}</div>
        </div>`).join('');

      const linhas = m.indicadores.map(completarIndicador).map(ind => `
        <tr>
          <td><span class="ind-selo" style="background:${corOds(ind.ods)}">${esc(ind.ods)}</span></td>
          <td><strong>${esc(ind.nome)}</strong><div class="ind-pequeno">${esc(ind.fonte || '')}</div></td>
          <td class="ind-num">${temValor(ind.valor) ? `${nf(ind.valor, 2)} ${esc(ind.unidade || '')}` : ND_HTML}</td>
          <td class="ind-num">${ind.ano ? esc(ind.ano) : ND_HTML}</td>
          <td class="ind-num"><strong>${nf(ind.nota_normalizada, 1)}</strong></td>
          <td><span class="ind-selo" style="background:${ind.status_info.cor}">${esc(ind.status_info.nome)}</span></td>
        </tr>`).join('');

      $('#ind-modal-corpo').innerHTML = `
        <div class="ind-kpis">
          <div class="ind-kpi">
            <div class="ind-kpi-rotulo">IDSC-BR ${esc(state.meta.idsc_edicao)}</div>
            <div class="ind-kpi-valor" style="color:${m.nivel.cor}">${nf(m.idsc)}</div>
            <div class="ind-kpi-sub">Nível ${esc(m.nivel.nome).toLowerCase()} · ${ordinal(m.ranking_to)} no Tocantins, ${ordinal(m.ranking_nacional)} no Brasil</div>
          </div>
          <div class="ind-kpi">
            <div class="ind-kpi-rotulo">IDHM (${esc(ex.idhm_ano || 2010)})</div>
            <div class="ind-kpi-valor" style="color:${idhmCor(ex.idhm)}">${nf(ex.idhm, 3)}</div>
            <div class="ind-kpi-sub">Educação: ${nf(ex.idhm_educacao, 3)} · Longevidade: ${nf(ex.idhm_longevidade, 3)} · Renda: ${nf(ex.idhm_renda, 3)}</div>
          </div>
          <div class="ind-kpi">
            <div class="ind-kpi-rotulo">PIB per capita (${esc(ex.pib_per_capita_ano || 'IBGE')})</div>
            <div class="ind-kpi-valor ind-kpi-valor-m">${brl(ex.pib_per_capita, 0)}</div>
            <div class="ind-kpi-sub">Salário médio: ${comUnidade(ex.salario_medio_sm, f2, ' salários mínimos')} · Gini: ${nf(ex.gini, 3)}</div>
          </div>
          <div class="ind-kpi">
            <div class="ind-kpi-rotulo">Território e população (IBGE)</div>
            <div class="ind-kpi-valor ind-kpi-valor-m">${temValor(ex.area_km2) ? `${ni(ex.area_km2)} <span class="ind-unidade">km²</span>` : ND_HTML}</div>
            <div class="ind-kpi-sub">Densidade: ${comUnidade(ex.densidade_demografica, f1, ' hab/km²')} · Esperança de vida: ${comUnidade(ex.esperanca_vida, f1, ' anos')}</div>
          </div>
          <div class="ind-kpi">
            <div class="ind-kpi-rotulo">Saneamento (SICONFI ${esc(sicAno)})</div>
            <div class="ind-kpi-valor ind-kpi-valor-m">${porHab(ex.despesa_saneamento_pc)}</div>
            <div class="ind-kpi-sub">Total empenhado: ${brl(ex.despesa_saneamento, 0)}</div>
          </div>
          <div class="ind-kpi">
            <div class="ind-kpi-rotulo">Gestão ambiental (SICONFI ${esc(sicAno)})</div>
            <div class="ind-kpi-valor ind-kpi-valor-m">${porHab(ex.despesa_gestao_ambiental_pc)}</div>
            <div class="ind-kpi-sub">Total empenhado: ${brl(ex.despesa_gestao_ambiental, 0)} · ODS 18: ${nf(m.ods18)}</div>
          </div>
        </div>
        <h3 class="ind-modal-subtitulo">Notas nos 17 ODS (IDSC-BR)</h3>
        <div class="ind-ods-cartoes">${odsCards}</div>
        <h3 class="ind-modal-subtitulo">Indicadores do IDSC-BR</h3>
        <div class="ind-tabela-rolagem">
          <table class="ind-tabela">
            <thead><tr><th scope="col">ODS</th><th scope="col">Indicador e fonte</th><th scope="col" class="ind-num">Valor</th><th scope="col" class="ind-num">Ano</th><th scope="col" class="ind-num">Nota (0–100)</th><th scope="col">Status</th></tr></thead>
            <tbody>${linhas}</tbody>
          </table>
        </div>`;
    } catch (err) {
      console.error(err);
      if (pedido !== pedidoModal) return;
      $('#ind-modal-titulo').textContent = 'Município';
      $('#ind-modal-corpo').innerHTML = '<p class="ind-erro-texto">Não foi possível carregar os dados do município. Tente novamente mais tarde.</p>';
    }
  }

  /* ---------- início ---------- */
  function preencherFontes(resumo) {
    const meta = resumo.meta || {};
    if (meta.idsc_edicao) $('#ind-fonte-edicao').textContent = meta.idsc_edicao;
    if (meta.edicoes && meta.edicoes.length) $('#ind-fonte-inicio').textContent = meta.edicoes[0];
    const d = new Date(resumo.atualizado_em);
    if (resumo.atualizado_em && !Number.isNaN(d.getTime())) {
      $('#ind-atualizado').textContent = 'Dados atualizados em ' + d.toLocaleDateString('pt-BR', { timeZone: 'America/Araguaina' }) + '.';
    }
    const cob = meta.cobertura_extras ? meta.cobertura_extras.siconfi : null;
    const total = (resumo.estado && resumo.estado.total_municipios) || meta.total_municipios_to;
    if (temValor(cob) && temValor(total)) $('#ind-cobertura-siconfi').textContent = `O SICONFI tem dados de ${cob} dos ${total} municípios.`;
    if (meta.idsc_edicao) $('#ind-col-idsc').textContent = `IDSC ${meta.idsc_edicao}`;
  }

  async function carregar() {
    const [resumo, mun, mapa] = await Promise.all([lerJson('resumo.json'), lerJson('municipios.json'), lerJson('mapa.json')]);
    state.comites = resumo.comites;
    state.estado = resumo.estado;
    state.meta = resumo.meta;
    state.catalogo = resumo.indicadores_catalogo || null;
    state.statusCores = resumo.status_cores || null;
    state.municipios = mun.municipios;
    state.mapa = mapa;

    preencherFontes(resumo);
    $('#ind-subtitulo').textContent =
      `Indicadores municipais de desenvolvimento sustentável (IDSC-BR ${state.meta.idsc_edicao}), desenvolvimento humano, economia e gasto público em saneamento e gestão ambiental, organizados pelos comitês de bacia hidrográfica do Tocantins.`;

    $('#ind-filtro-ods').innerHTML = '<option value="">Todos os ODS</option>' +
      state.estado.ods_medias.map(o => `<option value="${o.n}">ODS ${o.n}: ${esc(o.label)}</option>`).join('');
    $('#ind-filtro-comite').innerHTML = '<option value="">Todos os municípios do Tocantins</option>' +
      state.comites.map(c => `<option value="${esc(c.id)}">${esc(c.sigla)}: ${esc(c.curto)} (${c.total_municipios} municípios)</option>`).join('') +
      '<option value="__sem__">Sem comitê de bacia instalado</option>';

    renderOverview();
    renderMap();
    renderAllMunicipios();

    const pedido = (new URLSearchParams(location.search).get('c') || '').toLowerCase();
    const valido = state.comites.some(c => c.id === pedido);
    if (valido) mudarVista('comite');
    else if (pedido) atualizarEndereco({ comite: null });
    await selectComite(valido ? pedido : COMITE_PADRAO);

    const ibge = ibgeDoEndereco();
    if (ibge) abrirMunicipio(ibge);
  }

  function ligarEventos() {
    const abas = $$('.ind-aba');
    abas.forEach(b => b.addEventListener('click', () => mudarVista(b.dataset.vista)));
    // Setas movem entre as abas; Home e End vão para a primeira e a última
    $('.ind-abas').addEventListener('keydown', e => {
      const atual = abas.indexOf(document.activeElement);
      if (atual < 0) return;
      let destino = null;
      if (e.key === 'ArrowRight') destino = (atual + 1) % abas.length;
      else if (e.key === 'ArrowLeft') destino = (atual - 1 + abas.length) % abas.length;
      else if (e.key === 'Home') destino = 0;
      else if (e.key === 'End') destino = abas.length - 1;
      if (destino === null) return;
      e.preventDefault();
      mudarVista(abas[destino].dataset.vista, { focarAba: true });
    });

    RAIZ.addEventListener('keydown', ativarComTeclado);
    $$('.ind-modos .ind-btn').forEach(b => b.addEventListener('click', () => setMapMode(b.dataset.modo)));
    $('#ind-busca-indicador').addEventListener('input', renderComiteIndicadores);
    $('#ind-filtro-ods').addEventListener('change', renderComiteIndicadores);
    $('#ind-busca-municipio').addEventListener('input', renderAllMunicipios);
    $('#ind-filtro-comite').addEventListener('change', renderAllMunicipios);

    $('#ind-modal-fechar').addEventListener('click', fecharMunicipio);
    modal.addEventListener('click', e => { if (e.target === modal) fecharMunicipio(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modalAberto()) fecharMunicipio();
      else prenderFoco(e);
    });
    // Endereço com #m=<ibge> digitado ou colado com a página já aberta
    window.addEventListener('hashchange', () => {
      if (!state.meta) return;
      const ibge = ibgeDoEndereco();
      if (ibge) abrirMunicipio(ibge);
      else if (modalAberto()) fecharMunicipio();
    });
  }

  ligarEventos();
  carregar().catch(err => {
    console.error(err);
    mostrarErro('Não foi possível carregar os indicadores. Tente novamente mais tarde.');
    $('#ind-geral-kpis').innerHTML = '';
    $('#ind-mapa').textContent = 'Mapa não disponível no momento.';
  });
})();
