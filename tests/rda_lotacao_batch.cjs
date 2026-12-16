// Sem banco GLPI: mesma gerencia em dois predios e predios compartilhados.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText, filename);
};
const {partitionLotacoes,validateFieldsRoster,matches,UNASSIGNED} = require('../src/lib/rdaLotacao.ts');
const member = (id, management, building) => ({id, name:'Teste '+id, active:true, gerencia:management, localizacao_fisica:building, lotacao_source:'glpi_fields'});
const data = [
  member(1,'GIO/BCES/AOBC','AEROPORTO CABO FRIO'),
  member(2,'GIO/BCES/AOBC','AEROPORTO MACAÉ'),
  member(3,'GIO/BCES/AOBC','AEROPORTO CABO FRIO'),
  member(4,'OUTRA GERÊNCIA','AEROPORTO CABO FRIO'),
  member(5,'GIO/BCES/AOBC',''),
];
const pairs = partitionLotacoes(validateFieldsRoster(data));
assert.equal(pairs.length,4);
assert.equal(pairs.reduce((total,p)=>total+p.count,0),data.length);
assert.equal(pairs.find(p=>p.filter.management==='GIO/BCES/AOBC'&&p.filter.building==='AEROPORTO CABO FRIO').count,2);
assert.equal(pairs.find(p=>p.filter.building===UNASSIGNED).count,1);
assert.equal(partitionLotacoes(data.filter(p=>matches(p.gerencia,'GIO/BCES/AOBC'))).length,3);
assert.equal(partitionLotacoes(data.filter(p=>matches(p.localizacao_fisica,'AEROPORTO CABO FRIO'))).length,2);
assert.throws(()=>validateFieldsRoster([{id:1,name:'API antiga'}]),/desatualizada/);
assert.throws(()=>validateFieldsRoster([{...data[0],lotacao_source:undefined}]),/desatualizada/);
assert.throws(()=>validateFieldsRoster([{...data[0],localizacao_fisica:undefined}]),/desatualizada/);
assert.deepEqual(validateFieldsRoster([]),[]);
console.log('Separacao por gerencia e localizacao Fields OK');
