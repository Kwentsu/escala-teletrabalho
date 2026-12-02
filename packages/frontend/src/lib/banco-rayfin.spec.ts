import { getEntityMetadata } from '@microsoft/rayfin-core';
import { describe, expect, it } from 'vitest';

import { CAMPOS } from './banco-rayfin';

// Classes decoradas só no teste: o app no navegador não importa o pacote de dados.
// Import dinâmico por caminho para o TypeScript não misturar os dois projetos.
const caminhoDados = new URL('../../../data/src/index.ts', import.meta.url).pathname;
const { schema } = (await import(/* @vite-ignore */ caminhoDados)) as { schema: object[] };

// Um campo pedido pelas telas e ausente na tabela publicada derruba a consulta inteira no Fabric
// ("The field `x` does not exist on the type `Y`"), e o banco em memória dos outros testes não pega isso.
describe('campos lidos do Fabric', () => {
  for (const classe of schema) {
    const { name, fields } = getEntityMetadata(classe as Parameters<typeof getEntityMetadata>[0]) as { name: string; fields: Record<string, unknown> };
    it(`${name}: as telas pedem exatamente os campos da tabela`, () => {
      const pedidos = [...(CAMPOS as Record<string, readonly string[]>)[name]].sort();
      expect(pedidos).toEqual(Object.keys(fields).sort());
    });
  }
});
