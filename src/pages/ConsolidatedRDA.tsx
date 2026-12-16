import { decodeGlpiLabel } from '@/lib/glpiLabel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { glpiService, RDAGroup, RDAGroupMember, RDAGroupHistory, RDALotacaoFilter } from '@/lib/glpi';
import { getIssueLocation } from '@/lib/issueLocation';
import { useAuth } from '@/contexts/AuthContext';

const UNASSIGNED='__SEM_INFORMACAO__';
const asOption=(value?:string)=>value||UNASSIGNED;
const label=(value:string, all:string)=>value===UNASSIGNED?'Não informada':value?decodeGlpiLabel(value):all;
const matches=(value:string|undefined,filter:string)=>!filter||asOption(value)===filter;
const options=(values:(string|undefined)[])=>[...new Set(values.map(asOption))].sort((a,b)=>label(a,'').localeCompare(label(b,''),'pt-BR'));

export default function ConsolidatedRDA() {
  const navigate=useNavigate();
  const location=useLocation();
  const {user}=useAuth();
  const [groups,setGroups]=useState<RDAGroup[]>([]);
  const [catalog,setCatalog]=useState<RDAGroupMember[]>([]);
  const [periods,setPeriods]=useState<string[]>([]);
  const [group,setGroup]=useState(0);
  const [legacy,setLegacy]=useState(false);
  const [management,setManagement]=useState('');
  const [building,setBuilding]=useState('');
  const [period,setPeriod]=useState('');
  const [members,setMembers]=useState<RDAGroupMember[]>([]);
  const [history,setHistory]=useState<RDAGroupHistory|null>(null);
  const [allHistory,setAllHistory]=useState(false);
  const [page,setPage]=useState(1);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [initialized,setInitialized]=useState(false);
  const [error,setError]=useState('');
  const [progress,setProgress]=useState({done:0,total:0,name:''});
  const [files,setFiles]=useState<{name:string; code:string; revision:number; count:number; period:string}[]>([]);
  const [failures,setFailures]=useState<{name:string; error:string}[]>([]);
  const [batchMode,setBatchMode]=useState(false);
  const running=useRef(false);
  const allowed=[4,11].includes(user?.profile_id ?? 0);
  const managements=useMemo(()=>options(catalog.map(m=>m.gerencia)),[catalog]);
  const buildings=useMemo(()=>options(catalog.map(m=>m.localizacao_fisica)),[catalog]);

  useEffect(()=>{
    if(!allowed)return;
    let active=true;setInitialized(false);setLoading(true);
    Promise.all([glpiService.getGroups(),glpiService.getPeriods(),glpiService.getFilteredMembers({management:'',building:''})]).then(([g,p,c])=>{
      if(!active)return;
      setGroups(g);setPeriods(p);setCatalog(c);
      const requested=new URLSearchParams(location.search).get('period') || '';
      setPeriod(p.includes(requested)?requested:p[0] || '');
      setGroup(g.find(item=>item.id>0)?.id ?? 0);setInitialized(true);
    }).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[allowed,location.search]);

  useEffect(()=>{
    let active=true;setMembers([]);setHistory(null);
    if(!allowed||!initialized)return;
    setLoading(true);setError('');
    const request=legacy?glpiService.getGroupMembers(group):glpiService.getFilteredMembers({management,building});
    request.then(r=>{if(active)setMembers(r);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[group,legacy,management,building,allowed,initialized]);

  useEffect(()=>{
    let active=true;setHistory(null);
    if(!allowed||!initialized||!period)return;
    const request=legacy?glpiService.getGroupHistory(group,period,page):glpiService.getFilteredHistory({management,building},period,page,allHistory);
    request.then(r=>{if(active)setHistory(r);}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[group,legacy,management,building,period,page,allHistory,allowed,initialized]);

  const generateOne=async(selectedPeriod:string, geo:string, filter:RDALotacaoFilter|null, groupId=0, prefix='')=>{
    const roster=filter?await glpiService.getFilteredMembers(filter):await glpiService.getGroupMembers(groupId);
    if(!roster.length)throw new Error('Nenhum colaborador autorizado.');
    const codes:Record<string,string>={};
    let done=0;
    for(const person of roster){
      setProgress({done,total:roster.length,name:prefix+person.name});
      const record=await glpiService.issueRDA(person.id,selectedPeriod,geo,!filter&&groupId>0?groupId:undefined);
      codes[String(person.id)]=record.snapshot.code;
      done++;setProgress({done,total:roster.length,name:prefix+person.name});
    }
    return filter?glpiService.issueFilteredGroup(filter,selectedPeriod,codes):glpiService.issueGroup(groupId,selectedPeriod,codes);
  };

  const generate=async()=>{
    if(running.current||!period||loading||!allowed||!members.length)return;
    running.current=true;setBusy(true);setError('');setBatchMode(false);
    try{
      const geo=await getIssueLocation();
      const record=await generateOne(period,geo,legacy?null:{management,building},group);
      navigate('/consolidado/print?code='+record.snapshot.code);
    }catch(e){setError((e instanceof Error?e.message:'Falha ao gerar consolidado.')+' As emissões individuais já concluídas permanecem registradas; tente novamente.');}
    finally{running.current=false;setBusy(false);}
  };

  const generateSeparate=async()=>{
    if(running.current||!period||loading||!allowed||legacy)return;
    running.current=true;setBusy(true);setError('');setBatchMode(true);setFiles([]);setFailures([]);
    setProgress({done:0,total:0,name:'Preparando gerências e locais...'});
    try{
      const roster=await glpiService.getFilteredMembers({management,building});
      const pairs=new Map<string,{filter:RDALotacaoFilter; name:string; count:number}>();
      for(const member of roster){
        const filter={management:asOption(member.gerencia),building:asOption(member.localizacao_fisica)};
        const key=JSON.stringify(filter);
        const existing=pairs.get(key);
        if(existing)existing.count++;
        else pairs.set(key,{filter,name:label(filter.management,'')+' — '+label(filter.building,''),count:1});
      }
      const available=[...pairs.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
      if(!available.length)throw new Error('Nenhuma lotação com colaboradores.');
      const geo=await getIssueLocation();
      for(let index=0;index<available.length;index++){
        const g=available[index];
        const prefix=(index+1)+'/'+available.length+' — '+g.name;
        setProgress({done:0,total:g.count,name:prefix});
        try{
          const r=await generateOne(period,geo,g.filter,0,prefix+' — ');
          setFiles(prev=>[...prev,{name:g.name,code:r.snapshot.code,revision:r.revision,count:r.snapshot.items.length,period}]);
        }catch(e){
          setFailures(prev=>[...prev,{name:g.name,error:e instanceof Error?e.message:'Falha na geração.'}]);
        }
      }
    }catch(e){setError(e instanceof Error?e.message:'Falha ao gerar relatórios.');}
    finally{running.current=false;setBusy(false);}
  };

  if(!allowed)return <main className="p-8">Perfil não autorizado. <Link to="/dashboard">Voltar</Link></main>;
  return <main className="min-h-screen bg-slate-50 p-6">
    <section className="max-w-5xl mx-auto rounded-lg bg-white border p-6 space-y-5">
      <Link to="/dashboard" className="text-blue-700 underline">Voltar ao RDA Individual</Link>
      <h1 className="text-2xl font-bold">RDA Consolidado por Gerência e Localização</h1>
      <p className="text-sm text-slate-600">Escolha a competência, a gerência e/ou a localização física. Prepostos e Super-Admin podem emitir para todas as lotações.</p>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={legacy} disabled={busy||!initialized} onChange={e=>{setLegacy(e.target.checked);setPage(1);setAllHistory(false);setBatchMode(false);}}/> Usar agrupamento GLPI original (relatórios legados)</label>
      <div className="grid md:grid-cols-3 gap-4">
        <label className="space-y-1"><span className="block font-semibold">Competência</span><select className="border rounded p-2 w-full" value={period} disabled={busy||!initialized} onChange={e=>{setPeriod(e.target.value);setPage(1);}}>{periods.map(p=><option key={p}>{p}</option>)}</select></label>
        {legacy?<label className="space-y-1 md:col-span-2"><span className="block font-semibold">Gerência de lotação (GLPI)</span><select className="border rounded p-2 w-full" value={group} disabled={busy} onChange={e=>{setGroup(Number(e.target.value));setPage(1);}}>{groups.map(g=><option key={g.id} value={g.id}>{decodeGlpiLabel(g.name)} ({g.count})</option>)}</select></label>:<>
          <label className="space-y-1"><span className="block font-semibold">Gerência</span><select className="border rounded p-2 w-full" value={management} disabled={busy||!initialized} onChange={e=>{setManagement(e.target.value);setPage(1);}}><option value="">Todas as gerências</option>{managements.map(g=><option key={g} value={g}>{label(g,'')} ({catalog.filter(m=>matches(m.gerencia,g)&&matches(m.localizacao_fisica,building)).length})</option>)}</select></label>
          <label className="space-y-1"><span className="block font-semibold">Localização física / prédio</span><select className="border rounded p-2 w-full" value={building} disabled={busy||!initialized} onChange={e=>{setBuilding(e.target.value);setPage(1);}}><option value="">Todas as localizações</option>{buildings.map(b=><option key={b} value={b}>{label(b,'')} ({catalog.filter(m=>matches(m.localizacao_fisica,b)&&matches(m.gerencia,management)).length})</option>)}</select></label>
        </>}
      </div>
      {!legacy&&<p className="text-sm text-slate-700 border rounded p-3">Os filtros são combinados. Colaboradores sem prédio cadastrado aparecem como “Não informada” e continuam incluídos quando todas as localizações são selecionadas.</p>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {loading?<p>Carregando colaboradores...</p>:<div className="border rounded p-4">
        <h2 className="font-semibold">{members.length} colaboradores autorizados</h2>
        <div className="max-h-60 overflow-y-auto mt-2 text-sm">{members.map(m=><div key={m.id} className="border-b py-2"><b>{m.name}</b>{!m.active?' (inativo)':''}{!legacy&&<div className="text-slate-600">{label(asOption(m.gerencia),'')} · {label(asOption(m.localizacao_fisica),'')}</div>}</div>)}</div>
        {!members.length&&<p className="text-sm text-slate-600">Nenhum colaborador corresponde à seleção.</p>}
      </div>}
      <div className="flex flex-wrap gap-2">
        <button className="bg-blue-700 text-white rounded px-5 py-3 disabled:opacity-50" disabled={busy||loading||!members.length||!period} onClick={generate}>{busy?'Gerando...':'Gerar RDA consolidado'}</button>
        {!legacy&&<button className="border border-blue-700 text-blue-700 rounded px-5 py-3 disabled:opacity-50" disabled={busy||loading||!period||!members.length} onClick={generateSeparate}>Gerar arquivos separados por gerência e prédio</button>}
      </div>
      {busy&&<div className="space-y-2"><p>Processando {progress.done} de {progress.total}: {progress.name}</p><progress className="w-full" max={Math.max(1,progress.total)} value={progress.done}/><p className="text-sm">Mantenha esta página aberta até finalizar.</p></div>}
      {batchMode&&<section className="border rounded p-4 space-y-3">
        <h2 className="font-bold">Relatórios separados por gerência e prédio</h2>
        <p className="text-sm">{files.length} relatórios registrados · {failures.length} falhas{busy?' · em processamento':' · processamento encerrado'}</p>
        <p className="text-sm text-slate-600">Abra cada relatório e use Imprimir / salvar PDF. Cada combinação possui código, versão e nome de arquivo próprios.</p>
        {files.map(f=><div key={f.code} className="border rounded p-3 flex flex-wrap justify-between gap-2 text-sm"><div><b>{f.name}</b> · V{f.revision} · {f.count} colaboradores<br/>{f.period}</div><Link className="text-blue-700 underline" to={'/consolidado/print?code='+f.code} target="_blank" rel="noopener noreferrer">Abrir / salvar PDF</Link></div>)}
        {failures.map(f=><p key={f.name} className="text-sm text-red-700">{f.name}: {f.error}</p>)}
        {!busy&&failures.length>0&&<p className="text-sm">É possível repetir a geração; documentos sem alterações reutilizam os códigos existentes.</p>}
      </section>}
      <div className="border-t pt-4 space-y-3"><h2 className="font-bold">Histórico de consolidados</h2>
        {!legacy&&<label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={allHistory} disabled={busy} onChange={e=>{setAllHistory(e.target.checked);setPage(1);}}/> Mostrar histórico de todos os filtros desta competência</label>}
        {history?.items.length===0&&<p>Nenhuma emissão neste filtro.</p>}
        {history?.items.map(r=><div key={r.code} className="border rounded p-3 flex flex-wrap justify-between gap-2 text-sm"><div><b>V{r.revision}</b> · {r.revision===r.latest_revision?'Última versão emitida neste escopo':'Versão anterior'} · {r.partial?'Escopo de equipe (legado)':'Escopo completo'} · {r.count} colaboradores<br/>{r.group_name&&<>{decodeGlpiLabel(r.group_name)}{r.building_name?' — '+decodeGlpiLabel(r.building_name):''}<br/></>}{new Date(r.issued_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</div><Link className="text-blue-700 underline" to={'/consolidado/print?code='+r.code}>Abrir / reimprimir</Link></div>)}
        <div className="flex gap-3"><button disabled={page<=1||busy} onClick={()=>setPage(page-1)} className="border rounded px-3 disabled:opacity-40">Anterior</button><span>Página {page}</span><button disabled={!history?.has_more||busy} onClick={()=>setPage(page+1)} className="border rounded px-3 disabled:opacity-40">Próxima</button></div>
      </div>
    </section>
  </main>;
}
