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
    if (!COMITE && admin()) { try { COMITE = sessionStorage.getItem('cbhto_mb_comite'); } catch { } if (!COMITES.some(c => c.id === COMITE)) COMITE = null; }
    if (!COMITE) COMITE = admin() ? COMITES[0].id : EU.comite;
    tela.innerHTML = `<h1>Membros</h1>
      <p class="sub">Cadeiras de titular e suplente e os representantes de cada instituição. O que for alterado aqui aparece na aba Membros da página do comitê.${admin() ? '' : EU.perfil === 'presidente' ? '' : ' Somente o presidente do comitê e o administrador podem alterar.'}</p>
      <div class="barra">${admin() ? `<select id="mb-comite" aria-label="Comitê">${COMITES.map(c => `<option value="${c.id}" ${c.id === COMITE ? 'selected' : ''}>${c.sigla} – ${esc(c.curto || c.nome)}</option>`).join('')}</select>` : `<b>${esc((porId[COMITE] || {}).sigla || '')}</b>`}
        <input type="search" id="mb-busca" placeholder="Buscar instituição ou pessoa…" aria-label="Buscar">
        <span id="mb-acoes"></span></div>
      <div id="mb-resumo"></div><div id="mb-cadastros"></div><div id="mb-lista"><div class="cartao"><div class="vazio">Carregando…</div></div></div>`;
    if ($('#mb-comite')) $('#mb-comite').onchange = e => { COMITE = e.target.value; try { sessionStorage.setItem('cbhto_mb_comite', COMITE); } catch { } carregar(); };
    $('#mb-busca').oninput = () => desenhar();
    carregar();
  }

  let DADOS = null, CADASTROS = [];
  async function carregar() {
    const { $, api, esc } = P();
    try {
      DADOS = await api('membros?comite=' + encodeURIComponent(COMITE));
      CADASTROS = DADOS.podeVincular ? await api('membros/cadastros?comite=' + encodeURIComponent(COMITE)).catch(() => []) : [];
      desenhar(); desenharCadastros();
    }
    catch (e) { $('#mb-lista').innerHTML = `<div class="cartao"><div class="vazio">${esc(e.message)}</div></div>`; }
  }

  // cadastros feitos na Sala de Reuniões por quem indicou este comitê
  function desenharCadastros() {
    const { $, esc, admin } = P(), el = $('#mb-cadastros'); if (!el) return;
    const pend = CADASTROS.filter(k => !k.vinculado), feitos = CADASTROS.filter(k => k.vinculado);
    if (!CADASTROS.length) { el.innerHTML = ''; return; }
    const tab = l => `<table class="responsiva"><thead><tr><th>Nome</th><th>Entidade</th><th>E-mail</th><th>CPF</th>${admin() ? '<th>Nascimento</th>' : ''}<th></th></tr></thead><tbody>
      ${l.map(k => `<tr data-email="${esc(k.email)}"><td><b>${esc(k.nome)}</b><div class="meta">Cadastro em ${new Date(k.criado_em).toLocaleDateString('pt-BR')}</div></td><td>${esc(k.entidade)}</td><td>${esc(k.email)}</td><td>${esc(k.cpf)}</td>${admin() ? `<td>${esc((k.nascimento || '').split('-').reverse().join('/'))}</td>` : ''}
        <td class="acoes">${k.vinculado ? '<span class="selo publicado">Vinculado</span>' : '<button class="btn peq verde" data-a="vincular">Vincular à cadeira</button><button class="btn peq linha perigo" data-a="nao-membro" title="Retira este comitê do cadastro da pessoa: ela continua podendo participar como convidada, sem voto">Não é membro</button>'}</td></tr>`).join('')}</tbody></table>`;
    el.innerHTML = (pend.length ? `<h2 class="sec">Cadastros aguardando vinculação <span class="leve">(${pend.length})</span></h2>
      <p class="sub" style="margin-top:-4px">Pessoas que entraram na Sala de Reuniões e indicaram este comitê, mas cujo e-mail ainda não está ligado a nenhuma cadeira. Ligue cada uma à cadeira correspondente.</p><div class="cartao">${tab(pend)}</div>` : '') +
      (feitos.length ? `<details class="cartao" style="padding:10px 14px;margin-bottom:14px"><summary><b>Cadastros já vinculados (${feitos.length})</b></summary>${tab(feitos)}</details>` : '');
    el.querySelectorAll('button[data-a=vincular]').forEach(b => b.onclick = () => formVincular(CADASTROS.find(k => k.email === b.closest('tr').dataset.email)));
    // quem marcou este comitê sem ter cadeira de titular ou suplente: a mesa retira o comitê do cadastro
    el.querySelectorAll('button[data-a=nao-membro]').forEach(b => b.onclick = async () => {
      const k = CADASTROS.find(x => x.email === b.closest('tr').dataset.email), sig = (P().porId[COMITE] || {}).sigla || COMITE.toUpperCase();
      if (!confirm(`${k.nome} não tem cadeira de titular ou suplente no ${sig}?\n\nO ${sig} será retirado do cadastro dessa pessoa. Ela continua podendo registrar presença nas reuniões como convidada, sem voto.`)) return;
      try { await P().api('membros/nao-membro', { method: 'POST', body: { email: k.email, comite: COMITE } }); P().aviso(`${k.nome} retirado(a) dos cadastros do ${sig}.`); carregar(); }
      catch (e) { P().aviso(e.message, true); }
    });
  }

  function formVincular(k) {
    const { $, esc, api, aviso, fecharModal } = P();
    const cads = DADOS.cadeiras.filter(c => c.instituicao);
    const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    // sugestão: representante com o mesmo nome ou cadeira da mesma entidade
    let sug = null;
    for (const c of cads) for (const r of c.representantes) if (!sug && norm(r.nome) === norm(k.nome)) sug = { c, r };
    if (!sug) { const e = norm(k.entidade); const c = cads.find(c => e && (norm(c.instituicao).includes(e) || e.includes(norm(c.instituicao)))); if (c) sug = { c, r: null }; }
    modal(`Vincular ${esc(k.nome)}`, `
      <p class="meta" style="margin-top:-6px">${esc(k.entidade)} · ${esc(k.email)}</p>
      <div class="campo"><label for="vk-cad">Cadeira</label><select id="vk-cad"><option value="">Escolha…</option>${cads.map(c => `<option value="${c.id}" ${sug && sug.c.id === c.id ? 'selected' : ''}>${c.numero} ${esc(c.vaga)} – ${esc(c.instituicao)}</option>`).join('')}</select></div>
      <div class="campo"><label for="vk-rep">Quem é essa pessoa na lista</label><select id="vk-rep"></select><div class="ajuda">Escolha o nome correspondente na lista da cadeira, ou inclua como nova pessoa.</div></div>
      ${sug ? '<div class="aviso-box">Sugestão encontrada pelo nome ou pela entidade. Confira antes de salvar.</div>' : ''}`,
      async () => {
        const cid = $('#vk-cad').value, rid = $('#vk-rep').value;
        if (!cid) return aviso('Escolha a cadeira.', true);
        try { await api('membros/vincular', { method: 'POST', body: rid ? { email: k.email, representante_id: rid } : { email: k.email, cadeira_id: cid } }); fecharModal(); aviso(k.nome + ' vinculado(a) à cadeira.'); carregar(); }
        catch (e) { aviso(e.message, true); }
      });
    const preencher = () => {
      const c = cads.find(x => x.id === $('#vk-cad').value);
      $('#vk-rep').innerHTML = `<option value="">Incluir como nova pessoa: ${esc(k.nome)}</option>` + (c ? c.representantes.map(r => `<option value="${r.id}" ${(sug && sug.r && sug.r.id === r.id) ? 'selected' : ''} ${r.email && r.email.toLowerCase() !== k.email ? 'disabled' : ''}>${esc(r.nome)}${r.email ? ' – já ligado a ' + esc(r.email) : ''}</option>`).join('') : '');
    };
    $('#vk-cad').onchange = preencher; preencher();
  }

  function desenhar() {
    const { $, esc } = P(), d = DADOS; if (!d) return;
    const pode = d.podeEditar, cad = d.cadeiras;
    $('#mb-acoes').innerHTML = (pode && cad.length ? '<button class="btn" id="mb-nova">+ Nova vaga</button> ' : '') +
      `<a class="btn linha" href="/membros-imprimir.html?c=${encodeURIComponent(COMITE)}" target="_blank" rel="noopener">Imprimir lista</a> <a class="btn linha" href="/membros-imprimir.html?c=todos" target="_blank" rel="noopener">Imprimir todos</a>`;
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
        <td>${c.representantes.map(r => `<span class="rep" data-r="${esc(r.id)}">${esc(r.nome)}${r.funcao ? ` <small>(${esc(r.funcao)})</small>` : ''}${r.cadastrado ? ` <small class="ok" title="Cadastrado na Sala de Reuniões (${esc(r.email)})">✔</small>` : r.email ? ` <small class="mail" title="${esc(r.email)} – ainda não entrou na Sala de Reuniões">✉</small>` : ''}${pode ? `<button class="mini" data-a="editar-rep" title="Alterar">✎</button><button class="mini" data-a="excluir-rep" title="Excluir">×</button>` : ''}</span>`).join('') || (c.instituicao ? '<span class="meta">Sem representante</span>' : '')}</td>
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
      <div class="campo"><label for="mr-email">E-mail (conta Google)</label><input type="email" id="mr-email" maxlength="200" value="${esc(r.email || '')}"><div class="ajuda">Opcional. Não aparece no site; serve para ligar a pessoa à cadeira quando ela entrar na Sala de Reuniões.</div></div>
      <div class="campo"><label for="mr-cpf">CPF</label><input type="text" id="mr-cpf" inputmode="numeric" maxlength="14" autocomplete="off" placeholder="${r.cpf ? 'Já informado: ' + esc(r.cpf) : '000.000.000-00'}">
        <div class="ajuda">Opcional. Aparece só de forma parcial (***.982.247-**) na lista de presença das reuniões; o número completo não é mostrado em nenhuma tela.${r.cpf ? ' Deixe em branco para manter o atual.' : ''}</div>
        ${r.cpf ? '<label class="ajuda" style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" id="mr-cpf-rem"> Remover o CPF</label>' : ''}</div>`,
      async () => {
        const b = { cadeira_id: c.id, nome: $('#mr-nome').value.trim(), funcao: $('#mr-funcao').value.trim(), email: $('#mr-email').value.trim(), cpf: $('#mr-cpf').value.trim(), removerCpf: !!($('#mr-cpf-rem') && $('#mr-cpf-rem').checked) };
        try { novo ? await api('membros/representante', { method: 'POST', body: b }) : await api('membros/representante/' + r.id, { method: 'PUT', body: b }); fecharModal(); aviso('Representante salvo.'); carregar(); }
        catch (e) { aviso(e.message, true); }
      });
  }

  window.PAINEL_TELAS = Object.assign(window.PAINEL_TELAS || {}, { membros: telaMembros });
})();
