"use client";

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { FileText, Download, LogOut, Filter, CalendarDays, Loader2, Users, AlertCircle, ExternalLink } from "lucide-react";
import { decodeGlpiLabel } from '@/lib/glpiLabel';
import { glpiService, TicketReport, GLPIUser } from '@/lib/glpi';
import { getPeriodDates } from '@/lib/period';
import { getIssueLocation } from '@/lib/issueLocation';
import { showError, showSuccess } from '@/utils/toast';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

const allLots = '__TODAS__';
const noLot = '__SEM_INFORMACAO__';
const lotValue = (value?: string) => value || noLot;
const lotLabel = (value: string) => value === noLot ? 'Não informada' : decodeGlpiLabel(value);

const Dashboard = () => {
  const [tickets, setTickets] = useState<TicketReport[]>([]);
  const [periods, setPeriods] = useState<string[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>("");
  const [managementFilter, setManagementFilter] = useState(allLots);
  const [buildingFilter, setBuildingFilter] = useState(allLots);
  const [subordinates, setSubordinates] = useState<GLPIUser[]>([]);
  const [selectedColaborador, setSelectedColaborador] = useState<GLPIUser | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingPeriods, setLoadingPeriods] = useState(true);
  const [loadedSelection, setLoadedSelection] = useState<string | null>(null);
  const requestId = useRef(0);
  const issuingRef = useRef(false);
  const [issuing, setIssuing] = useState(false);
  
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const isSuperAdmin = user?.profile_id === 4;
  const hasGlobalRdaAccess = isSuperAdmin || user?.profile_id === 11;
  const isManager = hasGlobalRdaAccess || user?.profile_id === 10;

  const collaboratorOptions = useMemo(() => {
    if(!user)return [];
    return subordinates.some(s=>s.id===user.id)?subordinates:[user,...subordinates];
  },[subordinates,user]);
  const managementOptions = useMemo(()=>[...new Set(collaboratorOptions.map(u=>lotValue(u.gerencia)))].sort((a,b)=>lotLabel(a).localeCompare(lotLabel(b),'pt-BR')),[collaboratorOptions]);
  const buildingOptions = useMemo(()=>[...new Set(collaboratorOptions.map(u=>lotValue(u.localizacao_fisica)))].sort((a,b)=>lotLabel(a).localeCompare(lotLabel(b),'pt-BR')),[collaboratorOptions]);
  const filterOptions=(management:string,building:string)=>collaboratorOptions.filter(u=>
    (!hasGlobalRdaAccess||management===allLots||lotValue(u.gerencia)===management) &&
    (!hasGlobalRdaAccess||building===allLots||lotValue(u.localizacao_fisica)===building));
  const visibleCollaborators=filterOptions(managementFilter,buildingFilter);

  useEffect(() => {
    if (user) document.title = `Dashboard RDA - ${user.name}`;
  }, [user]);

  useEffect(() => {
    const init = async () => {
      if (!user) return;
      setLoadingPeriods(true);
      try {
        const availablePeriods = await glpiService.getPeriods();
        setPeriods(availablePeriods);
        const defaultPeriod = availablePeriods[0] || "";
        setSelectedPeriod(defaultPeriod);

        if (isManager) {
          const subs = await glpiService.getSubordinates(user.id);
          setSubordinates(subs);
          setManagementFilter(allLots);setBuildingFilter(allLots);
          setSelectedColaborador(subs.find(s=>s.id===user.id) || user);
          if (defaultPeriod) loadData(defaultPeriod, user.id);
        } else {
          setSelectedColaborador(user);
          if (defaultPeriod) loadData(defaultPeriod, user.id);
        }
      } catch (err) {
        showError("Erro na inicialização.");
      } finally {
        setLoadingPeriods(false);
      }
    };
    init();
  }, [user, isManager]);

  const loadData = async (period: string, userId: number) => {
    if (!period || !userId) return;
    const currentRequest = ++requestId.current;
    setLoading(true);
    setTickets([]);
    setLoadedSelection(null);
    try {
      const data = await glpiService.getTickets(period, userId);
      if (currentRequest !== requestId.current) return;
      setTickets(data);
      setLoadedSelection(`${period}:${userId}`);
    } catch (err) {
      if (currentRequest === requestId.current) showError("Erro ao carregar atividades.");
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  };

  const changeLotFilters=(management:string,building:string)=>{
    setManagementFilter(management);setBuildingFilter(building);
    const filtered=filterOptions(management,building);
    if(selectedColaborador&&filtered.some(u=>u.id===selectedColaborador.id))return;
    const target=filtered[0]||null;
    setSelectedColaborador(target);
    if(target&&selectedPeriod)loadData(selectedPeriod,target.id);
    else {requestId.current++;setTickets([]);setLoadedSelection(null);setLoading(false);}
  };

  const fullPeriodDates = useMemo(() => getPeriodDates(selectedPeriod).reverse(), [selectedPeriod]);

  const ticketsByDate = useMemo(() => {
    const map: Record<string, TicketReport[]> = {};
    tickets.forEach(t => {
      const date = t.data_referencia || t.data_criacao.split(' ')[0];
      if (!map[date]) map[date] = [];
      map[date].push(t);
    });
    return map;
  }, [tickets]);

  const getStatusClasses = (status: string) => {
    const s = status.toLowerCase();
    if (s.includes('atribuído') || s.includes('atribuido')) return "bg-blue-600 text-white border-blue-700";
    if (s.includes('pendente')) return "bg-amber-500 text-white border-amber-600";
    if (s.includes('solucionado')) return "bg-emerald-600 text-white border-emerald-700";
    if (s.includes('fechado')) return "bg-slate-900 text-white border-black";
    return "bg-slate-100 text-slate-600 border-slate-200";
  };

  const handleExportPDF = async () => {
    if (issuingRef.current || !selectedPeriod || !selectedColaborador || !user || loadedSelection !== `${selectedPeriod}:${selectedColaborador.id}`) return;
    issuingRef.current = true;
    setIssuing(true);
    try {
      const location = await getIssueLocation();
      const record = await glpiService.issueRDA(selectedColaborador.id, selectedPeriod, location);
      showSuccess(record.reused ? 'Conteúdo sem alterações: versão ' + record.revision + ' reutilizada.' : 'Nova versão ' + record.revision + ' registrada.');
      navigate('/print?code=' + record.snapshot.code, { state: { autoPrint: true } });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível registrar a emissão.');
    } finally {
      issuingRef.current = false;
      setIssuing(false);
    }
  };

  if (!user) return null;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b px-6 py-4 flex justify-between items-center sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <img src="https://raw.githubusercontent.com/clesiosantos/glpihmg4f/main/LOGOAZUL.png" alt="Logo" className="h-8 w-auto" />
          <h1 className="text-xl font-bold text-slate-800">Portal RDA</h1>
        </div>
        <div className="flex items-center gap-4">
          {hasGlobalRdaAccess && <Button variant="outline" onClick={() => navigate("/consolidado?" + new URLSearchParams({ period: selectedPeriod }))}>RDA por Gerência</Button>}
          <Button variant="outline" onClick={() => navigate("/validar")}>Validar RDA</Button>
          <div className="text-right hidden sm:block">
            <p className="text-sm font-bold text-slate-900">{user.name}</p>
            <p className="text-xs text-blue-600 font-medium">{user.profile}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={logout} className="hover:text-red-600"><LogOut className="w-5 h-5" /></Button>
        </div>
      </header>

      <main className="p-6 max-w-7xl mx-auto space-y-6">
        <Card className="bg-white border-none shadow-md">
          <CardHeader className="pb-3 border-b mb-4">
            <CardTitle className="text-lg flex items-center gap-2 text-slate-700">
              <Filter className="w-4 h-4 text-blue-600" /> Parâmetros de Filtro
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col md:flex-row md:flex-wrap gap-4 items-end">
              <div className="space-y-2 flex-1 w-full">
                <Label className="flex items-center gap-2 text-slate-600 font-semibold"><CalendarDays className="w-4 h-4" /> Período Operacional</Label>
                <Select value={selectedPeriod} onValueChange={(val) => { setSelectedPeriod(val); if(selectedColaborador)loadData(val, selectedColaborador.id); }}>
                  <SelectTrigger className="w-full bg-slate-50">
                    <SelectValue placeholder={loadingPeriods ? "Carregando..." : "Selecione o período"} />
                  </SelectTrigger>
                  <SelectContent>{periods.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
                </Select>
              </div>

              {hasGlobalRdaAccess && <>
                <div className="space-y-2 flex-1 w-full min-w-[180px]">
                  <Label className="font-semibold text-slate-600">Gerência</Label>
                  <Select value={managementFilter} disabled={issuing||loadingPeriods} onValueChange={v=>changeLotFilters(v,buildingFilter)}>
                    <SelectTrigger className="bg-slate-50"><SelectValue/></SelectTrigger>
                    <SelectContent><SelectItem value={allLots}>Todas as gerências</SelectItem>{managementOptions.map(v=><SelectItem key={v} value={v}>{lotLabel(v)}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 flex-1 w-full min-w-[180px]">
                  <Label className="font-semibold text-slate-600">Localização física / prédio</Label>
                  <Select value={buildingFilter} disabled={issuing||loadingPeriods} onValueChange={v=>changeLotFilters(managementFilter,v)}>
                    <SelectTrigger className="bg-slate-50"><SelectValue/></SelectTrigger>
                    <SelectContent><SelectItem value={allLots}>Todas as localizações</SelectItem>{buildingOptions.map(v=><SelectItem key={v} value={v}>{lotLabel(v)}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </>}

              {isManager && (
                <div className="space-y-2 flex-1 w-full">
                  <Label className="flex items-center gap-2 text-slate-600 font-semibold"><Users className="w-4 h-4" /> {hasGlobalRdaAccess ? 'Todos os colaboradores' : 'Equipe / Colaborador'}</Label>
                  <Select value={selectedColaborador?.id.toString()||""} disabled={issuing||loadingPeriods||!visibleCollaborators.length} onValueChange={(id) => {
                    const colab = visibleCollaborators.find(s => s.id === parseInt(id));
                    if (colab) { setSelectedColaborador(colab); loadData(selectedPeriod, colab.id); }
                  }}>
                    <SelectTrigger className="w-full bg-slate-50 border-blue-100">
                      <SelectValue placeholder={visibleCollaborators.length?"Selecione o colaborador":"Nenhum colaborador neste filtro"} />
                    </SelectTrigger>
                    <SelectContent>
                      {visibleCollaborators.map(sub => <SelectItem key={sub.id} value={sub.id.toString()}>{sub.name}{sub.id===user.id?" (Eu)":""}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="flex gap-2 w-full md:w-auto">
                <Button className="flex-1 md:w-40 bg-blue-700 hover:bg-blue-800" onClick={() => {if(selectedColaborador)loadData(selectedPeriod, selectedColaborador.id);}} disabled={loading||!selectedColaborador}>
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4 mr-2" />} Atualizar
                </Button>
                <Button variant="outline" className="flex gap-2" onClick={handleExportPDF} disabled={issuing || !selectedColaborador || !selectedPeriod || loading || loadedSelection !== `${selectedPeriod}:${selectedColaborador?.id}`}>
                  {issuing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {issuing ? "Registrando..." : "Gerar RDA"}
                </Button>
                <Button variant="outline" disabled={!selectedPeriod || !selectedColaborador || issuing} onClick={() => navigate("/historico?" + new URLSearchParams({ user_id: String(selectedColaborador?.id), period: selectedPeriod }))}>Histórico de emissões</Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-lg overflow-hidden bg-white">
          <CardContent className="p-0">
            <Table className="border-collapse">
              <TableHeader className="bg-slate-100">
                <TableRow>
                  <TableHead className="w-[140px] font-bold">Data / Dia</TableHead>
                  <TableHead className="font-bold">Atividades (Classificadas no Período)</TableHead>
                  <TableHead className="w-[150px] font-bold text-center">Tickets (GLPI)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={3} className="h-64 text-center"><Loader2 className="w-8 h-8 animate-spin mx-auto text-blue-600" /></TableCell></TableRow>
                ) : !selectedColaborador ? (
                  <TableRow><TableCell colSpan={3} className="h-32 text-center text-slate-400">Nenhum colaborador corresponde aos filtros.</TableCell></TableRow>
                ) : fullPeriodDates.length === 0 ? (
                  <TableRow><TableCell colSpan={3} className="h-32 text-center text-slate-400">Selecione um período para visualizar as datas.</TableCell></TableRow>
                ) : fullPeriodDates.map(date => {
                  const dayItems = ticketsByDate[date] || [];
                  const dateObj = new Date(date + 'T12:00:00');
                  
                  return (
                    <TableRow key={date} className="hover:bg-slate-50 align-top border-b border-slate-300">
                      <TableCell className="font-bold text-slate-800 py-4 align-top">
                        {dateObj.toLocaleDateString('pt-BR')}<br/>
                        <span className="text-xs text-slate-600 font-normal capitalize">
                          {dateObj.toLocaleDateString('pt-BR', { weekday: 'long' })}
                        </span>
                      </TableCell>
                      <TableCell className="py-4">
                        {dayItems.length > 0 ? (
                          <div className="space-y-4">
                            {dayItems.map((item, idx) => (
                              <div key={item.id} className={idx > 0 ? "pt-3 border-t border-slate-300" : ""}>
                                <div className="flex justify-between items-start gap-3">
                                  <div className="font-bold text-sm text-slate-800 flex-1">{item.titulo}</div>
                                  <span className={cn(
                                    "text-[9px] font-bold uppercase px-2 py-0.5 rounded border shadow-sm whitespace-nowrap",
                                    getStatusClasses(item.status)
                                  )}>
                                    {item.status}
                                  </span>
                                </div>
                                <div className="text-sm text-slate-800 mt-2 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{item.descricao}</div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-slate-500 text-sm py-2">
                            <AlertCircle className="w-3 h-3" /> Sem lançamentos registrados
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="py-4">
                        <div className="flex flex-wrap justify-center gap-1.5">
                          {dayItems.map(item => (
                            <a 
                              key={item.id} 
                              href={`/front/ticket.form.php?id=${item.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-1 bg-blue-50 text-blue-700 rounded border border-blue-200 hover:bg-blue-700 hover:text-white hover:border-blue-800 transition-all shadow-sm"
                              title={`Abrir ticket #${item.id} no GLPI`}
                            >
                              #{item.id}
                              <ExternalLink className="w-2 h-2 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </a>
                          ))}
                          {dayItems.length === 0 && <span className="text-slate-200 text-xs">-</span>}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

export default Dashboard;
