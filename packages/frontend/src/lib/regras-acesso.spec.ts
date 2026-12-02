import { getEntityMetadata } from '@microsoft/rayfin-core';
import { ADMIN_EMAILS } from '@rayfin-app/shared';
import { describe, expect, it } from 'vitest';

// Classes decoradas só no teste: o app no navegador não importa o pacote de dados.
const caminhoDados = new URL('../../../data/src/index.ts', import.meta.url).pathname;
const { schema } = (await import(/* @vite-ignore */ caminhoDados)) as { schema: object[] };

type Regra = { role: string; actions: string[]; policy?: unknown };

// Com a lista de admins.ts vazia, gravar fica liberado para quem entra no app (o papel é controlado
// pelas telas). Com a lista preenchida, toda gravação passa pela regra dos administradores.
describe(`regras de acesso (${ADMIN_EMAILS.length ? 'com' : 'sem'} lista de administradores)`, () => {
  for (const classe of schema) {
    const { name, roles } = getEntityMetadata(classe as Parameters<typeof getEntityMetadata>[0]) as unknown as { name: string; roles: Regra[] };
    it(name, () => {
      const gravacao = roles.filter(r => r.actions.some(a => a !== 'read'));
      expect(gravacao.length).toBeGreaterThan(0);
      for (const regra of gravacao) {
        if (ADMIN_EMAILS.length) expect(regra.policy).toBeDefined();
        else expect(regra.policy).toBeUndefined();
      }
    });
  }
});
