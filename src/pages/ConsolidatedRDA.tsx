import { decodeGlpiLabel } from '@/lib/glpiLabel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { glpiService, RDAGroup, RDAGroupMember, RDAGroupHistory, RDALotacaoFilter, RDARecord } from '@/lib/glpi';
import { getIssueLocation } from '@/lib/issueLocation';
import { useAuth } from '@/contexts/AuthContext';
import { prepareGroupPdf, prepareGroupPdfFromHistory, savePdf } from '@/lib/rdaPdf';
import type { PreparedPdf } from '@/lib/rdaPdf';
import { Download, FileCheck, Loader2 } from 'lucide-react';
import { UNASSIGNED, asOption, matches, partitionLotacoes } from '@/lib/rdaLotacao';

type BatchFile = { name: string; code: string; revision: number; count: number; period: string; pdf?: PreparedPdf; pdfError?: string };

const label=(value:string, all:string)=>value===UNASSIGNED?'Não informada':value?decodeGlpiLabel(value):all;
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
  const [allHistory,setAllHistory]=useState(true);
  const [historyRefresh,setHistoryRefresh]=useState(0);
  const [page,setPage]=useState(1);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [initialized,setInitialized]=useState(false);
  const [error,setError]=useState('');
  const [progress,setProgress]=useState({done:0,total:0,name:''});
  const [files,setFiles]=useState<BatchFile[]>([]);
  const [batchTotal,setBatchTotal]=useState(0);
  const [downloadCode,setDownloadCode]=useState('');
  const [downloadError,setDownloadError]=useState('');
  const downloadRunning=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const [failures,setFailures]=useState<{name:string; error:string}[]>([]);
  const [batchMode,setBatchMode]=useState(false);
  const running=useRef(false);
  const allowed=[4,11].includes(user?.profile_id ?? 0);
  const managements=useMemo(()=>options(catalog.map(m=>m.gerencia)),[catalog]);
  const buildings=useMemo(()=>options(catalog.map(m=>m.localizacao_fisica)),[catalog]);
  const lotacoes=useMemo(()=>partitionLotacoes(members),[members]);
  const missingBuilding=members.filter(m=>!m.localizacao_fisica).length;

  useEffect(()=>{
    if(!allowed)return;
    let active=true;setInitialized(false);setLoading(true);
    Promise.all([glpiService.getGroups(),glpiService.getPeriods(),glpiService.getFilteredMembers({management:'',building:''})]).then(([g,p,c])=>{
      if(!active)return;
      setGroups(g);setPeriods(p);setCatalog(c);
      const requested=new URLSearchParams(location.search).get('period') || '';
      setPeriod(p.includes(requested)?requested:p[0] || '');
      setGroup(g.find(item=>item.id>0&&item.count>0)?.id ?? 0);setInitialized(true);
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
  },[group,legacy,management,building,period,page,allHistory,allowed,initialized,historyRefresh]);

  const generateOne=async(selectedPeriod:string, geo:string, filter:RDALotacaoFilter, prefix='')=>{
    const roster=await glpiService.getFilteredMembers(filter);
    if(!roster.length)throw new Error('Nenhum colaborador autorizado.');
    const codes:Record<string,string>={};
    const records:RDARecord[]=[];
    let done=0;
    for(const person of roster){
      if(!mounted.current)throw new Error('Tela encerrada.');
      setProgress({done,total:roster.length,name:prefix+person.name});
      const record=await glpiService.issueRDA(person.id,selectedPeriod,geo);
      codes[String(person.id)]=record.snapshot.code;
      records.push(record);
      done++;setProgress({done,total:roster.length,name:prefix+person.name});
    }
    if(!mounted.current)throw new Error('Tela encerrada.');
    const groupRecord=await glpiService.issueFilteredGroup(filter,selectedPeriod,codes);
    return {groupRecord, records};
  };

  const generate=async()=>{
    if(running.current||downloadRunning.current||!period||loading||!allowed||!members.length||legacy)return;
    running.current=true;setBusy(true);setError('');setBatchMode(false);setFiles([]);
    try{
      const geo=await getIssueLocation();
      const {groupRecord}=await generateOne(period,geo,{management,building});
      if(mounted.current)navigate('/consolidado/print?code='+groupRecord.snapshot.code);
    }catch(e){setError((e instanceof Error?e.message:'Falha ao gerar consolidado.')+' As emissões individuais já concluídas permanecem registradas; tente novamente.');}
    finally{running.current=false;setBusy(false);}
  };

  const generateSeparate=async()=>{
    if(running.current||downloadRunning.current||!period||loading||!allowed||legacy)return;
    running.current=true;setBusy(true);setError('');setBatchMode(true);setFiles([]);setFailures([]);setBatchTotal(0);setDownloadError('');
    setProgress({done:0,total:0,name:'Preparando gerências e locais...'});
    try{
      const roster=await glpiService.getFilteredMembers({management,building});
      const available=partitionLotacoes(roster)
        .map(pair=>({...pair,name:label(pair.filter.management,'')+' — '+label(pair.filter.building,'')}))
        .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
      if(!available.length)throw new Error('Nenhuma lotação com colaboradores.');
      setBatchTotal(available.length);
      const geo=await getIssueLocation();
      for(let index=0;index<available.length;index++){
        if(!mounted.current)break;
        const g=available[index];
        const prefix=(index+1)+'/'+available.length+' — '+g.name;
        setProgress({done:0,total:g.count,name:prefix});
        try{
          const {groupRecord:r,records}=await generateOne(period,geo,g.filter,prefix+' — ');
          const file:BatchFile={name:g.name,code:r.snapshot.code,revision:r.revision,count:r.snapshot.items.length,period};
          // A emissão é persistida antes da preparação do arquivo. Uma falha de PDF não perde o código.
          if(!mounted.current)break;
          setProgress({done:g.count,total:g.count,name:prefix+' — preparando PDF'});
          try {
            file.pdf=await prepareGroupPdf(r,records);
          } catch(e) {
            file.pdfError=e instanceof Error?e.message:'Falha ao preparar PDF.';
          }
          if(mounted.current)setFiles(prev=>[...prev,file]);
        }catch(e){
          setFailures(prev=>[...prev,{name:g.name,error:e instanceof Error?e.message:'Falha na geração.'}]);
        }
      }
    }catch(e){setError(e instanceof Error?e.message:'Falha ao gerar relatórios.');}
    finally{
      running.current=false;
      if(mounted.current){setBusy(false);setAllHistory(true);setPage(1);setHistoryRefresh(n=>n+1);}
    }
  };

  // Cada clique exige sessão/perfil válido na API e registra a solicitação.
  const downloadReport=async(code:string,prepared?:PreparedPdf)=>{
    if(!allowed||downloadRunning.current)return;
    downloadRunning.current=true;setDownloadCode(code);setDownloadError('');
    try {
      const pdf=prepared ?? await prepareGroupPdfFromHistory(code);
      if(!mounted.current)return;
      await glpiService.registerGroupReprint(code);
      if(!mounted.current)return;
      savePdf(pdf);
      // Se foi uma recuperação de erro, deixa o arquivo disponível para outros downloads.
      setFiles(prev=>prev.map(f=>f.code===code?{...f,pdf,pdfError:undefined}:f));
    }catch(e){if(mounted.current)setDownloadError(e instanceof Error?e.message:'Não foi possível baixar o relatório.');}
    finally{downloadRunning.current=false;if(mounted.current)setDownloadCode('');}
  };

  if(!allowed)return <main className="p-8">Perfil não autorizado. <Link to="/dashboard">Voltar</Link></main>;
  return <main className="min-h-screen bg-slate-50 p-6">
    <section className="max-w-5xl mx-auto rounded-lg bg-white border p-6 space-y-5">
      <Link to="/dashboard" className="text-blue-700 underline">Voltar ao RDA Individual</Link>
      <h1 className="text-2xl font-bold">RDA Consolidado por Gerência e Localização</h1>
      <p className="text-sm text-slate-600">Escolha a competência, a gerência e/ou a localização física. Prepostos e Super-Admin podem emitir para todas as lotações.</p>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={legacy} disabled={busy||!initialized} onChange={e=>{setLegacy(e.target.checked);setPage(1);setAllHistory(false);setBatchMode(false);setFiles([]);}}/> Consultar somente histórico antigo por gerência (GLPI)</label>
      <div className="grid md:grid-cols-3 gap-4">
        <label className="space-y-1"><span className="block font-semibold">Competência</span><select className="border rounded p-2 w-full" value={period} disabled={busy||!initialized} onChange={e=>{setPeriod(e.target.value);setPage(1);}}>{periods.map(p=><option key={p}>{p}</option>)}</select></label>
        {legacy?<label className="space-y-1 md:col-span-2"><span className="block font-semibold">Gerência de lotação (GLPI — por ID)</span><select className="border rounded p-2 w-full" value={group} disabled={busy} onChange={e=>{setGroup(Number(e.target.value));setPage(1);}}>{groups.map(g=><option key={g.id} value={g.id}>{decodeGlpiLabel(g.name)} ({g.count})</option>)}</select></label>:<>
          <label className="space-y-1"><span className="block font-semibold">Gerência</span><select className="border rounded p-2 w-full" value={management} disabled={busy||!initialized} onChange={e=>{setManagement(e.target.value);setPage(1);setAllHistory(false);}}><option value="">Todas as gerências</option>{managements.map(g=><option key={g} value={g}>{label(g,'')} ({catalog.filter(m=>matches(m.gerencia,g)&&matches(m.localizacao_fisica,building)).length})</option>)}</select></label>
          <label className="space-y-1"><span className="block font-semibold">Localização física da gerência (prédio)</span><select className="border rounded p-2 w-full" value={building} disabled={busy||!initialized} onChange={e=>{setBuilding(e.target.value);setPage(1);setAllHistory(false);}}><option value="">Todas as localizações</option>{buildings.map(b=><option key={b} value={b}>{label(b,'')} ({catalog.filter(m=>matches(m.localizacao_fisica,b)&&matches(m.gerencia,management)).length})</option>)}</select></label>
        </>}
      </div>
      {!legacy&&<p className="text-sm text-slate-700 border rounded p-3">A gerência e a localização física são lidas do Agrupamento do usuário no GLPI. O lote gera um PDF para cada combinação, incluindo a localização “Não informada” quando o campo estiver vazio.</p>}
      {!legacy&&!loading&&missingBuilding>0&&<p role="status" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-3">{missingBuilding} colaborador(es) sem o campo dinâmico Localização física Gerencia preenchido no GLPI. Serão agrupados separadamente como “Não informada”.</p>}
      {legacy&&<p className="text-sm text-slate-600">Esta opção permite apenas consultar e baixar relatórios já emitidos. Desmarque-a para gerar novos relatórios.</p>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {downloadError&&<p role="alert" className="text-red-700">{downloadError}</p>}
      {loading?<p>Carregando colaboradores...</p>:<div className="border rounded p-4">
        <h2 className="font-semibold">{members.length} colaboradores autorizados</h2>
        <div className="max-h-60 overflow-y-auto mt-2 text-sm">{members.map(m=><div key={m.id} className="border-b py-2"><b>{m.name}</b>{!m.active?' (inativo)':''}{!legacy&&<div className="text-slate-600">{label(asOption(m.gerencia),'')} · {label(asOption(m.localizacao_fisica),'')}</div>}</div>)}</div>
        {!members.length&&<p className="text-sm text-slate-600">Nenhum colaborador corresponde à seleção.</p>}
      </div>}
      {!legacy&&<div className="flex flex-wrap gap-2">
        <button className="bg-blue-700 text-white rounded px-5 py-3 disabled:opacity-50" disabled={busy||!!downloadCode||loading||!period||!members.length} onClick={generateSeparate}>{busy&&batchMode?"Gerando PDFs...":`Gerar PDFs por gerência e localização física (${lotacoes.length})`}</button>
        <button className="border border-blue-700 text-blue-700 rounded px-5 py-3 disabled:opacity-50" disabled={busy||!!downloadCode||loading||!members.length||!period} onClick={generate}>{busy&&!batchMode?'Gerando...':'Gerar consolidado único da seleção'}</button>
      </div>}
      {busy&&<div className="space-y-2"><p>Processando {progress.done} de {progress.total}: {progress.name}</p><progress className="w-full" max={Math.max(1,progress.total)} value={progress.done}/><p className="text-sm">Mantenha esta página aberta até finalizar.</p></div>}
      {batchMode&&<section className="border rounded p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold flex items-center gap-2"><FileCheck className="w-5 h-5 text-green-700"/> Arquivos para download</h2>
          <span className="text-sm font-semibold text-slate-700">{files.filter(f=>f.pdf).length} de {batchTotal} PDFs prontos</span>
        </div>
        <progress aria-label="Progresso do lote" className="w-full" max={Math.max(1,batchTotal)} value={files.length+failures.length}/>
        <p className="text-sm">{files.length} relatórios registrados · {failures.length} falhas de emissão · {files.filter(f=>f.pdfError).length} PDFs pendentes{busy?' · em processamento':' · processamento encerrado'}</p>
        <p className="text-sm text-slate-600">Baixe cada PDF diretamente, sem abrir a impressão do navegador. Os relatórios registrados também estarão disponíveis no histórico da competência.</p>
        {files.map(f=><div key={f.code} className="border rounded p-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="min-w-0"><b>{f.name}</b> · V{f.revision} · {f.count} colaboradores<br/>{f.period}
            {f.pdf?<span className="block text-green-700">PDF pronto · {(f.pdf.blob.size/1024/1024).toFixed(2)} MB</span>:<span className="block text-amber-700">Relatório registrado — PDF pendente. {f.pdfError}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link className="text-blue-700 underline" to={'/consolidado/print?code='+f.code} target="_blank" rel="noopener noreferrer">Visualizar</Link>
            <button type="button" disabled={!!downloadCode} onClick={()=>downloadReport(f.code,f.pdf)} className="flex items-center gap-2 rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50">
              {downloadCode===f.code?<Loader2 className="h-4 w-4 animate-spin"/>:<Download className="h-4 w-4"/>}{downloadCode===f.code?'Preparando...':f.pdf?'Baixar PDF':'Preparar e baixar PDF'}
            </button>
          </div>
        </div>)}
        {failures.map(f=><p key={f.name} className="text-sm text-red-700">{f.name}: {f.error}</p>)}
        {!busy&&failures.length>0&&<p className="text-sm">É possível repetir a geração; documentos sem alterações reutilizam os códigos existentes.</p>}
      </section>}
      <div className="border-t pt-4 space-y-3"><h2 className="font-bold">Histórico de consolidados</h2>
        {!legacy&&<label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={allHistory} disabled={busy} onChange={e=>{setAllHistory(e.target.checked);setPage(1);}}/> Mostrar histórico de todos os filtros desta competência</label>}
        {history?.items.length===0&&<p>Nenhuma emissão neste filtro.</p>}
        {history?.items.map(r=><div key={r.code} className="border rounded p-3 flex flex-wrap justify-between gap-2 text-sm"><div><b>V{r.revision}</b> · {r.revision===r.latest_revision?'Última versão emitida neste escopo':'Versão anterior'} · {r.partial?'Escopo de equipe (legado)':'Escopo completo'} · {r.count} colaboradores<br/>{r.group_name&&<>{decodeGlpiLabel(r.group_name)}{r.building_name?' — '+decodeGlpiLabel(r.building_name):''}<br/></>}{new Date(r.issued_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</div><div className="flex flex-wrap items-center gap-3"><Link className="text-blue-700 underline" to={'/consolidado/print?code='+r.code}>Visualizar / reimprimir</Link><button type="button" disabled={!!downloadCode} onClick={()=>downloadReport(r.code,files.find(f=>f.code===r.code)?.pdf)} className="flex items-center gap-2 border border-blue-700 text-blue-700 rounded px-3 py-2 disabled:opacity-50">{downloadCode===r.code?<Loader2 className="h-4 w-4 animate-spin"/>:<Download className="h-4 w-4"/>}{downloadCode===r.code?'Preparando...':'Baixar PDF'}</button></div></div>)}
        <div className="flex gap-3"><button disabled={page<=1||busy} onClick={()=>setPage(page-1)} className="border rounded px-3 disabled:opacity-40">Anterior</button><span>Página {page}</span><button disabled={!history?.has_more||busy} onClick={()=>setPage(page+1)} className="border rounded px-3 disabled:opacity-40">Próxima</button></div>
      </div>
    </section>
  </main>;
}
