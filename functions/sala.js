// GET /sala?r=... – preenche título, descrição e imagem do convite no próprio HTML,
// para a prévia aparecer certa ao compartilhar o link da reunião no WhatsApp, e-mail e redes
// (eles não executam JavaScript). Imagem: a arte de compartilhamento do comitê; reunião conjunta usa a do CBHTO.
// Só entram dados que já vão no próprio convite (nome, data, hora e local) — nunca a pauta nem a lista de presença.
import { preparar } from './_lib.js';

const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const limpo = (s, max) => String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const horaBR = h => { const m = /^(\d{2}):(\d{2})$/.exec(h || ''); return m ? `${+m[1]}h${m[2] === '00' ? '' : m[2]}` : ''; };
function dataBR(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return '';
  const [a, m, dia] = d.split('-'), sem = DIAS[new Date(`${d}T12:00:00Z`).getUTCDay()];
  return `${sem.charAt(0).toUpperCase() + sem.slice(1)}, ${dia}/${m}/${a}`;
}

export async function onRequestGet({ request, env, next }) {
  const resp = await next();
  if (!(resp.headers.get('content-type') || '').includes('text/html')) return resp;
  const url = new URL(request.url), r0 = (url.searchParams.get('r') || '').trim().toLowerCase().slice(0, 60);

  let titulo = 'Sala de Reuniões – CBHTO';
  let resumo = 'Espaço dos membros dos Comitês de Bacias Hidrográficas do Tocantins para confirmar presença, votar e assinar as listas de presença.';
  let imagem = `${url.origin}/assets/img/marca/compartilhar.jpg`;
  let destino = url.origin + '/sala';

  if (r0 && /^[\w-]+$/.test(r0)) {
    try {
      await preparar(env);
      const r = await env.DB.prepare('SELECT id, apelido, comite, titulo, tipo, data, hora, local, link, status FROM reunioes WHERE id = ?1 OR apelido = ?1').bind(r0).first();
      if (r) {
        const sigla = r.comite === 'cbhto' ? 'CBHTO' : String(r.comite || '').toUpperCase();
        const nome = limpo(r.titulo, 120) || `Reunião ${r.tipo || ''}`.trim();
        titulo = (r.status === 'cancelada' ? 'Cancelada: ' : 'Convocação: ') + (nome.toUpperCase().includes(sigla) ? nome : `${nome} – ${sigla}`);
        const quando = [dataBR(r.data), horaBR(r.hora)].filter(Boolean).join(' às ');
        const onde = limpo(r.local, 120) || (r.link ? 'Reunião on-line' : '');
        resumo = [quando, onde].filter(Boolean).join(' · ') + (r.status === 'cancelada' ? '. Esta reunião foi cancelada.' : '. Confirme a sua presença na Sala de Reuniões.');
        if (/^[a-z]{3,10}$/.test(r.comite || '') && r.comite !== 'cbhto') imagem = `${url.origin}/assets/img/marca/compartilhar-${r.comite}.jpg`;
        destino = `${url.origin}/sala?r=${encodeURIComponent(r.apelido || r.id)}`;
      }
    } catch (e) { }
  }

  const meta = `<meta property="og:type" content="website"><meta property="og:site_name" content="CBHTO – Comitês de Bacias Hidrográficas do Tocantins">`
    + `<meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(resumo)}">`
    + `<meta property="og:image" content="${esc(imagem)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`
    + `<meta property="og:url" content="${esc(destino)}"><meta property="og:locale" content="pt_BR"><meta name="twitter:card" content="summary_large_image">`;
  return new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(titulo.replace(/ – CBHTO$/, '') + ' | CBHTO'); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', resumo); } })
    .on('head', { element(el) { el.append(meta, { html: true }); } })
    .transform(resp);
}
