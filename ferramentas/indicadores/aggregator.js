/* ==========================================================================
   Cálculos do painel: resumo do estado, agregados por comitê, ficha do
   município e exportação CSV. Usado pelo servidor e pelo exportador estático.
   ========================================================================== */
const NIVEIS = [
  { min: 80, cor: '#104a12', nome: 'Muito alto', faixa: '80 a 100' },
  { min: 60, cor: '#43a047', nome: 'Alto', faixa: '60 a 79,99' },
  { min: 50, cor: '#d4a100', nome: 'Médio', faixa: '50 a 59,99' },
  { min: 40, cor: '#f57c00', nome: 'Baixo', faixa: '40 a 49,99' },
  { min: -1, cor: '#d32f2f', nome: 'Muito baixo', faixa: '0 a 39,99' }
];

const NIVEIS_IDHM = [
  { min: 0.8, cor: '#104a12', nome: 'Muito alto' },
  { min: 0.7, cor: '#43a047', nome: 'Alto' },
  { min: 0.6, cor: '#d4a100', nome: 'Médio' },
  { min: 0.5, cor: '#f57c00', nome: 'Baixo' },
  { min: -1, cor: '#d32f2f', nome: 'Muito baixo' }
];

const STATUS_COR = {
  g: { nome: 'Meta alcançada', cor: '#43a047' },
  y: { nome: 'Desafios remanescentes', cor: '#fcc30b' },
  o: { nome: 'Desafios significativos', cor: '#f57c00' },
  r: { nome: 'Desafios muito significativos', cor: '#d32f2f' }
};

function getNivel(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) {
    return { nome: 'Sem dado', cor: '#94a3b8', faixa: '' };
  }
  return NIVEIS.find(n => v >= n.min) || NIVEIS[NIVEIS.length - 1];
}

function getNivelIdhm(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) {
    return { nome: 'Sem dado', cor: '#94a3b8' };
  }
  return NIVEIS_IDHM.find(n => v >= n.min) || NIVEIS_IDHM[NIVEIS_IDHM.length - 1];
}

function round2(v) {
  return v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;
}

function round3(v) {
  return v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000;
}

