import { decodeGlpiLabel } from '@/lib/glpiLabel';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { glpiService, RDAGroup, RDAGroupMember, RDAGroupHistory } from '@/lib/glpi';
import { getIssueLocation } from '@/lib/issueLocation';
import { useAuth } from '@/contexts/AuthContext';

export default function ConsolidatedRDA() {
  const navigate=useNavigate();
  const location=useLocation();
  const {user}=useAuth();
  const [groups,setGroups]=useState<RDAGroup[]>([]);
  const [periods,setPeriods]=useState<string[]>([]);
  const [group,setGroup]=useState(-1);
  const [period,setPeriod]=useState('');
  const [members,setMembers]=useState<RDAGroupMember[]>([]);
  const [history,setHistory]=useState<RDAGroupHistory|null>(null);
  const [page,setPage]=useState(1);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [progress,setProgress]=useState({done:0,total:0,name:''});
  const [files,setFiles]=useState<{id:number; name:string; code:string; revision:number; count:number; period:string}[]>([]);
  const [failures,setFailures]=useState<{name:string; error:string}[]>([]);
  const [batchMode,setBatchMode]=useState(false);
  const running=useRef(false);
  const allowed=[4,11].includes(user?.profile_id ?? 0);
  useEffect(()=>{
    if(!allowed)return;
    let active=true;
    Promise.all([glpiService.getGroups(),glpiService.getPeriods()]).then(([g,p])=>{
      if(!active)return;
      setGroups(g);setPeriods(p);
      const requested=new URLSearchParams(location.search).get('period') || '';
      setPeriod(p.includes(requested)?requested:p[0] || '');
      setGroup(g.find(item=>item.id>0)?.id ?? g[0]?.id ?? -1);
    }).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[allowed,location.search]);
  useEffect(()=>{
    let active=true;setMembers([]);setHistory(null);
    if(!allowed||group<0)return;
    setLoading(true);setError('');
    glpiService.getGroupMembers(group).then(r=>{if(active)setMembers(r);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[group,allowed]);
  useEffect(()=>{
    let active=true;setHistory(null);
    if(!allowed||group<0||!period)return;
    glpiService.getGroupHistory(group,period,page).then(r=>{if(active)setHistory(r);}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[group,period,page,allowed]);
  const generateOne=async(groupId:number, selectedPeriod:string, geo:string, prefix='')=>{
    const roster=await glpiService.getGroupMembers(groupId);
    if(!roster.length)throw new Error('Nenhum colaborador autorizado.');
    const codes:Record<string,string>={};
    let done=0;
    for(const person of roster){
      setProgress({done,total:roster.length,name:prefix+person.name});
      const record=await glpiService.issueRDA(person.id,selectedPeriod,geo,groupId>0?groupId:undefined);
      codes[String(person.id)]=record.snapshot.code;
      done++;setProgress({done,total:roster.length,name:prefix+person.name});
    }
    return glpiService.issueGroup(groupId,selectedPeriod,codes);
  };
  const generate=async()=>{
    if(running.current||group<0||!period||loading||!allowed)return;
    running.current=true;setBusy(true);setError('');setBatchMode(false);
    try{
      const geo=await getIssueLocation();
      const record=await generateOne(group,period,geo);
      navigate('/consolidado/print?code='+record.snapshot.code);
    }catch(e){setError((e instanceof Error?e.message:'Falha ao gerar consolidado.')+' As emissões individuais já concluídas permanecem registradas; tente novamente.');}
    finally{running.current=false;setBusy(false);}
  };
  const generateSeparate=async()=>{
    if(running.current||!period||loading||!allowed)return;
    running.current=true;setBusy(true);setError('');setBatchMode(true);setFiles([]);setFailures([]);
    setProgress({done:0,total:0,name:'Preparando gerências...'});
    const selectedPeriod=period;
    try{
      const available=(await glpiService.getGroups()).filter(g=>g.id>0&&g.count>0);
      if(!available.length)throw new Error('Nenhuma gerência com colaboradores.');
      const geo=await getIssueLocation();
      for(let index=0;index<available.length;index++){
        const g=available[index];
        const label=decodeGlpiLabel(g.name);
        setProgress({done:0,total:g.count,name:(index+1)+'/'+available.length+' — '+label});
        try{
          const r=await generateOne(g.id,selectedPeriod,geo,(index+1)+'/'+available.length+' — '+label+' — ');
          setFiles(prev=>[...prev,{id:g.id,name:label,code:r.snapshot.code,revision:r.revision,count:r.snapshot.items.length,period:selectedPeriod}]);
        }catch(e){
          setFailures(prev=>[...prev,{name:label,error:e instanceof Error?e.message:'Falha na geração.'}]);
        }
      }
    }catch(e){setError(e instanceof Error?e.message:'Falha ao gerar relatórios.');}
    finally{running.current=false;setBusy(false);}
  };
  if(!allowed)return <main className="p-8">Perfil não autorizado. <Link to="/dashboard">Voltar</Link></main>;
  return <main className="min-h-screen bg-slate-50 p-6">
    <section className="max-w-5xl mx-auto rounded-lg bg-white border p-6 space-y-5">
      <Link to="/dashboard" className="text-blue-700 underline">Voltar ao RDA Individual</Link>
      <h1 className="text-2xl font-bold">RDA Consolidado por Gerência</h1>
      <p className="text-sm text-slate-600">Selecione a competência e uma gerência de lotação. Qualquer preposto ou Super-Admin pode emitir o relatório completo da gerência. Para gerar um documento por gerência, use a emissão em lote.</p>
      <div className="grid md:grid-cols-2 gap-4">
        <label className="space-y-1"><span className="block font-semibold">Competência</span><select className="border rounded p-2 w-full" value={period} disabled={busy} onChange={e=>{setPeriod(e.target.value);setPage(1);}}>{periods.map(p=><option key={p}>{p}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-semibold">Gerência de lotação</span><select className="border rounded p-2 w-full" value={group} disabled={busy} onChange={e=>{setGroup(Number(e.target.value));setPage(1);}}>{groups.map(g=><option key={g.id} value={g.id}>{decodeGlpiLabel(g.name)}{g.id===0?' — PDF único':''} ({g.count})</option>)}</select></label>
      </div>
      {group===0&&<p className="text-sm text-slate-700 border rounded p-3">{user?.profile_id===4?'Consolidado geral: todos os colaboradores das gerências e perfis operacionais, inclusive sem lotação.':'Consolidado geral: todos os colaboradores sob sua responsabilidade, de qualquer gerência.'}</p>}
      {group>0&&<p className="text-sm text-slate-700 border rounded p-3">Gerência completa: inclui todos os colaboradores vinculados, mesmo sem atividades ou com outro preposto responsável.</p>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {loading?<p>Carregando colaboradores...</p>:<div className="border rounded p-4">
        <h2 className="font-semibold">{members.length} colaboradores autorizados</h2>
        <div className="max-h-60 overflow-y-auto mt-2 text-sm">{members.map(m=><div key={m.id} className="border-b py-1">{m.name}{!m.active?' (inativo)':''}</div>)}</div>
      </div>}
      <button className="bg-blue-700 text-white rounded px-5 py-3 disabled:opacity-50" disabled={busy||loading||group<0||!members.length||!period} onClick={generate}>{busy?'Gerando...':group===0?'Gerar RDA Consolidado Geral':'Gerar RDA Consolidado'}</button>
      <button className="border border-blue-700 text-blue-700 rounded px-5 py-3 disabled:opacity-50 ml-2" disabled={busy||loading||!period||!groups.some(g=>g.id>0)} onClick={generateSeparate}>Gerar todas as gerências — arquivos separados</button>
      {busy&&<div className="space-y-2"><p>Processando {progress.done} de {progress.total}: {progress.name}</p><progress className="w-full" max={Math.max(1,progress.total)} value={progress.done}/><p className="text-sm">Mantenha esta página aberta até finalizar.</p></div>}
      {batchMode&&<section className="border rounded p-4 space-y-3">
        <h2 className="font-bold">Relatórios separados por gerência</h2>
        <p className="text-sm">{files.length} relatórios registrados · {failures.length} falhas{busy?' · em processamento':' · processamento encerrado'}</p>
        <p className="text-sm text-slate-600">Abra cada relatório e use Imprimir / salvar PDF. Cada gerência possui código próprio e nome sugerido para o arquivo. O lote não inclui pessoas sem gerência cadastrada; elas continuam disponíveis no consolidado geral, conforme o escopo desse relatório.</p>
        {files.map(f=><div key={f.id} className="border rounded p-3 flex flex-wrap justify-between gap-2 text-sm"><div><b>{f.name}</b> · V{f.revision} · {f.count} colaboradores<br/>{f.period}</div><Link className="text-blue-700 underline" to={'/consolidado/print?code='+f.code} target="_blank" rel="noopener noreferrer">Abrir / salvar PDF</Link></div>)}
        {failures.map(f=><p key={f.name} className="text-sm text-red-700">{f.name}: {f.error}</p>)}
        {!busy&&failures.length>0&&<p className="text-sm">É possível repetir a geração; os documentos sem alterações reutilizam os códigos existentes.</p>}
      </section>}
      <div className="border-t pt-4 space-y-3"><h2 className="font-bold">Histórico de consolidados</h2>
        {history?.items.length===0&&<p>Nenhuma emissão neste filtro.</p>}
        {history?.items.map(r=><div key={r.code} className="border rounded p-3 flex flex-wrap justify-between gap-2 text-sm"><div><b>V{r.revision}</b> · {r.revision===r.latest_revision?'Última versão emitida neste escopo':'Versão anterior'} · {r.partial?'Escopo de equipe (legado)':'Escopo completo'} · {r.count} colaboradores<br/>{new Date(r.issued_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</div><Link className="text-blue-700 underline" to={'/consolidado/print?code='+r.code}>Abrir / reimprimir</Link></div>)}
        <div className="flex gap-3"><button disabled={page<=1||busy} onClick={()=>setPage(page-1)} className="border rounded px-3 disabled:opacity-40">Anterior</button><span>Página {page}</span><button disabled={!history?.has_more||busy} onClick={()=>setPage(page+1)} className="border rounded px-3 disabled:opacity-40">Próxima</button></div>
      </div>
    </section>
  </main>;
}
