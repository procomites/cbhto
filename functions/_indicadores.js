// Indicadores das bacias: consulta e dispara, pelo painel, o workflow do GitHub que busca de novo
// os dados e atualiza assets/dados/indicadores (página pública /indicadores). Somente administrador.
// Depende do secret GITHUB_TOKEN_INDICADORES (token fine-grained do repositório procomites/cbhto,
// permissão "Actions: Read and write"), cadastrado no projeto "cbhto" do Cloudflare Pages.
import { json, erro, registrar } from './_lib.js';

const REPO = 'procomites/cbhto';
const WORKFLOW = 'atualizar-indicadores.yml';
const API_WORKFLOW = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}`;
const EM_ANDAMENTO = ['queued', 'in_progress', 'waiting', 'requested', 'pending'];

const cabecalhos = env => ({
  'Authorization': `Bearer ${env.GITHUB_TOKEN_INDICADORES}`,
  'Accept': 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'cbhto-painel'
});

// data da última publicação, lida do próprio resumo.json do site
async function dataPublicada(request, env) {
  const url = new URL('/assets/dados/indicadores/resumo.json', request.url);
  try {
    const r = env.ASSETS ? await env.ASSETS.fetch(url) : await fetch(url.toString());
    if (!r.ok) { console.error(`[indicadores] resumo.json respondeu ${r.status}`); return null; }
    const j = await r.json();
    return j && typeof j.atualizado_em === 'string' ? j.atualizado_em : null;
  } catch (e) {
    console.error('[indicadores] falha ao ler resumo.json:', e && e.message);
    return null;
  }
}

// últimas execuções do workflow; null quando o GitHub não responde como esperado
async function execucoes(env) {
  try {
    const r = await fetch(`${API_WORKFLOW}/runs?per_page=5`, { headers: cabecalhos(env) });
    if (!r.ok) {
      console.error(`[indicadores] GitHub respondeu ${r.status} ao listar execuções:`, (await r.text()).slice(0, 500));
      return null;
    }
    const j = await r.json();
    return (j.workflow_runs || []).slice(0, 5).map(x => ({
      status: x.status,
      conclusion: x.conclusion,
      evento: x.event,
      created_at: x.created_at,
      updated_at: x.updated_at,
      html_url: x.html_url
    }));
  } catch (e) {
    console.error('[indicadores] falha ao consultar o GitHub:', e && e.message);
    return null;
  }
}

// /api/admin/indicadores
export async function rotaIndicadores(id, m, request, env, u) {
  if (u.perfil !== 'admin') return erro('Apenas o administrador pode atualizar os indicadores.', 403);
  if (id !== undefined) return erro('Rota não encontrada.', 404);
  const configurado = !!env.GITHUB_TOKEN_INDICADORES;

  if (m === 'GET') {
    const [atualizado_em, lista] = await Promise.all([
      dataPublicada(request, env),
      configurado ? execucoes(env) : Promise.resolve([])
    ]);
    return json({ atualizado_em, configurado, execucoes: lista || [], falha_github: configurado && lista === null });
  }

  if (m === 'POST') {
    if (!configurado) return erro('A atualização automática ainda não está configurada. Falta cadastrar o token do GitHub (GITHUB_TOKEN_INDICADORES) no Cloudflare Pages.', 503);
    const lista = await execucoes(env);
    if (lista === null) return erro('Não foi possível consultar o GitHub agora. Tente de novo em alguns minutos.', 502);
    if (lista.some(x => EM_ANDAMENTO.includes(x.status))) return erro('Já há uma atualização em andamento. Aguarde o fim dela.', 409);
    try {
      const r = await fetch(`${API_WORKFLOW}/dispatches`, {
        method: 'POST',
        headers: { ...cabecalhos(env), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'main' })
      });
      if (!r.ok) {
        console.error(`[indicadores] GitHub respondeu ${r.status} ao disparar o workflow:`, (await r.text()).slice(0, 500));
        return erro('O GitHub não aceitou o pedido de atualização. Confira se o token ainda é válido.', 502);
      }
    } catch (e) {
      console.error('[indicadores] falha ao disparar o workflow:', e && e.message);
      return erro('Não foi possível falar com o GitHub agora. Tente de novo em alguns minutos.', 502);
    }
    await registrar(env, u, 'solicitou atualização', 'indicadores', 'indicadores', 'Indicadores das bacias');
    return json({ ok: true });
  }

  return erro('Operação não permitida.', 405);
}
