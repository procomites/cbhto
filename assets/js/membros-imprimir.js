// Lista de membros para imprimir: um comitê (?c=cbhlp) ou todos (?c=todos).
// Usa a composição atualizada no painel (aba Membros); sem ela, a planilha 2026.
(function () {
  'use strict';
  const COMITES = window.COMITES || [];
  const W = window.COMPOSICAO = window.COMPOSICAO || {};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const SEG = ['Poder Público', 'Sociedade Civil', 'Usuários de Água'];
  const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Araguaina' });
  const dataBR = iso => iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Araguaina' }) : '';
  const sel = document.getElementById('escolha');
  let escolha = new URLSearchParams(location.search).get('c') || 'todos';

  sel.innerHTML = '<option value="todos">Todos os comitês</option>' + COMITES.map(c => `<option value="${c.id}">${c.sigla} – ${esc(c.curto || c.nome)}</option>`).join('');
  sel.onchange = () => { escolha = sel.value; history.replaceState(null, '', '?c=' + escolha); desenhar(); };
  document.getElementById('imprimir').onclick = () => window.print();

  function folha(c) {
    const K = W[c.id] || {}, lista = K.membros || [];
    let ultimo = '';
    const linhas = lista.map(m => { const seg = m.segmento || ultimo; ultimo = seg; return Object.assign({}, m, { seg }); });
    const ocup = linhas.filter(m => m.instituicao), n = s => ocup.filter(m => m.seg === s).length;
    const dir = (K.diretoria || []).filter(d => d.nome).map(d => `<b>${esc(d.cargo || '')}:</b> ${esc(d.nome)}`).join(' · ');
    const tabelas = SEG.concat(['']).map(s => [s, linhas.filter(m => (m.seg || '') === s)]).filter(g => g[1].length).map(([s, l]) => `
      <h2>${esc(s || 'Outros')}</h2>
      <table><thead><tr><th>Cad.</th><th>Vaga</th><th>Instituição</th><th>Representante(s)</th></tr></thead><tbody>
      ${l.map(m => m.instituicao
        ? `<tr><td class="n">${esc(m.cadeira)}</td><td class="v">${esc(m.vaga)}</td><td>${esc(m.instituicao)}</td><td>${(m.representante || '—').split(' / ').map(esc).join('<br>')}</td></tr>`
        : `<tr class="aberta"><td class="n">${esc(m.cadeira)}</td><td class="v">${esc(m.vaga)}</td><td colspan="2">Vaga em aberto</td></tr>`).join('')}
      </tbody></table>`).join('');
    return `<section class="folha" style="--c:${c.cor || '#023971'}">
      <div class="cab"><img src="${esc(c.logo)}" alt=""><div><h1>Composição do ${esc(c.nome)} – ${esc(c.sigla)}</h1>
        <p>${K.mandato ? 'Mandato ' + esc(K.mandato) + ' · ' : ''}${K.email ? esc(K.email) + ' · ' : ''}Lista emitida em ${hoje}</p></div></div>
      <div class="resumo"><span><b>${ocup.length}</b> membros</span><span><b>${n('Poder Público')}</b> poder público</span><span><b>${n('Sociedade Civil')}</b> sociedade civil</span><span><b>${n('Usuários de Água')}</b> usuários de água</span><span><b>${linhas.length - ocup.length}</b> vagas em aberto</span></div>
      ${dir ? `<div class="dir">${dir}</div>` : ''}
      ${tabelas || '<p>Composição ainda não cadastrada.</p>'}
      <div class="rodape">${K.atualizado ? `Composição atualizada pelo comitê em ${dataBR(K.atualizado)}.` : 'Composição informada pela SEMARH/Procomitês.'} Fonte: cbhto.pages.dev – Comitês de Bacias Hidrográficas do Tocantins.</div>
    </section>`;
  }

  function desenhar() {
    sel.value = COMITES.some(c => c.id === escolha) ? escolha : 'todos';
    const lista = sel.value === 'todos' ? COMITES : COMITES.filter(c => c.id === sel.value);
    document.getElementById('folhas').innerHTML = lista.map(folha).join('');
    document.title = (sel.value === 'todos' ? 'Composição de todos os comitês' : 'Composição do ' + lista[0].sigla) + ' | CBHTO';
  }

  fetch('/api/conteudo', { headers: { accept: 'application/json' } }).then(r => r.ok ? r.json() : {}).then(j => {
    for (const [id, l] of Object.entries(j.composicao || {})) {
      if (!Array.isArray(l) || !l.length) continue;
      W[id] = W[id] || {}; W[id].membros = l; W[id].atualizado = (j.composicaoAtualizada || {})[id] || '';
    }
    for (const [id, d] of Object.entries(j.comites || {})) {
      if (!d) continue; W[id] = W[id] || {};
      if (d.email) W[id].email = d.email;
      if (Array.isArray(d.diretoria) && d.diretoria.length) W[id].diretoria = d.diretoria;
    }
  }).catch(() => { }).then(desenhar);
})();
