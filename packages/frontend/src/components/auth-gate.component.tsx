//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { type ReactNode } from 'react';

import { useAuth } from '@/hooks/auth.context';

interface AuthGateProps {
  children: ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const {
    isLoading,
    isAuthenticated,
    canSignIn,
    signIn,
    isSigningIn,
    signInError,
    config,
    error,
  } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="text-sm text-muted-foreground">
          Conectando ao Fabric…
        </div>
      </div>
    );
  }

  if (config.kind === 'not-deployed') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md text-center">
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            Configure o app para entrar
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Para entrar é preciso o app publicado no Fabric. Rode{' '}
            <code className="rounded bg-muted px-1 py-0.5">npm run dev</code>{' '}
            com o workspace aprovado, ou publique o app, e recarregue.
          </p>
        </div>
      </div>
    );
  }

  if (config.kind === 'incomplete') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md text-center">
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            Falta a configuração do Rayfin
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            O servidor de desenvolvimento subiu sem {config.missing.join(', ')}. Veja
            os avisos que ele mostrou e reinicie.
          </p>
        </div>
      </div>
    );
  }

  if (config.kind === 'config-error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md text-center">
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            Não foi possível carregar a configuração do app
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            O app parou em vez de usar os valores com que foi gerado, que
            podem apontar para o ambiente errado. Publique de novo e recarregue.
          </p>
          <p className="text-xs text-muted-foreground">{config.message}</p>
        </div>
      </div>
    );
  }

  if (error && !canSignIn) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-lg">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">
            Escala TTT
          </p>
          <h2 className="mb-2 text-lg font-semibold text-card-foreground">
            Couldn't sign you in
          </h2>
          <p className="text-sm text-muted-foreground">{error.message}</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated && canSignIn) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-lg">
          <div
            aria-hidden="true"
            className="mx-auto mb-4 grid h-10 w-10 grid-cols-2 gap-0.5"
          >
            <span className="bg-primary" />
            <span className="bg-primary/80" />
            <span className="bg-primary/70" />
            <span className="bg-primary/90" />
          </div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">
            Escala TTT
          </p>
          <h2 className="mb-2 text-xl font-semibold text-card-foreground">
            {error ? 'Não foi possível entrar automaticamente' : 'Sistema de Teletrabalho'}
          </h2>
          {error ? (
            <p role="alert" className="mb-4 text-sm text-destructive">
              {error.message}
            </p>
          ) : (
            <p className="mb-6 text-sm text-muted-foreground">
              Entre com a sua conta Microsoft do TCU para abrir a escala.
            </p>
          )}
          <button
            type="button"
            className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSigningIn}
            onClick={() => void signIn()}
          >
            {isSigningIn
              ? 'Entrando…'
              : error
                ? 'Tentar entrar de novo'
                : 'Entrar com a conta Microsoft'}
          </button>
          {signInError ? (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {signInError.message}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md text-center">
          <h2 className="mb-2 text-lg font-semibold text-foreground">
            Não é possível entrar
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            O app exige uma sessão autenticada. Verifique a configuração de
            autenticação e recarregue.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
