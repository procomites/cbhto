// Página de teste do login Google (mantém o ID do cliente ativo).
(function () {
  const CLIENTE = '377519154376-lh0g16j734b0cda5d9b4jhlt02ghn7r3.apps.googleusercontent.com';
  const elUltimo = document.getElementById('ultimo-teste');
  const elRes = document.getElementById('resultado-teste');
  const dataBR = iso => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Araguaina', dateStyle: 'long', timeStyle: 'short' });

  function mostrarUltimo(iso) {
    if (!iso) { elUltimo.textContent = 'Ainda não há teste registrado.'; return; }
    const dias = Math.floor((Date.now() - new Date(iso)) / 864e5);
    const resta = 180 - dias;
    elUltimo.innerHTML = `Último teste: <b>${dataBR(iso)}</b> (há ${dias} ${dias === 1 ? 'dia' : 'dias'}). ` +
      (resta > 30 ? `Faltam cerca de ${resta} dias para o prazo de 6 meses.` : `<b style="color:#b3261e">Atenção: faltam ${Math.max(resta, 0)} dias para o prazo de 6 meses.</b>`);
  }

  fetch('/api/sala/teste-login').then(r => r.json()).then(j => mostrarUltimo(j.quando))
    .catch(() => { elUltimo.textContent = 'Não foi possível consultar o último teste.'; });

  async function aoEntrar(resp) {
    elRes.textContent = 'Conferindo o login…';
    try {
      const r = await fetch('/api/sala/teste-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: resp.credential }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro || 'Falha no teste.');
      elRes.innerHTML = `<b style="color:#1b6e3a">Login funcionando.</b> Teste registrado${j.nome ? ' por ' + j.nome.replace(/[<>&]/g, '') : ''}.`;
      mostrarUltimo(j.quando);
    } catch (e) { elRes.textContent = 'Erro: ' + e.message; }
  }

  (function iniciar(n) {
    if (window.google && google.accounts && google.accounts.id) {
      google.accounts.id.initialize({ client_id: CLIENTE, callback: aoEntrar, auto_select: false, ux_mode: 'popup' });
      google.accounts.id.renderButton(document.getElementById('botao-google'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'pt-BR' });
    } else if (n < 50) setTimeout(() => iniciar(n + 1), 200);
    else elRes.textContent = 'Não foi possível carregar o botão do Google. Verifique a conexão.';
  })(0);
})();
