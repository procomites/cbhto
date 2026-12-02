// Login com conta Google (Sala de Reuniões).
// O ID do cliente é público (aparece no botão do site); não há chave secreta envolvida.
export const GOOGLE_CLIENT_ID = '377519154376-lh0g16j734b0cda5d9b4jhlt02ghn7r3.apps.googleusercontent.com';

// Confere o "crachá" (ID token) devolvido pelo botão do Google e retorna { email, nome, foto } ou null.
export async function verificarGoogle(credencial, env) {
  if (!credencial || typeof credencial !== 'string' || credencial.length > 4096) return null;
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credencial));
  if (!r.ok) return null;
  const t = await r.json();
  const cliente = (env && env.GOOGLE_CLIENT_ID) || GOOGLE_CLIENT_ID;
  if (t.aud !== cliente) return null;
  if (t.iss !== 'accounts.google.com' && t.iss !== 'https://accounts.google.com') return null;
  if (!t.exp || Number(t.exp) < Date.now() / 1000) return null;
  if (String(t.email_verified) !== 'true') return null;
  return { email: String(t.email || '').toLowerCase(), nome: String(t.name || '').slice(0, 120), foto: String(t.picture || '') };
}
