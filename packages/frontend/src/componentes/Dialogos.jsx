import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// Diálogos de confirmação e avisos do app (substituem confirm() e alert() do navegador).
//   const { confirmar, avisar } = useDialogos();
//   if (!(await confirmar({ titulo, mensagem, acao: 'Remover', perigo: true }))) return;
//   avisar('Escala aplicada.', 'sucesso');   // ou avisar('Erro ao salvar.') — padrão: erro

const DialogosContext = createContext(null);

export function DialogosProvider({ children }) {
  const [dialogo, setDialogo] = useState(null);
  const [avisos, setAvisos] = useState([]);
  const botaoAcaoRef = useRef(null);
  const botaoCancelarRef = useRef(null);

  const confirmar = useCallback((opcoes) => new Promise(resolve => setDialogo({ ...opcoes, resolve })), []);

  const avisar = useCallback((texto, tipo = 'erro') => {
    const id = `${Date.now()}-${Math.random()}`;
    setAvisos(lista => [...lista, { id, texto, tipo }]);
    setTimeout(() => setAvisos(lista => lista.filter(a => a.id !== id)), tipo === 'erro' ? 7000 : 4000);
  }, []);

  function fechar(resultado) {
    dialogo?.resolve(resultado);
    setDialogo(null);
  }

  // Foco inicial no botão seguro (Cancelar) quando a ação é destrutiva; Esc cancela
  useEffect(() => {
    if (!dialogo) return;
    (dialogo.perigo ? botaoCancelarRef : botaoAcaoRef).current?.focus();
    function aoTeclar(e) { if (e.key === 'Escape') fechar(false); }
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [dialogo]);

  return (
    <DialogosContext.Provider value={{ confirmar, avisar }}>
      {children}

      {dialogo && (
        <div
          className="fixed inset-0 z-[60] bg-ink/40 flex items-center justify-center p-4"
          onMouseDown={(e) => e.target === e.currentTarget && fechar(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dialogo-titulo"
            aria-describedby={dialogo.mensagem ? 'dialogo-mensagem' : undefined}
            className="bg-white rounded-xl shadow-xl w-full max-w-md p-5"
          >
            <h2 id="dialogo-titulo" className="text-lg font-semibold">{dialogo.titulo}</h2>
            {dialogo.mensagem && (
              <p id="dialogo-mensagem" className="text-sm text-ink-muted mt-2 whitespace-pre-line">{dialogo.mensagem}</p>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button ref={botaoCancelarRef} type="button" onClick={() => fechar(false)} className="btn-secundario">
                {dialogo.cancelar || 'Cancelar'}
              </button>
              <button ref={botaoAcaoRef} type="button" onClick={() => fechar(true)} className={dialogo.perigo ? 'btn-perigo' : 'btn-primario'}>
                {dialogo.acao || 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[70] flex flex-col items-end gap-2 pointer-events-none">
        {avisos.map(a => (
          <div
            key={a.id}
            role={a.tipo === 'erro' ? 'alert' : 'status'}
            className={`pointer-events-auto max-w-sm w-full sm:w-auto rounded-lg border px-4 py-3 text-sm shadow-lg flex items-start gap-3 ${
              a.tipo === 'erro' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-white border-line border-l-4 border-l-green-600 text-ink'
            }`}
          >
            <span className="flex-1">{a.texto}</span>
            <button
              type="button"
              onClick={() => setAvisos(lista => lista.filter(x => x.id !== a.id))}
              className="opacity-60 hover:opacity-100 leading-none text-lg"
              aria-label="Fechar aviso"
            >
              &times;
            </button>
          </div>
        ))}
      </div>
    </DialogosContext.Provider>
  );
}

export function useDialogos() {
  return useContext(DialogosContext);
}