function mean(nums) {
  const valid = nums.filter(v => v !== null && v !== undefined && Number.isFinite(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function sum(nums) {
  const valid = nums.filter(v => v !== null && v !== undefined && Number.isFinite(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0);
}

function weightedMean(items, valFn, weightFn) {
  let num = 0;
  let den = 0;
  for (const it of items) {
    const v = valFn(it);
    const w = weightFn(it);
    if (v !== null && v !== undefined && Number.isFinite(v) && w > 0) {
      num += v * w;
      den += w;
    }
  }
  return den > 0 ? num / den : null;
}

function aggregateExtras(munis) {
  const get = (m, k) => (m.extras ? m.extras[k] : null);
  const popTotal = munis.reduce((s, m) => s + (get(m, 'pop_ibge') || m.populacao || 0), 0);
  const areaTotal = round2(sum(munis.map(m => get(m, 'area_km2'))));
  const densidade = areaTotal && popTotal ? round2(popTotal / areaTotal) : null;

  const idhmMedio = round3(mean(munis.map(m => get(m, 'idhm'))));
  const idhmPonderado = round3(weightedMean(munis, m => get(m, 'idhm'), m => m.populacao || 0));

  const sanTotal = round2(sum(munis.map(m => get(m, 'despesa_saneamento'))));
  const ambTotal = round2(sum(munis.map(m => get(m, 'despesa_gestao_ambiental'))));
  const popSan = munis
    .filter(m => get(m, 'despesa_saneamento') != null)
    .reduce((s, m) => s + (get(m, 'pop_ibge') || m.populacao || 0), 0);
  const popAmb = munis
    .filter(m => get(m, 'despesa_gestao_ambiental') != null)
    .reduce((s, m) => s + (get(m, 'pop_ibge') || m.populacao || 0), 0);

  return {
    idhm_medio: idhmMedio,
    idhm_ponderado: idhmPonderado,
    idhm_nivel: getNivelIdhm(idhmMedio),
    idhm_educacao_medio: round3(mean(munis.map(m => get(m, 'idhm_educacao')))),
    idhm_longevidade_medio: round3(mean(munis.map(m => get(m, 'idhm_longevidade')))),
    idhm_renda_medio: round3(mean(munis.map(m => get(m, 'idhm_renda')))),
    gini_medio: round3(mean(munis.map(m => get(m, 'gini')))),
    esperanca_vida_media: round2(mean(munis.map(m => get(m, 'esperanca_vida')))),
    pib_per_capita_medio: round2(mean(munis.map(m => get(m, 'pib_per_capita')))),
    pib_per_capita_ponderado: round2(weightedMean(munis, m => get(m, 'pib_per_capita'), m => m.populacao || 0)),
    area_total_km2: areaTotal,
    densidade_demografica: densidade,
    escolarizacao_media: round2(mean(munis.map(m => get(m, 'escolarizacao_6_14')))),
    salario_medio_sm: round2(mean(munis.map(m => get(m, 'salario_medio_sm')))),
    mortalidade_infantil_media: round2(mean(munis.map(m => get(m, 'mortalidade_infantil')))),
    despesa_saneamento_total: sanTotal,
    despesa_saneamento_pc: sanTotal != null && popSan > 0 ? round2(sanTotal / popSan) : null,
    despesa_gestao_ambiental_total: ambTotal,
    despesa_gestao_ambiental_pc: ambTotal != null && popAmb > 0 ? round2(ambTotal / popAmb) : null,
    municipios_com_siconfi: munis.filter(m => get(m, 'siconfi_ano') != null).length
  };
}

function buildStateSummary(dataset) {
  const munis = dataset.municipios;
  const popTotal = munis.reduce((s, m) => s + (m.populacao || 0), 0);
  const idscMedio = round2(mean(munis.map(m => m.idsc)));
  const idscPonderado = round2(weightedMean(munis, m => m.idsc, m => m.populacao || 0));
  const ods18Medio = round2(mean(munis.map(m => m.ods18)));

  const odsMedias = dataset.ods.map((s, k) => ({
    n: s.n,
    label: s.label,
    cor: s.cor,
    media: round2(mean(munis.map(m => m.ods[k])))
  }));

  const comComite = munis.filter(m => m.comites.length > 0);
  const semComite = munis.filter(m => m.comites.length === 0);

  const historico = dataset.meta.edicoes.map(ano => {
    const vals = munis
      .map(m => (m.historico.find(h => h.ano === ano) || {}).nota)
      .filter(v => v !== null && v !== undefined);
    return { ano, media: round2(mean(vals)) };
  });

  return {
    uf: 'TO',
    nome: 'Tocantins',
    total_municipios: munis.length,
    municipios_em_comites: comComite.length,
    municipios_sem_comite: semComite.length,
    populacao_total: popTotal,
    populacao_em_comites: comComite.reduce((s, m) => s + (m.populacao || 0), 0),
    idsc_medio: idscMedio,
    idsc_ponderado: idscPonderado,
    nivel: getNivel(idscMedio),
    ods18_medio: ods18Medio,
    extras: aggregateExtras(munis),
    ods_medias: odsMedias,
    historico
  };
}

function summarizeMunicipio(m, comiteMap) {
  return {
    ibge: m.ibge,
    nome: m.nome,
    uf: m.uf,
    populacao: m.populacao,
    idsc: m.idsc,
    nivel: getNivel(m.idsc),
    ranking_nacional: m.ranking_nacional,
    ranking_to: m.ranking_to,
    ods: m.ods,
    ods18: m.ods18,
    pcs: m.pcs,
    extras: m.extras || {},
    comites: m.comites.map(id => {
      const c = comiteMap.get(id);
      return c ? { id: c.id, sigla: c.sigla, curto: c.curto, cor: c.cor } : { id };
    }),
    historico: m.historico
  };
}

function aggregateComite(comite, dataset, stateSummary, { includeIndicadores = false } = {}) {
  const byIbge = new Map(dataset.municipios.map(m => [m.ibge, m]));
  const comiteMap = new Map(dataset.comites.map(c => [c.id, c]));
  const munis = comite.municipios_ibge.map(ibge => byIbge.get(ibge)).filter(Boolean);

  const popTotal = munis.reduce((s, m) => s + (m.populacao || 0), 0);
  const idscMedio = round2(mean(munis.map(m => m.idsc)));
  const idscPonderado = round2(weightedMean(munis, m => m.idsc, m => m.populacao || 0));
  const ods18Medio = round2(mean(munis.map(m => m.ods18)));

  const odsMedias = dataset.ods.map((s, k) => {
    const vals = munis.map(m => m.ods[k]).filter(v => v !== null && v !== undefined);
    const mediaBacia = round2(mean(vals));
    const mediaTO = stateSummary.ods_medias[k] ? stateSummary.ods_medias[k].media : null;
    return {
      n: s.n,
      label: s.label,
      cor: s.cor,
      media: mediaBacia,
      media_to: mediaTO,
      diferenca_to: mediaBacia != null && mediaTO != null ? round2(mediaBacia - mediaTO) : null,
      min: vals.length ? round2(Math.min(...vals)) : null,
      max: vals.length ? round2(Math.max(...vals)) : null
    };
  });

  const validOds = odsMedias.filter(o => o.media !== null);
  const melhorOds = validOds.length
    ? [...validOds].sort((a, b) => b.media - a.media)[0]
    : null;
  const piorOds = validOds.length
    ? [...validOds].sort((a, b) => a.media - b.media)[0]
    : null;

  const sortedMunis = [...munis].sort((a, b) => (b.idsc ?? -1) - (a.idsc ?? -1));
  const melhorMuni = sortedMunis[0]
    ? { ibge: sortedMunis[0].ibge, nome: sortedMunis[0].nome, idsc: sortedMunis[0].idsc }
    : null;
  const piorMuni = sortedMunis[sortedMunis.length - 1]
    ? {
        ibge: sortedMunis[sortedMunis.length - 1].ibge,
        nome: sortedMunis[sortedMunis.length - 1].nome,
        idsc: sortedMunis[sortedMunis.length - 1].idsc
      }
    : null;

  const historico = dataset.meta.edicoes.map(ano => {
    const vals = munis
      .map(m => (m.historico.find(h => h.ano === ano) || {}).nota)
      .filter(v => v !== null && v !== undefined);
    return { ano, media: round2(mean(vals)) };
  });

  const variacao =
    historico.length >= 2 &&
    historico[0].media !== null &&
    historico[historico.length - 1].media !== null
      ? round2(historico[historico.length - 1].media - historico[0].media)
      : null;

  const distribuicaoNiveis = NIVEIS.map(nv => ({
    nome: nv.nome,
    cor: nv.cor,
    faixa: nv.faixa,
    qtd: munis.filter(m => getNivel(m.idsc).nome === nv.nome).length
  }));

  const result = {
    id: comite.id,
    sigla: comite.sigla,
    nome: comite.nome,
    curto: comite.curto,
    cor: comite.cor,
    regiao: comite.regiao,
    area: comite.area,
    criacao: comite.criacao,
    sede: comite.sede,
    novo: comite.novo,
    resumo: comite.resumo,
    texto: comite.texto,
    logo_url: comite.logo_url,
    mapa_url: comite.mapa_url,
    cbhto_url: comite.cbhto_url,
    total_municipios: munis.length,
    populacao_total: popTotal,
    idsc_medio: idscMedio,
    idsc_ponderado: idscPonderado,
    diferenca_to:
      idscMedio != null && stateSummary.idsc_medio != null
        ? round2(idscMedio - stateSummary.idsc_medio)
        : null,
    variacao_historica: variacao,
    nivel: getNivel(idscMedio),
    ods18_medio: ods18Medio,
    extras: aggregateExtras(munis),
    melhor_municipio: melhorMuni,
    pior_municipio: piorMuni,
    melhor_ods: melhorOds,
    pior_ods: piorOds,
    distribuicao_niveis: distribuicaoNiveis,
    ods_medias: odsMedias,
    historico,
    municipios: sortedMunis.map(m => summarizeMunicipio(m, comiteMap))
  };

  if (includeIndicadores) {
    result.indicadores = dataset.indicadores.map((ind, k) => {
      const registros = munis.map(m => ({
        ibge: m.ibge,
        nome: m.nome,
        ...m.indicadores[k]
      }));
      const normVals = registros.map(r => r.n).filter(v => v !== null);
      const rawVals = registros.map(r => r.v).filter(v => v !== null);
      const statusCounts = { g: 0, y: 0, o: 0, r: 0, sem_dado: 0 };
      for (const r of registros) {
        if (r.cor && statusCounts[r.cor] !== undefined) statusCounts[r.cor]++;
        else statusCounts.sem_dado++;
      }
      return {
        idx: k,
        codigo: ind.a,
        ods: ind.ods,
        nome: ind.n,
        unidade: ind.u,
        alvo: ind.alvo,
        limiar_verde: ind.lv,
        limiar_vermelho: ind.lm,
        fonte: ind.f,
        descricao: ind.d,
        media_normalizada: round2(mean(normVals)),
        media_valor: round2(mean(rawVals)),
        cobertura: normVals.length,
        status: statusCounts
      };
    });
  }

  return result;
}

function getMunicipioDetail(ibge, dataset) {
  const muni = dataset.municipios.find(m => m.ibge === String(ibge));
  if (!muni) return null;
  const comiteMap = new Map(dataset.comites.map(c => [c.id, c]));
  const base = summarizeMunicipio(muni, comiteMap);

  const odsDetalhes = dataset.ods.map((s, k) => ({
    n: s.n,
    label: s.label,
    cor: s.cor,
    nota: muni.ods[k],
    nivel: getNivel(muni.ods[k]),
    serie: muni.serie_ods[k] || []
  }));

  const indicadores = dataset.indicadores.map((ind, k) => {
    const val = muni.indicadores[k] || {};
    return {
      idx: k,
      codigo: ind.a,
      ods: ind.ods,
      nome: ind.n,
      unidade: ind.u,
      alvo: ind.alvo,
      limiar_verde: ind.lv,
      limiar_vermelho: ind.lm,
      fonte: ind.f,
      descricao: ind.d,
      valor: val.v,
      ano: val.ano,
      nota_normalizada: val.n,
      status: val.cor,
      status_info: val.cor ? STATUS_COR[val.cor] : { nome: 'Sem dado', cor: '#94a3b8' }
    };
  });

  return {
    ...base,
    ods_detalhes: odsDetalhes,
    indicadores
  };
}

function toComiteCsv(comiteDetail) {
  const headers = [
    'IBGE',
    'Municipio',
    'UF',
    'Populacao',
    'IDSC_2026',
    'Nivel',
    'Ranking_TO',
    'Ranking_Nacional',
    'IDHM',
    'IDHM_Educacao',
    'IDHM_Longevidade',
    'IDHM_Renda',
    'Gini',
    'Esperanca_Vida',
    'PIB_per_capita_R$',
    'Area_km2',
    'Densidade_hab_km2',
    'Escolarizacao_6_14_pct',
    'Salario_Medio_SM',
    'Mortalidade_Infantil',
    'Despesa_Saneamento_2024_R$',
    'Despesa_Saneamento_per_capita_R$',
    'Despesa_Gestao_Ambiental_2024_R$',
    'Despesa_Gestao_Ambiental_per_capita_R$',
    'ODS_18',
    ...comiteDetail.ods_medias.map(o => `ODS_${o.n}`)
  ];
  const rows = comiteDetail.municipios.map(m => {
    const ex = m.extras || {};
    return [
      m.ibge,
      `"${String(m.nome).replace(/"/g, '""')}"`,
      m.uf,
      m.populacao ?? '',
      m.idsc ?? '',
      `"${m.nivel.nome}"`,
      m.ranking_to ?? '',
      m.ranking_nacional ?? '',
      ex.idhm ?? '',
      ex.idhm_educacao ?? '',
      ex.idhm_longevidade ?? '',
      ex.idhm_renda ?? '',
      ex.gini ?? '',
      ex.esperanca_vida ?? '',
      ex.pib_per_capita ?? '',
      ex.area_km2 ?? '',
      ex.densidade_demografica ?? '',
      ex.escolarizacao_6_14 ?? '',
      ex.salario_medio_sm ?? '',
      ex.mortalidade_infantil ?? '',
      ex.despesa_saneamento ?? '',
      ex.despesa_saneamento_pc ?? '',
      ex.despesa_gestao_ambiental ?? '',
      ex.despesa_gestao_ambiental_pc ?? '',
      m.ods18 ?? '',
      ...(m.ods || []).map(v => (v ?? ''))
    ];
  });
  return '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
}

module.exports = {
  NIVEIS,
  NIVEIS_IDHM,
  STATUS_COR,
  getNivel,
  getNivelIdhm,
  buildStateSummary,
  summarizeMunicipio,
  aggregateComite,
  getMunicipioDetail,
  toComiteCsv
};
