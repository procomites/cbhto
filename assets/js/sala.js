// Sala de Reuniões – login com Google, cadastro do participante e situação do vínculo com a cadeira.
(function () {
  'use strict';
  const CLIENTE = '377519154376-lh0g16j734b0cda5d9b4jhlt02ghn7r3.apps.googleusercontent.com';
  const el = document.getElementById('sala');
  const COMITES = window.COMITES || [];
  const porId = {}; COMITES.forEach(c => porId[c.id] = c);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const sigla = id => (porId[id] || {}).sigla || id;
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

  function telaEntrar() {
    el.innerHTML = `<div class="cartao-sala"><h2>Entre com a sua conta Google</h2>
      <p>A Sala de Reuniões é o espaço dos membros dos comitês para confirmar presença, registrar a participação nas reuniões, votar os pontos de pauta e assinar as listas de presença e as atas.</p>
      <ol class="passos"><li>Entre com a sua conta Google.</li><li>Complete o cadastro uma única vez: nome completo, entidade, CPF e data de nascimento.</li><li>O comitê confere e liga o seu cadastro à sua cadeira de titular ou suplente.</li></ol>
      <div id="g-botao" style="margin:22px 0 6px"></div><p id="sala-erro" class="erro" role="alert"></p>
      <p class="ajuda">Ao entrar, você concorda com a <a href="privacidade.html">Política de Privacidade</a>. Do Google recebemos somente o seu nome e e-mail.</p></div>`;
    botaoGoogle(document.getElementById('g-botao'));
  }

  function telaCadastro(editar) {
    const c = EST.cadastro || {};
    el.innerHTML = `<div class="cartao-sala"><div class="quem"><h2>${editar ? 'Alterar meus dados' : 'Complete o seu cadastro'}</h2><span class="ajuda">${esc(EST.email)}</span></div>
      <p class="ajuda" style="margin-top:0">Esses dados identificam você nas listas de presença e nas assinaturas. CPF e data de nascimento não são publicados.</p>
      <form id="f-cad" novalidate>
        <div><label for="c-nome">Nome completo</label><input id="c-nome" maxlength="120" autocomplete="name" value="${esc(c.nome || EST.nomeGoogle || '')}" required></div>
        <div><label for="c-ent">Entidade que representa</label><input id="c-ent" maxlength="200" value="${esc(c.entidade || '')}" placeholder="Ex.: Prefeitura Municipal de Porto Nacional" required></div>
        <div><label for="c-com">Comitê do qual você é membro</label><select id="c-com"><option value="">Não sou membro (participo como convidado)</option>${COMITES.map(x => `<option value="${x.id}" ${c.comite === x.id ? 'selected' : ''}>${x.sigla} – ${esc(x.curto || x.nome)}</option>`).join('')}</select>
          <div class="ajuda">Se você representa cadeiras em mais de um comitê, escolha um; o secretário de cada comitê faz a ligação com as demais.</div></div>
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
    document.getElementById('f-cad').onsubmit = async ev => {
      ev.preventDefault();
      const b = { nome: val('c-nome'), entidade: val('c-ent'), comite: val('c-com'), cpf: val('c-cpf'), manterCpf: !!c.cpf, nascimento: val('c-nasc'), telefone: val('c-tel'), aceite: document.getElementById('c-aceite').checked };
      try { EST = await api('cadastro', b); desenhar(); window.scrollTo(0, 0); } catch (e) { mostrarErro(e.message); }
    };
  }
  const val = id => document.getElementById(id).value.trim();

  function telaPainel() {
    const c = EST.cadastro, v = EST.vinculos || [];
    const vinc = v.length
      ? v.map(x => `<div class="vinc"><b>${esc(sigla(x.comite))} · Cadeira ${esc(x.numero)} – ${esc(x.vaga)}</b><br>${esc(x.instituicao)} <span class="ajuda">(${esc(x.segmento)})</span></div>`).join('')
      : c.comite ? `<div class="espera"><b>Aguardando vinculação.</b> O presidente ou o secretário do ${esc(sigla(c.comite))} vai ligar o seu cadastro à sua cadeira. Enquanto isso, você pode participar das reuniões normalmente.</div>`
        : '<div class="espera">Você está cadastrado(a) como <b>convidado(a)</b>: pode registrar presença nas reuniões, mas não vota.</div>';
    el.innerHTML = `<div class="cartao-sala"><div class="quem"><h2>Olá, ${esc(c.nome.split(' ')[0])}!</h2><span class="botoes"><button class="btn btn-sm btn-linha" id="b-editar">Alterar meus dados</button><button class="btn btn-sm btn-linha" id="b-sair">Sair</button></span></div>
        <dl><dt>Nome</dt><dd>${esc(c.nome)}</dd><dt>Entidade</dt><dd>${esc(c.entidade)}</dd><dt>E-mail</dt><dd>${esc(EST.email)}</dd><dt>CPF</dt><dd>${esc(c.cpf)}</dd></dl></div>
      <div class="cartao-sala"><h2>Minha cadeira</h2>${vinc}</div>
      <div class="cartao-sala"><h2>Reuniões</h2><p class="em-breve">Em breve, aqui aparecem as reuniões do seu comitê para confirmar presença, registrar a participação, votar e assinar.</p></div>`;
    document.getElementById('b-editar').onclick = () => telaCadastro(true);
    document.getElementById('b-sair').onclick = async () => { await api('sair', {}).catch(() => { }); if (window.google && google.accounts) google.accounts.id.disableAutoSelect(); EST = { logado: false }; desenhar(); };
  }

  function desenhar() {
    if (!EST || !EST.logado) return telaEntrar();
    if (!EST.cadastro) return telaCadastro(false);
    telaPainel();
  }

  api('eu').then(j => { EST = j; desenhar(); }).catch(() => { EST = { logado: false }; desenhar(); });
})();
