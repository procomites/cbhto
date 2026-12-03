// Sala de Reuniões – login com Google, cadastro do participante e situação do vínculo com a cadeira.
(function () {
  'use strict';
  const CLIENTE = '377519154376-lh0g16j734b0cda5d9b4jhlt02ghn7r3.apps.googleusercontent.com';
  const el = document.getElementById('sala');
  const COMITES = window.COMITES || [];
  const porId = {}; COMITES.forEach(c => porId[c.id] = c);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const sigla = id => id === 'cbhto' ? 'CBHTO' : (porId[id] || {}).sigla || id;
  let EST = null;

  async function api(rota, corpo) {
    const op = corpo ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-cbhto-sala': '1' }, body: JSON.stringify(corpo) } : {};
    const r = await fetch('/api/sala/' + rota, Object.assign({ credentials: 'same-origin' }, op));
    let j = {}; try { j = await r.json(); } catch { }
    if (!r.ok) throw new Error(j.erro || 'Erro ' + r.status);
    return j;
  }

  function botaoGoogle(alvo) {
    (function iniciar(n) {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.initialize({ client_id: CLIENTE, callback: async resp => {
          try { EST = await api('entrar', { credential: resp.credential }); desenhar(); } catch (e) { mostrarErro(e.message); }
        }, ux_mode: 'popup' });
        google.accounts.id.renderButton(alvo, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR' });
      } else if (n < 50) setTimeout(() => iniciar(n + 1), 200);
      else alvo.innerHTML = '<p class="erro">Não foi possível carregar o botão do Google. Verifique a conexão e recarregue a página.</p>';
    })(0);
  }
  function mostrarErro(msg) { const e = document.getElementById('sala-erro'); if (e) e.textContent = msg; else alert(msg); }

  // ---------- QR Code e link da reunião ----------
  const ARMAZ = 'cbhto_presenca';
  const tiquete = () => { try { const t = JSON.parse(sessionStorage.getItem(ARMAZ) || 'null'); return t && t.ate > Date.now() ? t : null; } catch { return null; } };
  const fmtData = d => d ? d.split('-').reverse().join('/') : '';
  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const diaSemana = d => DIAS[new Date(d + 'T12:00:00').getDay()];
  let FOCO = null, RESULTADO = null;
  async function lerEndereco() {
    const q = new URLSearchParams(location.search);
    if (q.get('r')) FOCO = q.get('r').trim().toLowerCase().slice(0, 60);
    if (q.get('p')) {
      try {
        const j = await api('tiquete', { codigo: q.get('p') });
        sessionStorage.setItem(ARMAZ, JSON.stringify({ t: j.tiquete, reuniao: j.reuniao, ate: Date.now() + 29 * 60e3 }));
      } catch (e) { RESULTADO = { erro: e.message }; }
    }
    if (q.get('p') || q.get('r')) history.replaceState(null, '', location.pathname);
  }
  function avisoTiquete() {
    const t = tiquete(); if (!t) return '';
    return `<div class="espera"><b>Registro de presença:</b> ${esc(t.reuniao.titulo)} (${esc(sigla(t.reuniao.comite))}). Entre e complete o cadastro para confirmar a sua presença.</div>`;
  }
  async function concluirPresenca() {
    const t = tiquete(); if (!t) return;
    try { const r = await api('presenca', { tiquete: t.t }); RESULTADO = { ok: true, reuniao: r.reuniao, cadeira: r.cadeira }; }
    catch (e) { RESULTADO = { erro: e.message }; }
    sessionStorage.removeItem(ARMAZ);
  }
  function cartaoResultado() {
    if (!RESULTADO) return '';
    const r = RESULTADO; RESULTADO = null;
    if (r.erro) return `<div class="cartao-sala resultado erro-box" role="alert"><h2>Presença não registrada</h2><p>${esc(r.erro)}</p></div>`;
    const c = r.cadeira;
    return `<div class="cartao-sala resultado ok-box" role="status"><h2>Presença registrada</h2><p><b>${esc(r.reuniao.titulo)}</b> – ${esc(sigla(r.reuniao.comite))}</p>
      <p>${c ? `Você está na lista como <b>${esc(c.vaga.toLowerCase())}</b> da cadeira ${esc(c.numero)} (${esc(c.instituicao)}).` : 'Você está na lista como <b>convidado(a)</b>: participa da reunião, mas não vota.'}</p>
      <p class="ajuda">Registrado em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</p></div>`;
  }

  async function desenharReunioes() {
    const alvo = document.getElementById('lista-reunioes'); if (!alvo) return;
    let lista = [];
    try { lista = await api('reunioes'); } catch (e) { alvo.innerHTML = `<p class="erro">${esc(e.message)}</p>`; return; }
    if (FOCO && !lista.some(r => r.id === FOCO || r.apelido === FOCO)) { try { const r = await api('reuniao/' + encodeURIComponent(FOCO)); if (['agendada', 'aberta'].includes(r.status)) lista.unshift(r); } catch { } }
    if (!lista.length) { alvo.innerHTML = '<p class="em-breve">Nenhuma reunião agendada no momento. Quando o comitê marcar a próxima, ela aparece aqui para você confirmar presença.</p>'; return; }
    alvo.innerHTML = lista.map(r => `<article class="reuniao ${r.id === FOCO || r.apelido === FOCO ? 'foco' : ''}" data-id="${esc(r.id)}">
        <div class="r-data"><b>${esc(r.data.slice(8))}</b><span>${esc(['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+r.data.slice(5, 7) - 1])}</span></div>
        <div class="r-info"><span class="r-comite">${esc(sigla(r.comite))} · Reunião ${esc(r.tipo || '').toLowerCase()}${r.status === 'aberta' ? ' · <em class="ao-vivo">acontecendo agora</em>' : ''}</span>
          <h3>${esc(r.titulo)}</h3>
          <p class="ajuda">${esc(diaSemana(r.data))}, ${fmtData(r.data)}${r.hora ? ' às ' + esc(r.hora) : ''}${r.local ? ' · ' + esc(r.local) : ''}</p>
          ${r.link ? `<p><a href="${esc(r.link)}" target="_blank" rel="noopener">Link da reunião on-line</a></p>` : ''}
          ${r.pauta ? `<details><summary>Pauta</summary><div class="pauta">${/<[a-z][\s\S]*>/i.test(r.pauta) ? r.pauta : esc(r.pauta).replace(/\n/g, '<br>')}</div></details>` : ''}
          ${r.presente ? `<p class="presente">✔ Presença registrada</p>${r.status === 'aberta' ? `<div class="votacao-box" data-vr="${esc(r.id)}"><p class="ajuda">Carregando a votação…</p></div>` : ''}` :`${r.status === 'aberta' ? '' : `<div class="botoes rsvp"><span>Vai participar?</span>
            <button class="btn btn-sm ${r.resposta === 'sim' ? 'btn-azul' : 'btn-linha'}" data-resp="sim" aria-pressed="${r.resposta === 'sim'}">Vou participar</button>
            <button class="btn btn-sm ${r.resposta === 'nao' ? 'btn-azul' : 'btn-linha'}" data-resp="nao" aria-pressed="${r.resposta === 'nao'}">Não poderei</button></div>`}
            ${r.status === 'aberta' ? '<div class="botoes" style="margin-top:10px"><button class="btn btn-azul" data-presenca="1">Registrar minha presença</button></div><p class="ajuda">Na reunião presencial, você também pode ler o QR Code projetado.</p>' : ''}`}
        </div></article>`).join('');
    alvo.querySelectorAll('button[data-resp]').forEach(b => b.onclick = async () => {
      const id = b.closest('.reuniao').dataset.id;
      try { await api('responder', { reuniao: id, resposta: b.dataset.resp }); FOCO = id; desenharReunioes(); }
      catch (e) { alert(e.message); }
    });
    atualizarVotacoes();
    const foco = alvo.querySelector('.reuniao.foco');
    if (foco && !desenharReunioes.rolou) { desenharReunioes.rolou = true; foco.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    alvo.querySelectorAll('button[data-presenca]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { const r = await api('presenca', { reuniao: b.closest('.reuniao').dataset.id }); RESULTADO = { ok: true, reuniao: r.reuniao, cadeira: r.cadeira }; }
      catch (e) { RESULTADO = { erro: e.message }; }
      telaPainel(); window.scrollTo(0, 0);
    });
  }

  // ---------- votação ao vivo (atualiza a cada 4 s enquanto houver reunião aberta com presença registrada) ----------
  const NOME_VOTO = { favor: 'A favor', contra: 'Contra', abstencao: 'Abstenção' };
  async function atualizarVotacoes() {
    const caixas = document.querySelectorAll('.votacao-box');
    for (const cx of caixas) {
      let d; try { d = await api('votacao/' + encodeURIComponent(cx.dataset.vr)); } catch { continue; }
      const chave = JSON.stringify(d); if (cx.dataset.chave === chave) continue; cx.dataset.chave = chave;
      if (!d.aberta) { cx.innerHTML = ''; continue; }
      const ult = d.ultima ? `<p class="ajuda">Última votação: <b>${esc(d.ultima.titulo)}</b> – ${esc(d.ultima.resultado)} (${d.ultima.favor} a favor, ${d.ultima.contra} contra, ${d.ultima.abstencao} abstenções)</p>` : '';
      if (!d.votacao) { cx.innerHTML = `<p class="ajuda">Nenhum ponto em votação agora. Quando o presidente abrir uma votação, ela aparece aqui.</p>${ult}`; continue; }
      const v = d.votacao;
      cx.innerHTML = `<div class="em-votacao"><span class="r-comite">Em votação · item ${v.ordem}</span><h4>${esc(v.titulo)}</h4>
        ${d.podeVotar ? `<div class="botoes votos">${Object.entries(NOME_VOTO).map(([k, n]) => `<button class="btn ${d.meuVoto === k ? 'btn-azul' : 'btn-linha'} voto-${k}" data-voto="${k}" aria-pressed="${d.meuVoto === k}">${n}</button>`).join('')}</div>
          <p class="ajuda">${d.meuVoto === 'outro' ? 'O voto desta cadeira já foi registrado por outro representante.' : d.meuVoto ? `Seu voto: <b>${NOME_VOTO[d.meuVoto]}</b>. Você pode mudar até o presidente encerrar a votação.${d.meuCodigo ? `<br>Código do seu voto: <b>${esc(d.meuCodigo)}</b> (confira em <a href="validar?c=${encodeURIComponent(d.meuCodigo)}" target="_blank" rel="noopener">validar</a>)` : ''}` : 'Escolha o seu voto.'}</p>`
          : `<p class="ajuda">${esc(d.motivo)}</p>`}</div>${ult}`;
      cx.querySelectorAll('button[data-voto]').forEach(b => b.onclick = async () => {
        cx.querySelectorAll('button').forEach(x => x.disabled = true);
        try { await api('votar', { votacao: v.id, voto: b.dataset.voto }); } catch (e) { alert(e.message); }
        cx.dataset.chave = ''; atualizarVotacoes();
      });
    }
  }
  setInterval(() => { if (document.querySelector('.votacao-box')) atualizarVotacoes(); }, 4000);

  function telaEntrar() {
    el.innerHTML = `${cartaoResultado()}<div class="cartao-sala">${avisoTiquete()}<h2>Entre com a sua conta Google</h2>
      <p>A Sala de Reuniões é o espaço dos membros dos comitês para confirmar presença, registrar a participação nas reuniões, votar os pontos de pauta e assinar as listas de presença e as atas.</p>
      <ol class="passos"><li>Entre com a sua conta Google.</li><li>Complete o cadastro uma única vez: nome completo, entidade, CPF e data de nascimento.</li><li>O comitê confere e liga o seu cadastro à sua cadeira de titular ou suplente.</li></ol>
      <div id="g-botao" style="margin:22px 0 6px"></div><p id="sala-erro" class="erro" role="alert"></p>
      <p class="ajuda">Ao entrar, você concorda com a <a href="privacidade.html">Política de Privacidade</a>. Do Google recebemos somente o seu nome e e-mail.</p></div>`;
    botaoGoogle(document.getElementById('g-botao'));
  }

  function telaCadastro(editar) {
    const c = EST.cadastro || {};
    // comitês já marcados no cadastro + os das cadeiras às quais o secretário já ligou a pessoa
    const meus = [...new Set((c.comites || (c.comite ? [c.comite] : [])).concat((EST.vinculos || []).map(x => x.comite)))];
    el.innerHTML = `<div class="cartao-sala"><div class="quem"><h2>${editar ? 'Alterar meus dados' : 'Complete o seu cadastro'}</h2><span class="conta"><span class="ajuda">${esc(EST.email)}</span> <button type="button" class="link-btn" id="c-trocar">Não é você? Entrar com outra conta</button></span></div>
      <p class="ajuda" style="margin-top:0">Esses dados identificam você nas listas de presença e nas assinaturas. CPF e data de nascimento não são publicados.</p>
      <form id="f-cad" novalidate>
        <div><label for="c-nome">Nome completo</label><input id="c-nome" maxlength="120" autocomplete="name" value="${esc(c.nome || EST.nomeGoogle || '')}" required></div>
        <div><label for="c-ent">Entidade que representa</label><input id="c-ent" maxlength="200" value="${esc(c.entidade || '')}" placeholder="Ex.: Prefeitura Municipal de Porto Nacional" required>
          <div class="ajuda">Se representa entidades diferentes em cada comitê, escreva a principal. Na lista de presença de cada reunião aparece a instituição da sua cadeira naquele comitê.</div></div>
        <fieldset class="c-comites"><legend>Comitês dos quais você é membro</legend>
          <div class="ajuda" style="margin-top:0">Marque todos os comitês em que você tem cadeira (titular ou suplente). Se não for membro de nenhum, deixe em branco: você participa como convidado(a).</div>
          <div class="opcoes">${COMITES.map(x => `<label><input type="checkbox" name="c-com" value="${x.id}" ${meus.includes(x.id) ? 'checked' : ''}> <b>${x.sigla}</b> – ${esc(x.curto || x.nome)}</label>`).join('')}</div></fieldset>
        <div class="duas"><div><label for="c-cpf">CPF</label><input id="c-cpf" inputmode="numeric" maxlength="14" autocomplete="off" placeholder="${c.cpf ? esc(c.cpf) + ' (manter)' : '000.000.000-00'}"></div>
          <div><label for="c-nasc">Data de nascimento</label><input id="c-nasc" type="date" value="${esc(c.nascimento || '')}" required></div></div>
        <div><label for="c-tel">Telefone (WhatsApp)</label><input id="c-tel" inputmode="tel" maxlength="20" value="${esc(c.telefone || '')}" placeholder="(63) 90000-0000"><div class="ajuda">Opcional.</div></div>
        <label class="aceite"><input type="checkbox" id="c-aceite" ${editar ? 'checked' : ''}> <span>Li e concordo com a <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a> e autorizo o uso destes dados para o registro das reuniões do comitê.</span></label>
        <p id="sala-erro" class="erro" role="alert"></p>
        <div class="botoes"><button class="btn btn-azul" type="submit">Salvar cadastro</button>${editar ? '<button class="btn btn-linha" type="button" id="c-cancelar">Cancelar</button>' : ''}</div>
      </form></div>`;
    const cpf = document.getElementById('c-cpf');
    cpf.oninput = () => { let d = cpf.value.replace(/\D/g, '').slice(0, 11); cpf.value = d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); };
    if (editar) document.getElementById('c-cancelar').onclick = desenhar;
    document.getElementById('c-trocar').onclick = sair;
    document.getElementById('f-cad').onsubmit = async ev => {
      ev.preventDefault();
      const b = { nome: val('c-nome'), entidade: val('c-ent'), comites: [...document.querySelectorAll('input[name=c-com]:checked')].map(x => x.value), cpf: val('c-cpf'), manterCpf: !!c.cpf, nascimento: val('c-nasc'), telefone: val('c-tel'), aceite: document.getElementById('c-aceite').checked };
      try { EST = await api('cadastro', b); desenhar(); window.scrollTo(0, 0); } catch (e) { mostrarErro(e.message); }
    };
  }
  const val = id => document.getElementById(id).value.trim();

  function telaPainel() {
    const c = EST.cadastro, v = EST.vinculos || [];
    // membro de vários comitês: mostra cada cadeira ligada e, à parte, os comitês marcados que ainda aguardam a ligação
    const ligados = new Set(v.map(x => x.comite)), falta = (c.comites || []).filter(x => !ligados.has(x));
    const vinc = (v.length || falta.length)
      ? v.map(x => `<div class="vinc"><b>${esc(sigla(x.comite))} · Cadeira ${esc(x.numero)} – ${esc(x.vaga)}</b><br>${esc(x.instituicao)} <span class="ajuda">(${esc(x.segmento)})</span></div>`).join('')
        + (falta.length ? `<div class="espera"><b>Aguardando vinculação: ${falta.map(x => esc(sigla(x))).join(', ')}.</b> O presidente ou o secretário ${falta.length > 1 ? 'de cada comitê' : 'do ' + esc(sigla(falta[0]))} vai ligar o seu cadastro à sua cadeira. Enquanto isso, você pode participar das reuniões normalmente.</div>` : '')
      : '<div class="espera">Você está cadastrado(a) como <b>convidado(a)</b>: pode registrar presença nas reuniões, mas não vota.</div>';
    el.innerHTML = `<div class="cartao-sala"><div class="quem"><h2>Olá, ${esc(c.nome.split(' ')[0])}!</h2><span class="botoes"><button class="btn btn-sm btn-linha" id="b-editar">Alterar meus dados</button><button class="btn btn-sm btn-linha" id="b-sair">Sair</button></span></div>
        <dl><dt>Nome</dt><dd>${esc(c.nome)}</dd><dt>Entidade</dt><dd>${esc(c.entidade)}</dd><dt>E-mail</dt><dd>${esc(EST.email)}</dd><dt>CPF</dt><dd>${esc(c.cpf)}</dd></dl></div>
      <div class="cartao-sala" id="cartao-atas" hidden><h2>Listas de presença assinadas</h2><div id="lista-atas"></div></div>
      <div class="cartao-sala"><h2>Minha cadeira</h2>${vinc}</div>
      <div class="cartao-sala"><h2>Reuniões</h2><div id="lista-reunioes"><p class="ajuda">Carregando…</p></div></div>`;
    el.insertAdjacentHTML('afterbegin', cartaoResultado());
    document.getElementById('b-editar').onclick = () => telaCadastro(true);
    document.getElementById('b-sair').onclick = sair;
    desenharAtas();
    desenharReunioes();
  }

  // ---------- Fase 2: assinatura da lista de presença ----------
  const dataHora = iso => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  async function desenharAtas() {
    const cx = document.getElementById('cartao-atas'), alvo = document.getElementById('lista-atas'); if (!alvo) return;
    let l = []; try { l = await api('assinaturas'); } catch { return; }
    cx.hidden = !l.length; if (!l.length) return;
    alvo.innerHTML = l.map(a => `<article class="ata ${a.apelido === FOCO ? 'foco' : ''}" data-ata="${esc(a.id)}">
      <span class="r-comite">${esc(sigla(a.comite))} · ${fmtData(a.data)} · ${esc(a.reuniao)}</span>
      <h3>${esc(a.titulo)}</h3>
      ${a.assinatura ? `<p class="presente">✔ Lista assinada com a sua presença em ${dataHora(a.quando)}</p><p class="ajuda">Código da sua assinatura: <b>${esc(a.assinatura)}</b> · <a href="validar?c=${encodeURIComponent(a.assinatura)}">conferir</a></p>`
        : a.status === 'assinatura' ? `<label class="aceite"><input type="checkbox" data-aceite> Confirmo que participei desta reunião e assino a lista de presença com a minha conta Google.</label>
          <div class="botoes" style="margin-top:8px"><button class="btn btn-azul" data-assinar disabled>Assinar a lista de presença</button></div>`
        : '<p class="ajuda">As assinaturas desta lista já foram encerradas.</p>'}
      ${a.status === 'fechada' ? `<p class="ajuda">Documento <b>${esc(a.codigo)}</b> · <a href="validar?c=${encodeURIComponent(a.codigo)}">ver lista assinada</a></p>` : ''}</article>`).join('');
    alvo.querySelectorAll('[data-aceite]').forEach(c => c.onchange = () => { c.closest('.ata').querySelector('[data-assinar]').disabled = !c.checked; });
    alvo.querySelectorAll('[data-assinar]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await api('assinar', { ata: b.closest('.ata').dataset.ata }); desenharAtas(); }
      catch (e) { alert(e.message); b.disabled = false; }
    });
    const f = alvo.querySelector('.ata.foco'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function sair() {
    await api('sair', {}).catch(() => { });
    if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
    EST = { logado: false }; desenhar(); window.scrollTo(0, 0);
  }

  async function desenhar() {
    if (!EST || !EST.logado) return telaEntrar();
    if (!EST.cadastro) return telaCadastro(false);
    if (tiquete()) await concluirPresenca();
    telaPainel();
  }

  lerEndereco().then(() => api('eu')).then(j => { EST = j; desenhar(); }).catch(() => { EST = { logado: false }; desenhar(); });
})();
