/* ==========================================================================
   Coleta das fontes (cbhto.org, IDSC-BR, Ipeadata, IBGE, SICONFI) e gravação
   do cache. O cache fica fora do repositório: no arquivo indicado pela
   variável de ambiente CACHE_INDICADORES ou, sem ela, na pasta temporária
   do sistema. Uso direto: npm run sync
   ========================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const CBHTO_URL = 'https://cbhto.org/assets/js/dados.js';
const IDSC_URL = 'https://idsc.cidadessustentaveis.org.br/';
const IPEADATA_BASE = 'https://www.ipeadata.gov.br/api/odata4';
const IBGE_IND_BASE = 'https://servicodados.ibge.gov.br/api/v1/pesquisas/indicadores';
const SICONFI_BASE = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/dca';
const CACHE_PATH = process.env.CACHE_INDICADORES
  ? path.resolve(process.env.CACHE_INDICADORES)
  : path.join(os.tmpdir(), 'cbhto-indicadores-cache.json');

const IPEA_SERIES = {
  idhm: 'ADH_IDHM',
  idhm_educacao: 'ADH_IDHM_E',
  idhm_longevidade: 'ADH_IDHM_L',
  idhm_renda: 'ADH_IDHM_R',
  gini: 'ADH_GINI',
  esperanca_vida: 'ADH_ESPVIDA'
};

const IBGE_INDICADORES = {
  pib_per_capita: 47001,
  pop_ibge: 29171,
  area_km2: 29167,
  escolarizacao_6_14: 60045,
  salario_medio_sm: 29765,
  mortalidade_infantil: 30279
};

function normalizeName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

async function fetchText(url, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'CBHTO-indicadores' },
      signal: ctrl.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} em ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, timeoutMs = 30000) {
  const txt = await fetchText(url, timeoutMs);
  return JSON.parse(txt);
}

function parseCbhtoJs(jsText) {
  const sandbox = { window: {} };
  vm.runInNewContext(jsText, sandbox);
  const comites = sandbox.window.COMITES || [];
  const procomites = sandbox.window.PROCOMITES || null;
  if (!comites.length) {
    throw new Error('Nenhum comitê encontrado em cbhto.org/assets/js/dados.js');
  }
  return { comites, procomites };
}

function parseIdscHtml(htmlText) {
  const match = htmlText.match(/const PAYLOAD_B64 = "([^"]+)"/);
  if (!match) {
    throw new Error('PAYLOAD_B64 não encontrado na página do IDSC-BR');
  }
  const gzBuf = Buffer.from(match[1], 'base64');
  const jsonText = zlib.gunzipSync(gzBuf).toString('utf8');
  return JSON.parse(jsonText);
}

async function fetchIpeadataTO() {
  const result = {}; // ibge -> { idhm, idhm_ano, ... }
  const entries = Object.entries(IPEA_SERIES);

  await Promise.all(
    entries.map(async ([field, serCode]) => {
      try {
        const url = `${IPEADATA_BASE}/ValoresSerie(SERCODIGO='${serCode}')`;
        const data = await fetchJson(url, 45000);
        const rows = (data && data.value) || [];
        for (const row of rows) {
          if (row.NIVNOME !== 'Municípios') continue;
          const ibge = String(row.TERCODIGO || '');
          if (!ibge.startsWith('17') || ibge.length !== 7) continue;
          const val = Number(row.VALVALOR);
          if (!Number.isFinite(val)) continue;
          const ano = Number(String(row.VALDATA || '').slice(0, 4));
          if (!result[ibge]) result[ibge] = {};
          const prevAno = result[ibge][`${field}_ano`] || 0;
          if (ano >= prevAno) {
            result[ibge][field] = Math.round(val * 1000) / 1000;
            result[ibge][`${field}_ano`] = ano;
          }
        }
      } catch (err) {
        console.warn(`[Ipeadata] Aviso ao buscar ${serCode}: ${err.message}`);
      }
    })
  );

  return result;
}

function pickLatestIbgeValue(resObj) {
  if (!resObj || typeof resObj !== 'object') return { val: null, ano: null };
  const years = Object.keys(resObj)
    .map(y => Number(y))
    .filter(y => Number.isFinite(y))
    .sort((a, b) => b - a);
  for (const y of years) {
    const raw = resObj[String(y)];
    if (raw === null || raw === undefined || raw === '' || raw === '-' || raw === '...') continue;
    const num = Number(String(raw).replace(',', '.'));
    if (Number.isFinite(num)) {
      return { val: num, ano: y };
    }
  }
  return { val: null, ano: null };
}

async function fetchIbgeTO(ibgeList) {
  const result = {}; // código IBGE de 7 dígitos -> { pib_per_capita, ... }
  const idToField = new Map(Object.entries(IBGE_INDICADORES).map(([k, v]) => [v, k]));
  const indParam = Object.values(IBGE_INDICADORES).join('|');
  // A API do IBGE pode devolver o código de 6 dígitos; converte para o de 7
  const prefix6To7 = new Map(ibgeList.map(code => [code.slice(0, 6), code]));

  const chunkSize = 50;
  const chunks = [];
  for (let i = 0; i < ibgeList.length; i += chunkSize) {
    chunks.push(ibgeList.slice(i, i + chunkSize));
  }

  await Promise.all(
    chunks.map(async chunk => {
      try {
        const url = `${IBGE_IND_BASE}/${indParam}/resultados/${chunk.join('|')}`;
        const arr = await fetchJson(url, 30000);
        for (const item of arr || []) {
          const field = idToField.get(item.id);
          if (!field) continue;
          for (const loc of item.res || []) {
            const locStr = String(loc.localidade || '');
            const ibge7 = locStr.length === 7 ? locStr : prefix6To7.get(locStr);
            if (!ibge7) continue;
            const { val, ano } = pickLatestIbgeValue(loc.res);
            if (val === null) continue;
            if (!result[ibge7]) result[ibge7] = {};
            result[ibge7][field] = Math.round(val * 100) / 100;
            result[ibge7][`${field}_ano`] = ano;
          }
        }
      } catch (err) {
        console.warn(`[IBGE] Aviso ao buscar lote: ${err.message}`);
      }
    })
  );

  return result;
}

async function fetchSiconfiOne(ibge, ano = 2024) {
  const url = `${SICONFI_BASE}?an_exercicio=${ano}&no_anexo=DCA-Anexo%20I-E&id_ente=${ibge}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await fetchJson(url, 15000);
      const items = (data && data.items) || [];
      if (!items.length) return null;

      let saneamento = null;
      let gestaoAmb = null;

      for (const it of items) {
        if (!/empenhad/i.test(String(it.coluna || ''))) continue;
        const conta = String(it.conta || '').trim();
        const val = Number(it.valor);
        if (!Number.isFinite(val)) continue;
        if (/^17\s*-\s*Saneamento$/i.test(conta)) {
          saneamento = Math.round(val * 100) / 100;
        } else if (/^18\s*-\s*Gest[aã]o Ambiental$/i.test(conta)) {
          gestaoAmb = Math.round(val * 100) / 100;
        }
      }

      if (saneamento === null && gestaoAmb === null) return null;
      return {
        siconfi_ano: ano,
        despesa_saneamento: saneamento,
        despesa_gestao_ambiental: gestaoAmb
      };
    } catch {
      if (attempt === 0) await new Promise(r => setTimeout(r, 400));
    }
  }
  return null;
}

async function fetchSiconfiTO(ibgeList, ano = 2024) {
  const result = {};
  const concurrency = 10;
  let cursor = 0;

  async function worker() {
    while (cursor < ibgeList.length) {
      const ibge = ibgeList[cursor++];
      const rec = await fetchSiconfiOne(ibge, ano);
      if (rec) result[ibge] = rec;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return result;
}

function buildTocantinsDataset(cbhtoData, idscData, extraSources = {}) {
  const { ipea = {}, ibge = {}, siconfi = {} } = extraSources;
  const anos = idscData.base.meta.anos || [];
  const edicoes = idscData.base.edicoes || [2015, 2022, 2023, 2024, 2025, 2026];
  const indicadores = idscData.base.ind || [];
  const ods = idscData.base.ods || [];
  const ods18 = idscData.base.ods18 || null;
  const ind18 = idscData.base.ind18 || [];

  const municipios = [];
  const byNormName = new Map();

  idscData.base.cid.forEach((c, idx) => {
    if (c[2] !== 'TO') return;
    const ibgeCode = String(c[0]);
    const valParts = (idscData.val[idx] || '').split(';');
    const normParts = (idscData.norm[idx] || '').split(';');
    const histParts = (idscData.hist[idx] || '')
      .split(';')
      .filter(Boolean)
      .map(row => {
        const [ano, nota, rank] = row.split(',');
        return {
          ano: Number(ano),
          nota: nota !== '' && nota != null ? Number(nota) : null,
          ranking: rank !== '' && rank != null ? Number(rank) : null
        };
      });

    const serOdsParts = (idscData.serOds && idscData.serOds[idx] ? idscData.serOds[idx] : '')
      .split(';')
      .map(s => s.split(',').map(v => (v === '' ? null : Number(v))));

    const indValores = indicadores.map((_, k) => {
      const raw = valParts[k] || '';
      const normRaw = normParts[k];
      const normScore = normRaw !== '' && normRaw !== undefined ? Number(normRaw) : null;
      if (!raw) {
        return { v: null, ano: null, cor: null, n: normScore };
      }
      const [vStr, yrCode, cor] = raw.split('~');
      const yrIdx = yrCode ? yrCode.charCodeAt(0) - 65 : -1;
      const anoRef = yrIdx >= 0 && yrIdx < anos.length ? anos[yrIdx] : null;
      const vNum = vStr !== '' && vStr !== undefined ? Number(vStr) : null;
      return {
        v: Number.isFinite(vNum) ? vNum : null,
        ano: anoRef,
        cor: cor || null,
        n: Number.isFinite(normScore) ? normScore : null
      };
    });

    const ip = ipea[ibgeCode] || {};
    const ib = ibge[ibgeCode] || {};
    const si = siconfi[ibgeCode] || {};
    const popRef = ib.pop_ibge || c[3] || 0;
    const areaKm2 = ib.area_km2 || null;
    const densidade = areaKm2 && popRef ? Math.round((popRef / areaKm2) * 100) / 100 : null;
    const sanPc =
      si.despesa_saneamento != null && popRef > 0
        ? Math.round((si.despesa_saneamento / popRef) * 100) / 100
        : null;
    const ambPc =
      si.despesa_gestao_ambiental != null && popRef > 0
        ? Math.round((si.despesa_gestao_ambiental / popRef) * 100) / 100
        : null;

    const extras = {
      idhm: ip.idhm ?? null,
      idhm_ano: ip.idhm_ano ?? null,
      idhm_educacao: ip.idhm_educacao ?? null,
      idhm_longevidade: ip.idhm_longevidade ?? null,
      idhm_renda: ip.idhm_renda ?? null,
      gini: ip.gini ?? null,
      esperanca_vida: ip.esperanca_vida ?? null,
      pib_per_capita: ib.pib_per_capita ?? null,
      pib_per_capita_ano: ib.pib_per_capita_ano ?? null,
      area_km2: areaKm2,
      area_km2_ano: ib.area_km2_ano ?? null,
      densidade_demografica: densidade,
      pop_ibge: ib.pop_ibge ?? null,
      pop_ibge_ano: ib.pop_ibge_ano ?? null,
      escolarizacao_6_14: ib.escolarizacao_6_14 ?? null,
      escolarizacao_ano: ib.escolarizacao_6_14_ano ?? null,
      salario_medio_sm: ib.salario_medio_sm ?? null,
      salario_medio_ano: ib.salario_medio_sm_ano ?? null,
      mortalidade_infantil: ib.mortalidade_infantil ?? null,
      mortalidade_ano: ib.mortalidade_infantil_ano ?? null,
      siconfi_ano: si.siconfi_ano ?? null,
      despesa_saneamento: si.despesa_saneamento ?? null,
      despesa_saneamento_pc: sanPc,
      despesa_gestao_ambiental: si.despesa_gestao_ambiental ?? null,
      despesa_gestao_ambiental_pc: ambPc
    };

    const muni = {
      ibge: ibgeCode,
      nome: c[1],
      uf: c[2],
      populacao: c[3],
      idsc: c[4],
      ranking_nacional: c[5],
      ods: c[7],
      pcs: Boolean(c[8]),
      ods18: c[10] != null ? c[10] : null,
      extras,
      historico: histParts,
      serie_ods: serOdsParts,
      indicadores: indValores,
      comites: []
    };

    municipios.push(muni);
    byNormName.set(normalizeName(muni.nome), muni);
  });

  const sortedForRank = [...municipios].sort((a, b) => (b.idsc ?? -1) - (a.idsc ?? -1));
  sortedForRank.forEach((m, i) => {
    m.ranking_to = i + 1;
  });

  const comites = cbhtoData.comites.map(com => {
    const munisIbge = [];
    const naoEncontrados = [];
    for (const nomeMuni of com.municipios || []) {
      const found = byNormName.get(normalizeName(nomeMuni));
      if (found) {
        munisIbge.push(found.ibge);
        if (!found.comites.includes(com.id)) {
          found.comites.push(com.id);
        }
      } else {
        naoEncontrados.push(nomeMuni);
      }
    }

    return {
      id: com.id,
      sigla: com.sigla,
      nome: com.nome,
      curto: com.curto,
      cor: com.cor,
      regiao: com.regiao,
      area: com.area,
      criacao: com.criacao,
      sede: com.sede,
      novo: Boolean(com.novo),
      resumo: com.resumo,
      texto: com.texto || [],
      logo_url: com.logo ? `https://cbhto.org/${com.logo}` : null,
      mapa_url: com.mapa ? `https://cbhto.org/${com.mapa}` : null,
      cbhto_url: `https://cbhto.org/comite?c=${com.id}`,
      municipios_ibge: munisIbge,
      nao_encontrados: naoEncontrados
    };
  });

  let malhaTO = { type: 'FeatureCollection', features: [] };
  if (idscData.malha) {
    const malha = typeof idscData.malha === 'string' ? JSON.parse(idscData.malha) : idscData.malha;
    const byIbge = new Map(municipios.map(m => [m.ibge, m]));
    malhaTO.features = (malha.features || [])
      .filter(f => String(f.properties && f.properties.codarea).startsWith('17'))
      .map(f => {
        const ibgeCode = String(f.properties.codarea);
        const m = byIbge.get(ibgeCode);
        return {
          type: 'Feature',
          properties: {
            ibge: ibgeCode,
            nome: m ? m.nome : ibgeCode,
            idsc: m ? m.idsc : null,
            idhm: m ? m.extras.idhm : null,
            pib_per_capita: m ? m.extras.pib_per_capita : null,
            populacao: m ? m.populacao : null,
            comites: m ? m.comites : []
          },
          geometry: f.geometry
        };
      });
  }

  return {
    atualizado_em: new Date().toISOString(),
    meta: {
      idsc_edicao: idscData.base.meta.edicao,
      idsc_fonte: idscData.base.meta.fonte,
      idsc_arquivo: idscData.base.meta.arquivo,
      anos_indicadores: anos,
      edicoes,
      total_municipios_to: municipios.length,
      total_comites_to: comites.length,
      fontes_integradas: [
        'CBHTO (cbhto.org)',
        `IDSC-BR ${idscData.base.meta.edicao} (idsc.cidadessustentaveis.org.br)`,
        'Atlas Brasil / Ipeadata (IDHM, Gini, Esperança de Vida)',
        'IBGE Pesquisas (PIB per capita, Área, População, Escolarização, Salário, Mortalidade)',
        'SICONFI / Tesouro Nacional (Despesas em Saneamento e Gestão Ambiental - 2024)'
      ],
      cobertura_extras: {
        idhm: municipios.filter(m => m.extras.idhm != null).length,
        ibge_pib: municipios.filter(m => m.extras.pib_per_capita != null).length,
        siconfi: municipios.filter(m => m.extras.siconfi_ano != null).length
      }
    },
    procomites: cbhtoData.procomites,
    ods,
    ods18,
    ind18,
    indicadores,
    comites,
    municipios,
    malha_to: malhaTO
  };
}

async function syncFromSources({ localCbhtoPath, localIdscPath } = {}) {
  const cbhtoJs = localCbhtoPath && fs.existsSync(localCbhtoPath)
    ? fs.readFileSync(localCbhtoPath, 'utf8')
    : await fetchText(CBHTO_URL);

  const idscHtml = localIdscPath && fs.existsSync(localIdscPath)
    ? fs.readFileSync(localIdscPath, 'utf8')
    : await fetchText(IDSC_URL);

  const cbhtoData = parseCbhtoJs(cbhtoJs);
  const idscData = parseIdscHtml(idscHtml);

  const toIbgeList = idscData.base.cid
    .filter(c => c[2] === 'TO')
    .map(c => String(c[0]));

  console.log('Buscando dados complementares (Ipeadata/IDHM, IBGE e SICONFI/Tesouro Nacional)...');
  const [ipea, ibge, siconfi] = await Promise.all([
    fetchIpeadataTO(),
    fetchIbgeTO(toIbgeList),
    fetchSiconfiTO(toIbgeList, 2024)
  ]);

  const dataset = buildTocantinsDataset(cbhtoData, idscData, { ipea, ibge, siconfi });

  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(dataset), 'utf8');
  return dataset;
}

function loadCache() {
  if (!fs.existsSync(CACHE_PATH)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cbhto') opts.localCbhtoPath = args[++i];
    if (args[i] === '--idsc') opts.localIdscPath = args[++i];
  }
  syncFromSources(opts)
    .then(ds => {
      console.log(
        `Cache gerado com sucesso em ${CACHE_PATH}\n` +
        `Comitês: ${ds.comites.length} | Municípios TO: ${ds.municipios.length} | Indicadores IDSC: ${ds.indicadores.length}\n` +
        `Cobertura -> IDHM: ${ds.meta.cobertura_extras.idhm}/139 | IBGE PIB: ${ds.meta.cobertura_extras.ibge_pib}/139 | SICONFI 2024: ${ds.meta.cobertura_extras.siconfi}/139`
      );
    })
    .catch(err => {
      console.error('Erro ao sincronizar dados:', err);
      process.exit(1);
    });
}

module.exports = {
  CACHE_PATH,
  syncFromSources,
  loadCache
};
