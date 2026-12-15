/* ==========================================================================
   Exporta os dados do painel em arquivos JSON e CSV estáticos, para publicação
   no site cbhto.org (página indicadores.html), sem servidor Node.

   Uso: node exportar-estatico.js <pasta-destino>
   Exemplo (na raiz do site): node ferramentas/indicadores/exportar-estatico.js assets/dados/indicadores
   Exporta o cache da última sincronização. Para buscar, validar e publicar de uma vez, use atualizar.js.

   Arquivos gerados em <pasta-destino>:
     resumo.json               equivale a GET /api/comites, com a lista dos ODS
     comites/<id>.json         equivale a GET /api/comites/:id
     comites/<id>.csv          equivale a GET /api/comites/:id/export.csv
     municipios.json           equivale a GET /api/municipios (sem filtro)
     municipios/<ibge>.json    equivale a GET /api/municipios/:ibge; se o conjunto passar de 4 MB,
                               cada ficha guarda só os valores dos indicadores, e o nome, a unidade,
                               a fonte e o ODS de cada um ficam uma vez só em resumo.json
                               (indicadores_catalogo e status_cores)
     mapa.json                 malha dos municípios (GET /api/mapa), coordenadas com 4 casas decimais

   A lógica de cálculo é a mesma do painel Node (aggregator.js); este script só grava o resultado.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const { loadCache } = require('./fetcher');
const {
  buildStateSummary,
  summarizeMunicipio,
  aggregateComite,
  getMunicipioDetail,
  toComiteCsv,
  STATUS_COR
} = require('./aggregator');

// Acima deste total, as fichas dos municípios perdem os campos que a página não usa
const LIMITE_MUNICIPIOS_BYTES = 4 * 1024 * 1024;

function gravar(arquivo, conteudo) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, conteudo);
  return Buffer.byteLength(conteudo);
}

const json = obj => JSON.stringify(obj);

function arredondarCoords(coords, casas) {
  const f = 10 ** casas;
  if (typeof coords[0] === 'number') return coords.map(v => Math.round(v * f) / f);
  return coords.map(c => arredondarCoords(c, casas));
}

// Mantém só o que a ficha do município (modal) da página usa. Os dados fixos de cada indicador
// (ODS, nome, unidade e fonte) saem da ficha e ficam no catálogo de resumo.json, na mesma ordem (idx).
function enxugarMunicipio(m) {
  const { historico, ods, pcs, ...resto } = m;
  return {
    ...resto,
    ods_detalhes: m.ods_detalhes.map(({ serie, ...o }) => o),
    indicadores: m.indicadores.map(ind => ({
      idx: ind.idx,
      valor: ind.valor,
      ano: ind.ano,
      nota_normalizada: ind.nota_normalizada,
      status: ind.status
    }))
  };
}

const kb = n => (n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' KB';

// dataset: resultado de syncFromSources; sem ele, usa o cache da última sincronização.
// silencioso: não imprime o resumo dos arquivos gravados.
function exportar(destino, dataset = loadCache(), { silencioso = false } = {}) {
  if (!dataset) {
    throw new Error('Cache dos indicadores não encontrado. Rode "npm run sync" antes.');
  }
  const log = silencioso ? () => {} : console.log;
  const raiz = path.resolve(destino);
  fs.mkdirSync(raiz, { recursive: true });

  const estado = buildStateSummary(dataset);
  const comiteMap = new Map(dataset.comites.map(c => [c.id, c]));
  const tamanhos = {};
  const soma = (grupo, n) => {
    tamanhos[grupo] = tamanhos[grupo] || { arquivos: 0, bytes: 0 };
    tamanhos[grupo].arquivos++;
    tamanhos[grupo].bytes += n;
  };

  // fichas dos municípios: mede a versão completa para decidir se é preciso enxugar
  const fichas = dataset.municipios.map(m => getMunicipioDetail(m.ibge, dataset));
  const completo = fichas.reduce((s, f) => s + Buffer.byteLength(json(f)), 0);
  const enxugar = completo > LIMITE_MUNICIPIOS_BYTES;

  // resumo.json
  soma('resumo.json', gravar(path.join(raiz, 'resumo.json'), json({
    atualizado_em: dataset.atualizado_em,
    meta: dataset.meta,
    ods: dataset.ods,
    estado,
    comites: dataset.comites.map(c => aggregateComite(c, dataset, estado, { includeIndicadores: false })),
    ...(enxugar
      ? {
          indicadores_catalogo: dataset.indicadores.map((ind, k) => ({
            idx: k,
            ods: ind.ods,
            nome: ind.n,
            unidade: ind.u,
            fonte: ind.f
          })),
          status_cores: STATUS_COR
        }
      : {})
  })));

  // comites/<id>.json e comites/<id>.csv
  for (const c of dataset.comites) {
    const detalhe = aggregateComite(c, dataset, estado, { includeIndicadores: true });
    soma('comites/*.json', gravar(path.join(raiz, 'comites', `${c.id}.json`), json({
      atualizado_em: dataset.atualizado_em,
      meta: dataset.meta,
      estado,
      comite: detalhe
    })));
    const resumoCsv = aggregateComite(c, dataset, estado, { includeIndicadores: false });
    soma('comites/*.csv', gravar(path.join(raiz, 'comites', `${c.id}.csv`), toComiteCsv(resumoCsv)));
  }

  // municipios.json
  const lista = dataset.municipios
    .map(m => summarizeMunicipio(m, comiteMap))
    .sort((a, b) => (b.idsc ?? -1) - (a.idsc ?? -1));
  soma('municipios.json', gravar(path.join(raiz, 'municipios.json'), json({ total: lista.length, municipios: lista })));

  // municipios/<ibge>.json
  for (const f of fichas) {
    soma('municipios/*.json', gravar(path.join(raiz, 'municipios', `${f.ibge}.json`), json({
      atualizado_em: dataset.atualizado_em,
      municipio: enxugar ? enxugarMunicipio(f) : f
    })));
  }

  // mapa.json
  const malha = dataset.malha_to;
  const mapa = {
    ...malha,
    features: malha.features.map(f => ({
      ...f,
      geometry: { ...f.geometry, coordinates: arredondarCoords(f.geometry.coordinates, 4) }
    }))
  };
  soma('mapa.json', gravar(path.join(raiz, 'mapa.json'), json(mapa)));

  let total = 0;
  log(`Dados exportados para ${raiz}`);
  for (const [grupo, t] of Object.entries(tamanhos)) {
    total += t.bytes;
    log(`  ${grupo.padEnd(18)} ${String(t.arquivos).padStart(3)} arquivo(s)  ${kb(t.bytes)}`);
  }
  log(`  Total: ${kb(total)}`);
  log(
    `  Fichas dos municípios: ${kb(completo)} na versão completa` +
    (enxugar ? `; gravadas só com os valores, com o catálogo dos indicadores em resumo.json (limite de ${kb(LIMITE_MUNICIPIOS_BYTES)}).` : '.')
  );
}

if (require.main === module) {
  const destino = process.argv[2];
  if (!destino) {
    console.error('Informe a pasta de destino. Exemplo: node exportar-estatico.js ../../assets/dados/indicadores');
    process.exit(1);
  }
  try {
    exportar(destino);
  } catch (err) {
    console.error('Falha ao exportar:', err.message);
    process.exit(1);
  }
}

module.exports = { exportar };
