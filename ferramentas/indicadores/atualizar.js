/* ==========================================================================
   Atualização completa dos indicadores publicados em cbhto.org/indicadores.

   1. Busca de novo todas as fontes (comitês do próprio site, IDSC-BR, Ipeadata,
      IBGE e SICONFI).
   2. Confere o resultado antes de publicar: 139 municípios do Tocantins,
      7 comitês, IDSC-BR em pelo menos 130 municípios e malha com 139 feições.
      Também barra a queda de mais de 10% na cobertura do IDHM, do IBGE ou do
      SICONFI em relação aos dados publicados (sinal de fonte fora do ar).
      Se algo falhar, encerra com código 1 sem tocar nos dados publicados.
   3. Gera os arquivos numa pasta temporária e compara com os publicados. Se nada
      mudou além da data, mantém os arquivos como estão. Se mudou, apaga o
      conteúdo antigo da pasta de destino e grava o novo.

   Uso (na raiz do site): node ferramentas/indicadores/atualizar.js [--destino <pasta>] [--cbhto <dados.js>]
     --destino  pasta publicada (padrão: assets/dados/indicadores do repositório)
     --cbhto    arquivo com a lista dos comitês (padrão: assets/js/dados.js do
                repositório; sem ele, baixa de https://cbhto.org/assets/js/dados.js)

   Variáveis de ambiente:
     CACHE_INDICADORES   arquivo do cache da sincronização (padrão: pasta temporária do sistema)
     INDICADORES_TESTE_LIMITE_MUNICIPIOS
                         somente para testar a validação: corta a lista de municípios
                         neste número, o que deve fazer a validação falhar
   ========================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { syncFromSources } = require('./fetcher');
const { exportar } = require('./exportar-estatico');

const RAIZ_SITE = path.resolve(__dirname, '..', '..');
const TOTAL_MUNICIPIOS = 139;
const TOTAL_COMITES = 7;
const MINIMO_IDSC = 130;

function argumentos() {
  const args = process.argv.slice(2);
  const op = {
    destino: path.join(RAIZ_SITE, 'assets', 'dados', 'indicadores'),
    cbhto: path.join(RAIZ_SITE, 'assets', 'js', 'dados.js')
  };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--destino') op.destino = path.resolve(args[++i]);
    else if (args[i] === '--cbhto') op.cbhto = path.resolve(args[++i]);
    else throw new Error(`Argumento desconhecido: ${args[i]}`);
  }
  return op;
}

// Devolve a lista de problemas encontrados (vazia quando está tudo certo).
// coberturaAnterior: cobertura_extras dos dados publicados, para barrar uma fonte que
// deixou de responder (Ipeadata, IBGE e SICONFI só geram aviso quando falham).
function validar(ds, coberturaAnterior) {
  const problemas = [];
  const munis = Array.isArray(ds.municipios) ? ds.municipios : [];
  const comites = Array.isArray(ds.comites) ? ds.comites : [];
  const feicoes = ds.malha_to && Array.isArray(ds.malha_to.features) ? ds.malha_to.features : [];

  const codigos = new Set(munis.filter(m => m.uf === 'TO' && /^17\d{5}$/.test(m.ibge)).map(m => m.ibge));
  if (munis.length !== TOTAL_MUNICIPIOS || codigos.size !== TOTAL_MUNICIPIOS) {
    problemas.push(`municípios do Tocantins: ${codigos.size} códigos válidos em ${munis.length} registros (esperado: ${TOTAL_MUNICIPIOS})`);
  }
  if (comites.length !== TOTAL_COMITES) {
    problemas.push(`comitês: ${comites.length} (esperado: ${TOTAL_COMITES})`);
  }
  const semMunicipio = comites.filter(c => !(c.municipios_ibge || []).length).map(c => c.sigla || c.id);
  if (semMunicipio.length) {
    problemas.push(`comitês sem nenhum município reconhecido: ${semMunicipio.join(', ')}`);
  }
  const comIdsc = munis.filter(m => typeof m.idsc === 'number' && Number.isFinite(m.idsc)).length;
  if (comIdsc < MINIMO_IDSC) {
    problemas.push(`municípios com nota do IDSC-BR: ${comIdsc} (mínimo: ${MINIMO_IDSC})`);
  }
  if (feicoes.length !== TOTAL_MUNICIPIOS) {
    problemas.push(`feições da malha municipal: ${feicoes.length} (esperado: ${TOTAL_MUNICIPIOS})`);
  }
  const cob = (ds.meta && ds.meta.cobertura_extras) || {};
  const NOMES = { idhm: 'IDHM (Ipeadata)', ibge_pib: 'PIB per capita (IBGE)', siconfi: 'SICONFI' };
  for (const [campo, nome] of Object.entries(NOMES)) {
    const antes = coberturaAnterior && coberturaAnterior[campo];
    const agora = cob[campo] || 0;
    if (antes > 0 && agora < Math.floor(antes * 0.9)) {
      problemas.push(`cobertura de ${nome}: ${agora} municípios, contra ${antes} nos dados publicados (a fonte pode estar fora do ar)`);
    }
  }
  return problemas;
}

// Lista os arquivos de uma pasta (caminhos relativos, com "/"), em ordem.
function listar(raiz) {
  const saida = [];
  if (!fs.existsSync(raiz)) return saida;
  (function andar(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) andar(path.join(dir, e.name), r);
      else saida.push(r);
    }
  })(raiz, '');
  return saida.sort();
}

function pastasIguais(a, b) {
  const la = listar(a), lb = listar(b);
  if (la.length !== lb.length || la.some((f, i) => f !== lb[i])) return false;
  return la.every(f => fs.readFileSync(path.join(a, f)).equals(fs.readFileSync(path.join(b, f))));
}

function lerPublicado(destino) {
  try {
    return JSON.parse(fs.readFileSync(path.join(destino, 'resumo.json'), 'utf8'));
  } catch {
    return null;
  }
}

function dataHora(iso) {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Araguaina', dateStyle: 'short', timeStyle: 'short'
  });
}

async function principal() {
  const inicio = Date.now();
  const op = argumentos();
  const usarLocal = fs.existsSync(op.cbhto);
  console.log(`Comitês: ${usarLocal ? op.cbhto : 'https://cbhto.org/assets/js/dados.js'}`);
  console.log('Buscando as fontes (IDSC-BR, Ipeadata, IBGE e SICONFI). Isso pode levar alguns minutos...');

  const ds = await syncFromSources(usarLocal ? { localCbhtoPath: op.cbhto } : {});

  const limite = Number(process.env.INDICADORES_TESTE_LIMITE_MUNICIPIOS);
  if (Number.isInteger(limite) && limite >= 0) {
    console.warn(`[teste] Lista de municípios cortada em ${limite} (INDICADORES_TESTE_LIMITE_MUNICIPIOS).`);
    ds.municipios = ds.municipios.slice(0, limite);
  }

  const publicado = lerPublicado(op.destino);
  const problemas = validar(ds, publicado && publicado.meta && publicado.meta.cobertura_extras);
  if (problemas.length) {
    console.error('Validação falhou. Os dados publicados não foram alterados.');
    for (const p of problemas) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  console.log('Validação concluída: 139 municípios, 7 comitês, IDSC-BR e malha municipal completos.');

  const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'cbhto-indicadores-'));
  let mudou = true;
  try {
    // 1) com a data já publicada, para saber se algo além da data mudou
    if (publicado && publicado.atualizado_em) {
      const comDataAntiga = path.join(temporaria, 'comparacao');
      exportar(comDataAntiga, { ...ds, atualizado_em: publicado.atualizado_em }, { silencioso: true });
      mudou = !pastasIguais(comDataAntiga, op.destino);
    }

    if (mudou) {
      // 2) gera a versão nova completa antes de mexer na pasta publicada
      const nova = path.join(temporaria, 'nova');
      exportar(nova, ds, { silencioso: true });
      fs.rmSync(op.destino, { recursive: true, force: true });
      fs.mkdirSync(op.destino, { recursive: true });
      fs.cpSync(nova, op.destino, { recursive: true });
      console.log(`Arquivos gravados em ${op.destino} (${listar(op.destino).length} arquivos).`);
    } else {
      console.log('Nenhum dado mudou desde a última publicação. Os arquivos foram mantidos como estão.');
    }
  } finally {
    fs.rmSync(temporaria, { recursive: true, force: true });
  }

  const cob = ds.meta.cobertura_extras;
  const segundos = Math.round((Date.now() - inicio) / 1000);
  const linhas = [
    'Resumo da atualização',
    `  Dados buscados em: ${dataHora(ds.atualizado_em)} (horário de Palmas)`,
    `  Situação: ${mudou ? 'dados novos gravados' : 'sem mudança nos dados'}`,
    `  Comitês: ${ds.comites.length} | Municípios: ${ds.municipios.length} | Indicadores IDSC-BR: ${ds.indicadores.length}`,
    `  Cobertura: IDHM ${cob.idhm}/${TOTAL_MUNICIPIOS} | IBGE (PIB) ${cob.ibge_pib}/${TOTAL_MUNICIPIOS} | SICONFI ${cob.siconfi}/${TOTAL_MUNICIPIOS}`,
    `  Tempo: ${segundos} s`
  ];
  console.log(linhas.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '```\n' + linhas.join('\n') + '\n```\n');
  }
}

principal().catch(err => {
  console.error('Falha na atualização dos indicadores. Os dados publicados não foram alterados.');
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
