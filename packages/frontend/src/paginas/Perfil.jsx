import { useState, useEffect } from 'react';
import { useRouter } from '@/componentes/navegacao';
import AppNav from '@/componentes/AppNav';
import { apiFetch } from '@/legado/api';

export default function PerfilPage() {
  const [usuario, setUsuario] = useState(null);
  const router = useRouter();

  useEffect(() => { checkAuth(); }, []);

  async function checkAuth() {
    const res = await apiFetch('/api/auth/check');
    const data = await res.json();
    if (!data.authenticated) { router.push('/login'); return; }
    setUsuario(data.servidor);
  }

  if (!usuario) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-line border-t-navy"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <AppNav usuario={usuario} />

      <main className="px-4 py-5 max-w-2xl mx-auto space-y-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{usuario.nome}</h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {usuario.papel === 'admin' ? 'Administrador' : 'Usuário'} da escala, diretoria {usuario.diretoria}
          </p>
        </div>

        {/* Dados do Perfil */}
        <section className="cartao p-5">
          <h2 className="font-semibold mb-4">Dados</h2>
          <dl className="grid sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-ink-muted mb-0.5">Nome</dt>
              <dd className="font-medium">{usuario.nome}</dd>
            </div>
            <div>
              <dt className="text-ink-muted mb-0.5">Email</dt>
              <dd>{usuario.email || '—'}</dd>
            </div>
            <div>
              <dt className="text-ink-muted mb-0.5">Diretoria</dt>
              <dd>{usuario.diretoria}</dd>
            </div>
            <div>
              <dt className="text-ink-muted mb-0.5">Papel</dt>
              <dd>
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${usuario.papel === 'admin' ? 'bg-navy text-white' : 'bg-paper border border-line text-ink'}`}>
                  {usuario.papel === 'admin' ? 'Administrador' : 'Usuário'}
                </span>
              </dd>
            </div>
          </dl>
        </section>

        {/* Acesso: no Fabric não há senha do app; entra-se com a conta Microsoft do órgão */}
        <section className="cartao p-5">
          <h2 className="font-semibold mb-2">Acesso</h2>
          <p className="text-sm text-ink-muted">
            Você entra com a sua conta Microsoft do TCU, pelo Fabric. Não há senha própria deste app para trocar.
          </p>
        </section>
      </main>
    </div>
  );
}
