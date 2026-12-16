import type { RDALotacaoFilter, RDAGroupMember } from './glpi';

export const UNASSIGNED = '__SEM_INFORMACAO__';
export const asOption = (value?: string) => value || UNASSIGNED;
export const matches = (value: string | undefined, filter: string) => !filter || asOption(value) === filter;

// Uma combinacao exata dos dois campos Fields, nunca somente a gerencia.
export function partitionLotacoes(members: RDAGroupMember[]): {filter: RDALotacaoFilter; count: number}[] {
  const pairs = new Map<string, {filter: RDALotacaoFilter; count: number}>();
  for (const member of members) {
    const filter = { management: asOption(member.gerencia), building: asOption(member.localizacao_fisica) };
    const key = JSON.stringify([filter.management,filter.building]);
    const existing = pairs.get(key);
    if (existing) existing.count++;
    else pairs.set(key, {filter, count: 1});
  }
  return [...pairs.values()];
}

// Um backend antigo pode responder ao filtro sem enviar os campos ou usando outra
// origem. Falhar de modo explícito em vez de juntar prédios por engano.
export function validateFieldsRoster(data: unknown): RDAGroupMember[] {
  if (!Array.isArray(data) || data.some(m=>!m || m.lotacao_source !== 'glpi_fields'
    || typeof m.gerencia !== 'string' || typeof m.localizacao_fisica !== 'string'
    || !Number.isInteger(m.id) || typeof m.name !== 'string')) {
    throw new Error('API do RDA desatualizada. Publique o frontend e a API da mesma versão e recarregue a página.');
  }
  return data as RDAGroupMember[];
}
