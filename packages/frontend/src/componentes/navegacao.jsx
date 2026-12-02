// Navegação entre as telas (substitui next/navigation e next/link do app Next.js).
//
// Usa o endereço depois do "#" (ex.: …/#/servidores): a hospedagem do Fabric serve um
// único index.html, e assim recarregar a página numa tela interna continua funcionando.
import { createContext, useContext, useEffect, useState } from 'react';

const RotaContext = createContext('/');

function rotaAtual() {
  const caminho = window.location.hash.replace(/^#/, '');
  return caminho.startsWith('/') ? caminho : '/';
}

export function RotaProvider({ children }) {
  const [rota, setRota] = useState(rotaAtual);
  useEffect(() => {
    const aoMudar = () => {
      setRota(rotaAtual());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);
  return <RotaContext.Provider value={rota}>{children}</RotaContext.Provider>;
}

export function usePathname() {
  return useContext(RotaContext).split('?')[0];
}

export function useRouter() {
  return {
    push(caminho) {
      window.location.hash = caminho;
    }
  };
}

export function Link({ href, children, ...props }) {
  return (
    <a href={`#${href}`} {...props}>
      {children}
    </a>
  );
}

export default Link;
