// GET /sitemap.xml – lista das páginas públicas para os buscadores (Google, Bing).
// Junta as páginas fixas, os 7 comitês, as notícias do acervo (assets/js/noticias.js) e as publicadas pelo painel
// (sem as retiradas) e os álbuns da galeria. O endereço base é o do próprio pedido (vale para cbhto.pages.dev e cbhto.org).
import { preparar, COMITES } from './_lib.js';

const FIXAS = [['', 'daily', '1.0'], ['cbhto', 'monthly', '0.8'], ['noticias', 'daily', '0.8'], ['documentos', 'weekly', '0.7'],
  ['galeria', 'weekly', '0.6'], ['indicadores', 'monthly', '0.6'], ['contato', 'yearly', '0.4'], ['validar', 'yearly', '0.3'], ['privacidade', 'yearly', '0.2']];
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dataOk = d => /^\d{4}-\d{2}-\d{2}/.test(d || '') ? d.slice(0, 10) : '';

// lê um arquivo "window.X = [...];" gerado pelo gerar-conteudo.ps1
async function lista(env, base, caminho) {
  try {
    const r = await env.ASSETS.fetch(new URL(caminho, base));
    if (!r.ok) return [];
    const t = await r.text(), i = t.indexOf('['), f = t.lastIndexOf(']');
    return i >= 0 && f > i ? JSON.parse(t.slice(i, f + 1)) : [];
  } catch { return []; }
}

export async function onRequestGet({ request, env }) {
  const base = new URL(request.url).origin + '/';
  const urls = [];
  const add = (loc, lastmod, freq, prio) => urls.push(`<url><loc>${xml(base + loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${freq ? `<changefreq>${freq}</changefreq>` : ''}${prio ? `<priority>${prio}</priority>` : ''}</url>`);

  const [acervo, galerias] = await Promise.all([lista(env, base, '/assets/js/noticias.js'), lista(env, base, '/assets/js/galerias.js')]);
  const noticias = new Map();
  for (const n of acervo) if (n && n.id != null) noticias.set(String(n.id), dataOk(n.data));
  try {   // painel: publicadas entram (ou substituem a do acervo); retiradas saem
    await preparar(env);
    const r = await env.DB.prepare("SELECT id, data, status FROM noticias WHERE status IN ('publicado','removido')").all();
    for (const n of r.results) { if (n.status === 'removido') noticias.delete(String(n.id)); else noticias.set(String(n.id), dataOk(n.data)); }
  } catch { }

  const recente = [...noticias.values()].filter(Boolean).sort().pop() || '';
  for (const [loc, freq, prio] of FIXAS) add(loc, loc === '' || loc === 'noticias' ? recente : '', freq, prio);
  for (const c of COMITES) add(`comite?c=${c}`, '', 'weekly', '0.8');
  for (const [id, d] of [...noticias].sort((a, b) => (b[1] || '').localeCompare(a[1] || ''))) add(`noticia?id=${encodeURIComponent(id)}`, d, '', '0.6');
  for (const g of galerias) if (g && g.id != null && g.comite !== 'acervo') add(`galeria?id=${encodeURIComponent(g.id)}`, '', '', '0.4');

  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`, {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-robots-tag': 'noindex' }
  });
}

// alguns verificadores perguntam primeiro só os cabeçalhos (HEAD); sem isto, recebiam a página inicial em HTML
export async function onRequestHead(ctx) {
  const r = await onRequestGet(ctx);
  return new Response(null, { status: r.status, headers: r.headers });
}
