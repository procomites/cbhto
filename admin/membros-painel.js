/* ==========================================================================
   Painel – composição dos comitês (cadeiras de titular e suplente e seus representantes).
   Administrador: todos os comitês. Presidente: o próprio comitê. Secretário: consulta.
   As alterações aparecem direto na aba Membros da página do comitê.
   ========================================================================== */
(function () {
  'use strict';
  const P = () => window.PAINEL;
  const SEGMENTOS = ['Poder Público', 'Sociedade Civil', 'Usuários de Água'];
  let COMITE = null;

  async function telaMembros() {
    const { $, esc, admin, EU, COMITES, porId } = P(), tela = $('#tela');
    if (!COMITE) COMITE = admin() ? COMITES[0].id : EU.comite;
    tela.innerHTML = `<h1>Membros</h1>
      <p class="sub">Cadeiras de titular e suplente e os representantes de cada instituição. O que for alterado aqui aparece na aba Membros da página do comitê.${admin() ? '' : EU.perfil === 'presidente' ? '' : ' Somente o presidente do comitê e o administrador podem alterar.'}</p>
      <div class="barra">${admin() ? `<select id="mb-comite" aria-label="Comitê">${COMITES.map(c => `<option value="${c.id}" ${c.id === COMITE ? 'selected' : ''}>${c.sigla} – ${esc(c.curto || c.nome)}</option>`).join('')}</select>` : `<b>${esc((porId[COMITE] || {}).sigla || '')}</b>`}
        <input type="search" id="mb-busca" placeholder="Buscar instituição ou pessoa…" aria-label="Buscar">
        <span id="mb-acoes"></span></div>
      <div id="mb-resumo"></div><div id="mb-lista"><div class="cartao"><div class="vazio">Carregando…</div></div></div>`;
    if ($('#mb-comite')) $('#mb-comite').onchange = e => { COMITE = e.target.value; carregar(); };
    $('#mb-busca').oninput = () => desenhar();
    carregar();
  }

  let DADOS = null;
  async function carregar() {
    const { $, api, esc } = P();
    try { DADOS = await api('membros?comite=' + encodeURIComponent(COMITE)); desenhar(); }
    catch (e) { $('#mb-lista').innerHTML = `<div class="cartao"><div class="vazio">${esc(e.message)}</div></div>`; }
  }

  function desenhar() {
    const { $, esc } = P(), d = DADOS; if (!d) return;
    const pode = d.podeEditar, cad = d.cadeiras;
    $('#mb-acoes').innerHTML = pode && cad.length ? '<button class="btn" id="mb-nova">+ Nova vaga</button>' : '';
    if (!cad.length) {
      $('#mb-resumo').innerHTML = '';
      $('#mb-lista').innerHTML = `<div class="cartao"><div class="vazio"><p>A composição deste comitê ainda não foi carregada no painel.</p>
        ${pode ? '<p>Carregue a partir da planilha "Composição Comitês – Atualização 2026" (já usada no site). Depois é só corrigir o que for preciso.</p><button class="btn" id="mb-importar">Carregar da planilha 2026</button>' : '<p>Peça ao presidente do comitê ou ao administrador para carregar.</p>'}</div></div>`;
      if ($('#mb-importar')) $('#mb-importar').onclick = importar;
      return;
    }
    const ocup = cad.filter(c => c.instituicao), tot = s => ocup.filter(c => c.segmento === s).length;
    const semRep = ocup.filter(c => !c.representantes.length).length;
    $('#mb-resumo').innerHTML = `<div class="resumo-mb"><span><b>${ocup.length}</b> vagas ocupadas</span>${SEGMENTOS.map(s => `<span><b>${tot(s)}</b> ${s.toLowerCase()}</span>`).join('')}<span><b>${cad.length - ocup.length}</b> em aberto</span>${semRep ? `<span class="alerta"><b>${semRep}</b> sem representante</span>` : ''}</div>`;
    const t = ($('#mb-busca').value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const casa = c => !t || [c.instituicao, String(c.numero), ...c.representantes.map(r => r.nome)].join(' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(t);
    const grupos = SEGMENTOS.concat(['']).map(s => [s, cad.filter(c => (c.segmento || '') === s && casa(c))]).filter(g => g[1].length);
    $('#mb-lista').innerHTML = grupos.map(([s, l]) => `<h2 class="sec">${esc(s || 'Sem segmento')}</h2><div class="cartao"><table class="responsiva tab-membros"><thead><tr><th>Cadeira</th><th>Instituição</th><th>Representantes</th>${pode ? '<th></th>' : ''}</tr></thead><tbody>
      ${l.map(c => `<tr data-id="${esc(c.id)}" class="${c.instituicao ? '' : 'aberta'}"><td><b>${c.numero}</b><div class="meta">${esc(c.vaga)}</div></td>
        <td>${c.instituicao ? esc(c.instituicao) : '<i>Vaga em aberto</i>'}</td>
        <td>${c.representantes.map(r => `<span class="rep" data-r="${esc(r.id)}">${esc(r.nome)}${r.funcao ? ` <small>(${esc(r.funcao)})</small>` : ''}${r.email ? ` <small class="mail" title="${esc(r.email)}">✉</small>` : ''}${pode ? `<button class="mini" data-a="editar-rep" title="Alterar">✎</button><button class="mini" data-a="excluir-rep" title="Excluir">×</button>` : ''}</span>`).join('') || (c.instituicao ? '<span class="meta">Sem representante</span>' : '')}</td>
        ${pode ? `<td class="acoes">${c.instituicao ? '<button class="btn peq" data-a="novo-rep">+ Representante</button>' : ''}<button class="btn peq linha" data-a="editar">Editar vaga</button><button class="btn peq vermelho" data-a="excluir">Excluir</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div>`).join('') || '<div class="cartao"><div class="vazio">Nada encontrado.</div></div>';
    if ($('#mb-nova')) $('#mb-nova').onclick = () => formVaga(null);
    ligar();
  }

  function ligar() {
    const { $, api, aviso } = P();
    $('#mb-lista').querySelectorAll('button[data-a]').forEach(b => b.onclick = async () => {
      const c = DADOS.cadeiras.find(x => x.id === b.closest('tr').dataset.id), a = b.dataset.a;
      const rEl = b.closest('.rep'), r = rEl ? c.representantes.find(x => x.id === rEl.dataset.r) : null;
      try {
        if (a === 'editar') return formVaga(c);
        if (a === 'novo-rep') return formRep(c, null);
        if (a === 'editar-rep') return formRep(c, r);
        if (a === 'excluir-rep') { if (!confirm(`Retirar ${r.nome} da cadeira ${c.numero} (${c.vaga})?`)) return; await api('membros/representante/' + r.id, { method: 'DELETE' }); aviso('Representante retirado.'); }
        if (a === 'excluir') { if (!confirm(`Excluir a vaga de ${c.vaga.toLowerCase()} da cadeira ${c.numero}${c.instituicao ? ' (' + c.instituicao + ')' : ''} e seus representantes?`)) return; await api('membros/cadeira/' + c.id, { method: 'DELETE' }); aviso('Vaga excluída.'); }
        carregar();
      } catch (e) { aviso(e.message, true); }
    });
  }

  async function importar() {
    const { api, aviso, carregarScript } = P();
    try {
      if (!window.COMPOSICAO) await carregarScript('../assets/js/composicao.js');
      const lista = ((window.COMPOSICAO || {})[COMITE] || {}).membros || [];
      if (!lista.length) return aviso('A planilha não tem membros deste comitê.', true);
      if (!confirm(`Carregar ${lista.length} vagas da planilha 2026 para este comitê?`)) return;
      const r = await api('membros/importar', { method: 'POST', body: { comite: COMITE, membros: lista } });
      aviso(r.vagas + ' vagas carregadas.'); carregar();
    } catch (e) { aviso(e.message, true); }
  }

  function modal(titulo, corpo, aoSalvar) {
    const { $, fecharModal } = P();
    document.body.style.overflow = 'hidden';
    const fundo = document.createElement('div'); fundo.className = 'fundo-modal';
    fundo.innerHTML = `<div class="modal"><h2>${titulo}</h2>${corpo}</div>`;
    const rod = document.createElement('div'); rod.className = 'rodape-modal';
    rod.innerHTML = '<button class="btn linha" id="mb-cancelar">Cancelar</button><button class="btn" id="mb-salvar">Salvar</button>';
    document.body.append(fundo, rod);
    $('#mb-cancelar').onclick = fecharModal;
    $('#mb-salvar').onclick = aoSalvar;
    setTimeout(() => { const i = fundo.querySelector('input,select'); if (i) i.focus(); }, 50);
  }

  function formVaga(c) {
    const { $, esc, api, aviso, fecharModal } = P(), novo = !c; c = c || {};
    const prox = novo ? Math.max(0, ...DADOS.cadeiras.map(x => x.numero)) + 1 : c.numero;
    modal(novo ? 'Nova vaga' : `Editar vaga – cadeira ${c.numero}`, `
      <div class="linha2"><div class="campo"><label for="mv-num">Número da cadeira</label><input type="number" id="mv-num" min="1" max="999" value="${prox}"></div>
        <div class="campo"><label for="mv-vaga">Vaga</label><select id="mv-vaga">${['Titular', 'Suplente'].map(v => `<option ${c.vaga === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
      <div class="campo"><label for="mv-seg">Segmento</label><select id="mv-seg"><option value="">Escolha…</option>${SEGMENTOS.map(s => `<option ${c.segmento === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="campo"><label for="mv-inst">Instituição</label><input type="text" id="mv-inst" maxlength="300" value="${esc(c.instituicao || '')}"><div class="ajuda">Deixe em branco se a vaga estiver em aberto.</div></div>`,
      async () => {
        const b = { comite: COMITE, numero: $('#mv-num').value, vaga: $('#mv-vaga').value, segmento: $('#mv-seg').value, instituicao: $('#mv-inst').value.trim() };
        try { novo ? await api('membros/cadeira', { method: 'POST', body: b }) : await api('membros/cadeira/' + c.id, { method: 'PUT', body: b }); fecharModal(); aviso('Vaga salva.'); carregar(); }
        catch (e) { aviso(e.message, true); }
      });
  }

  function formRep(c, r) {
    const { $, esc, api, aviso, fecharModal } = P(), novo = !r; r = r || {};
    modal(`${novo ? 'Novo representante' : 'Alterar representante'} – cadeira ${c.numero} (${esc(c.vaga)})`, `
      <p class="meta" style="margin-top:-6px">${esc(c.instituicao)}</p>
      <div class="campo"><label for="mr-nome">Nome completo</label><input type="text" id="mr-nome" maxlength="120" value="${esc(r.nome || '')}"></div>
      <div class="campo"><label for="mr-funcao">Cargo ou função</label><input type="text" id="mr-funcao" maxlength="80" value="${esc(r.funcao || '')}" placeholder="Ex.: Secretário de Meio Ambiente"><div class="ajuda">Opcional. Aparece entre parênteses no site.</div></div>
      <div class="campo"><label for="mr-email">E-mail (conta Google)</label><input type="email" id="mr-email" maxlength="200" value="${esc(r.email || '')}"><div class="ajuda">Opcional. Não aparece no site; serve para ligar a pessoa à cadeira quando ela entrar na Sala de Reuniões.</div></div>`,
      async () => {
        const b = { cadeira_id: c.id, nome: $('#mr-nome').value.trim(), funcao: $('#mr-funcao').value.trim(), email: $('#mr-email').value.trim() };
        try { novo ? await api('membros/representante', { method: 'POST', body: b }) : await api('membros/representante/' + r.id, { method: 'PUT', body: b }); fecharModal(); aviso('Representante salvo.'); carregar(); }
        catch (e) { aviso(e.message, true); }
      });
  }

  window.PAINEL_TELAS = Object.assign(window.PAINEL_TELAS || {}, { membros: telaMembros });
})();
