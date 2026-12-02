import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

import { DialogosProvider } from '@/componentes/Dialogos';
import { RotaProvider, usePathname, useRouter } from '@/componentes/navegacao';
import { apiFetch } from '@/legado/api';
import { usarBanco } from '@/legado/dados';
import { bancoRayfin } from '@/lib/banco-rayfin';
import Configuracoes from '@/paginas/Configuracoes';
import Escala from '@/paginas/Escala';
import Eventos from '@/paginas/Eventos';
import Perfil from '@/paginas/Perfil';
import PrimeiroAcesso from '@/paginas/PrimeiroAcesso';
import Servidores from '@/paginas/Servidores';

// As telas e a lógica da escala falam com as tabelas do Fabric por aqui
usarBanco(bancoRayfin);

const PAGINAS: Record<string, ComponentType> = {
  '/': Escala,
  '/servidores': Servidores,
  '/eventos': Eventos,
  '/perfil': Perfil,
  '/configuracoes': Configuracoes,
};

type Situacao =
  | { tipo: 'carregando' }
  | { tipo: 'sem-sessao' }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'configurar'; email: string }
  | { tipo: 'sem-cadastro'; email: string }
  | { tipo: 'pronto' };

function Aviso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="cartao p-6 max-w-md text-center space-y-3">
        <h1 className="text-lg font-semibold">{titulo}</h1>
        <p className="text-sm text-ink-muted">{children}</p>
        <button type="button" className="btn-primario" onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
      </div>
    </div>
  );
}

// Antes das telas: o app precisa estar configurado e quem entrou, cadastrado como servidor
async function verificarSituacao(): Promise<Situacao> {
  const [resSetup, resAuth] = await Promise.all([apiFetch('/api/setup'), apiFetch('/api/auth/check')]);
  const auth = await resAuth.json();
  if (!auth.authenticated) return { tipo: 'sem-sessao' };
  const setup = await resSetup.json();
  if (!resSetup.ok) return { tipo: 'erro', mensagem: setup.error || 'Não foi possível ler os dados do app.' };
  if (!setup.configurado) return { tipo: 'configurar', email: auth.servidor.email };
  if (!auth.servidor.id && auth.servidor.papel !== 'admin') return { tipo: 'sem-cadastro', email: auth.servidor.email };
  return { tipo: 'pronto' };
}

function Rotas() {
  const caminho = usePathname();
  const router = useRouter();
  const [situacao, setSituacao] = useState<Situacao>({ tipo: 'carregando' });

  useEffect(() => {
    document.title = 'Sistema de Teletrabalho TTT';
    verificarSituacao().then(setSituacao);
  }, []);

  switch (situacao.tipo) {
    case 'carregando':
      return <p className="p-6 text-sm text-ink-muted">Carregando…</p>;
    case 'sem-sessao':
      // Quem cuida da entrada é o Fabric; isto só aparece se o email da conta não puder ser lido
      return <Aviso titulo="Sessão não identificada">Não foi possível ler o email da sua conta. Recarregue a página ou entre de novo pelo Fabric.</Aviso>;
    case 'erro':
      return <Aviso titulo="Erro ao abrir o app">{situacao.mensagem}</Aviso>;
    case 'configurar':
      return (
        <PrimeiroAcesso
          email={situacao.email}
          aoConcluir={() => {
            setSituacao({ tipo: 'pronto' });
            router.push('/servidores');
          }}
        />
      );
    case 'sem-cadastro':
      return (
        <Aviso titulo="Você ainda não está na escala">
          Sua conta ({situacao.email}) não está cadastrada. Peça a um administrador da escala para cadastrar
          você em Servidores com este mesmo email.
        </Aviso>
      );
  }

  // As telas antigas mandam para /login quando não há sessão
  if (caminho === '/login') return <Aviso titulo="Sessão não identificada">Recarregue a página ou entre de novo pelo Fabric.</Aviso>;
  const Pagina = PAGINAS[caminho] ?? Escala;
  return <Pagina />;
}

function App() {
  return (
    <div data-testid="app-teletrabalho">
      <RotaProvider>
        <DialogosProvider>
          <Rotas />
        </DialogosProvider>
      </RotaProvider>
    </div>
  );
}

export default App;
