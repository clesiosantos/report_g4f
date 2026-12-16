// Teste sem banco/GLPI. Usa exclusivamente dados sintéticos.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, filename);
};
const { consolidatedDefinition, consolidatedFileName, orderedGroupRecords, splitDescription } = require('../src/lib/rdaPdfDefinition.ts');
const pdfmake = require('pdfmake/build/pdfmake');
const fonts = require('pdfmake/build/vfs_fonts');
const person = (id, name, tickets) => ({
  snapshot: {
    code: String(id).padStart(32, 'A'), contract: 'CONTRATO-TESTE', issued_at: '2026-12-01T12:00:00Z',
    period: 'DEZ/2026', dates: ['2026-12-01', '2026-12-02'],
    user: { id, name, username: 'teste-' + id, chave: 'XYZ', email: 'teste@example.invalid', gerencia: 'GIO/EXEMPLO',
      localizacao_fisica: 'PRÉDIO A', entidade: 'Apoio à Operação', profile: 'Posto de Trabalho', preposto: 'Preposto Teste' },
    currentUser: { name: 'Emissor Teste', username: 'emissor', profile: 'Preposto' }, ip: '127.0.0.1', browser: 'Chrome/',
    location: 'Não disponibilizada pelo navegador', tickets,
  },
  sha256: String(id).repeat(64), revision: 1,
});
const records = [
  person(1, 'Colaborador Á Teste', [{
    id: 10, titulo: 'Atividade de verificação', data_referencia: '2026-12-01', data_criacao: '2026-12-01 08:00:00',
    descricao: 'INÍCIO DA DESCRIÇÃO\n' + ('Revisão técnica e manutenção de componentes com atenção à operação.\n').repeat(150) + 'FIM DA DESCRIÇÃO',
  }]),
  person(2, 'Colaborador B Teste', []),
];
const group = {
  snapshot: {
    code: 'F'.repeat(32), contract: 'CONTRATO-TESTE', group_id: 0, group_name: 'GIO/EXEMPLO',
    building_name: 'PRÉDIO A', management_filter: 'GIO/EXEMPLO', building_filter: 'PRÉDIO A', period: 'DEZ/2026',
    scope: 'RDA:' + 'a'.repeat(60), issued_at: '2026-12-01T12:00:00Z', issuer: { name: 'Emissor Teste', username: 'emissor', profile: 'Preposto' },
    items: records.map(r=>({ user_id: r.snapshot.user.id, name: r.snapshot.user.name, code: r.snapshot.code, sha256: r.sha256, revision: r.revision,
      gerencia: r.snapshot.user.gerencia, localizacao_fisica: r.snapshot.user.localizacao_fisica, ticket_count: r.snapshot.tickets.length })),
  },
  sha256: 'B'.repeat(64), revision: 1,
};

module.exports = { group, records };
if (require.main === module) {
assert.equal(orderedGroupRecords(group, [...records].reverse())[0].snapshot.user.id, 1);
assert.throws(()=>orderedGroupRecords(group, [records[0]]), /Composição/);
assert.throws(()=>orderedGroupRecords(group, [records[0], {...records[1],sha256:'errado'}]), /Integridade/);
assert.throws(()=>orderedGroupRecords(group, [records[0], {...records[1],revision:2}]), /Integridade/);
assert.equal(consolidatedFileName(group), 'RDA_DEZ_2026_GIO_EXEMPLO_PREDIO_A_Faaaaaaaaaaaa_V1.pdf');
assert.equal(splitDescription(records[0].snapshot.tickets[0].descricao).join(''), records[0].snapshot.tickets[0].descricao);
assert.equal(splitDescription('palavra'.repeat(1000)+'😀').join(''),'palavra'.repeat(1000)+'😀');
const def = consolidatedDefinition(group, records, 'https://example.invalid/report/validar');
const timeout = setTimeout(()=>{throw new Error('PDF não gerado no prazo do teste');},60_000);
pdfmake.createPdf(def, undefined, undefined, fonts).getBuffer(buffer=>{
  clearTimeout(timeout);
  assert.equal(buffer.subarray(0, 4).toString(), '%PDF');
  assert.ok(buffer.length > 1000);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], buffer);
  console.log('PDF consolidado: composição, hash, nome e renderização OK (' + buffer.length + ' bytes).');
});

}
