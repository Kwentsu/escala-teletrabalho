import Link from '@/componentes/navegacao';
import { usePathname, useRouter } from '@/componentes/navegacao';
import { apiFetch } from '@/legado/api';

const LINKS = [
  { href: '/', label: 'Escala' },
  { href: '/servidores', label: 'Servidores' },
  { href: '/eventos', label: 'Eventos' },
  { href: '/perfil', label: 'Meu perfil' },
  { href: '/configuracoes', label: 'Configurações', admin: true },
];

export default function AppNav({ usuario }) {
  const pathname = usePathname();
  const router = useRouter();

  // Encerra a sessão do Fabric e volta para a tela de entrada
  async function sair() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    router.push('/');
    window.location.reload();
  }

  return (
    <nav className="bg-navy text-white">
      <div className="h-14 px-4 flex items-center gap-4">
        <Link href="/" className="font-semibold tracking-tight whitespace-nowrap">Escala TTT</Link>
        <div className="flex items-center gap-1 overflow-x-auto">
          {LINKS.filter(l => !l.admin || usuario?.papel === 'admin').map(l => {
            const ativo = pathname === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={ativo ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-md text-sm whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${
                  ativo ? 'bg-white/15 font-medium' : 'text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </div>
        <div className="ml-auto flex items-center gap-3">
          {usuario && <span className="hidden md:inline text-sm text-white/75 whitespace-nowrap">{usuario.nome}</span>}
          <button
            onClick={sair}
            className="text-sm px-3 py-1.5 rounded-md border border-white/25 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            Sair
          </button>
        </div>
      </div>
    </nav>
  );
}
