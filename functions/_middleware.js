// Endereço oficial: https://cbhto.org
// Quem chega por cbhto.pages.dev ou www.cbhto.org é levado ao mesmo caminho em cbhto.org (301, para os buscadores
// juntarem tudo num só endereço). Links antigos e QR Codes das listas de presença (…/validar?c=…) continuam valendo.
// As prévias de cada versão (<hash>.cbhto.pages.dev) não são redirecionadas. Pedidos que não são GET/HEAD também não,
// para não interromper um envio em andamento.
const OFICIAL = 'cbhto.org';
const ANTIGOS = new Set(['cbhto.pages.dev', 'www.cbhto.org']);
// Verificação do Google Search Console (método "arquivo HTML"). Não remover: o Google confere de tempos em tempos.
// Respondido aqui porque o Cloudflare Pages redirecionaria o ".html" para o endereço sem extensão.
const VERIFICACOES = { '/google9d3f0d8a8b79af31.html': 'google-site-verification: google9d3f0d8a8b79af31.html' };

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (VERIFICACOES[url.pathname]) return new Response(VERIFICACOES[url.pathname], { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (ANTIGOS.has(url.hostname) && (request.method === 'GET' || request.method === 'HEAD')) {
    url.hostname = OFICIAL; url.protocol = 'https:'; url.port = '';
    return new Response(null, { status: 301, headers: { location: url.toString(), 'cache-control': 'public, max-age=86400' } });
  }
  return next();
}
