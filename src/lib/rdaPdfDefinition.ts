import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { RDAGroupRecord, RDARecord, TicketReport } from './glpi';
import { decodeGlpiLabel } from './glpiLabel';
import { RDA_LOGO } from './rdaLogo';

const blue = '#174a87';
const slate = '#334155';
const pale = '#e2e8f0';
const notInformed = 'Não informada';
const label = (value?: string) => decodeGlpiLabel(value) || notInformed;
const dateTime = (value: string) => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const slug = (value: string) => decodeGlpiLabel(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');

export function consolidatedFileName(record: RDAGroupRecord): string {
  const s = record.snapshot;
  const scope = s.scope.startsWith('RDA:') ? 'F' + s.scope.slice(4, 16) : 'G' + s.group_id;
  // Limita apenas as partes descritivas; código de escopo/versão permanece no final.
  return ['RDA', slug(s.period).slice(0, 35), slug(s.group_name).slice(0, 75),
    slug(s.building_name || '').slice(0, 45), scope, 'V' + record.revision].filter(Boolean).join('_') + '.pdf';
}

function browserName(ua = ''): string {
  return /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' :
    /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ua || 'Não identificado';
}

function field(name: string, value: string | number | undefined, fontSize = 9): Content {
  return { text: [{ text: name + ': ', bold: true }, String(value ?? '')], fontSize, margin: [0, 2, 0, 2] };
}

function header(text: string): TableCell {
  return { text, bold: true, color: slate, fillColor: pale, fontSize: 9 };
}

function sectionTitle(text: string): Content {
  return { text, fontSize: 13, bold: true, color: blue, margin: [0, 15, 0, 8] };
}

function table(widths: Array<number | string>, body: TableCell[][], repeatHeader = false): Content {
  return {
    table: { widths, body, ...(repeatHeader ? { headerRows: 1, keepWithHeaderRows: 1 } : {}) },
    layout: {
      hLineWidth: () => 0.5, vLineWidth: () => 0.5,
      hLineColor: () => '#94a3b8', vLineColor: () => '#94a3b8',
      paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 5, paddingBottom: () => 5,
    },
  };
}

function verifyBox(title: string, fields: Content[]): Content {
  return {
    margin: [0, 12, 0, 0],
    table: { widths: ['*'], body: [[{ stack: [
      { text: title, bold: true, color: blue, fontSize: 10, margin: [0, 0, 0, 4] },
      ...fields,
      { text: 'Registro de emissão; não comprova aprovação ou assinatura eletrônica.', italics: true, color: slate, fontSize: 8, margin: [0, 5, 0, 0] },
    ] }]] },
    layout: { hLineColor: () => blue, vLineColor: () => blue, hLineWidth: () => 0.8, vLineWidth: () => 0.8,
      paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 6, paddingBottom: () => 6 },
  };
}

// Fragmentos curtos evitam o problema de perder linhas grandes quando um chamado
// atravessa páginas. Preserva todos os caracteres (incluindo quebras de linha).
export function splitDescription(value: string): string[] {
  if (!value) return [''];
  const units = Array.from(value);
  const result: string[] = [];
  let start = 0;
  while (start < units.length) {
    const limit = Math.min(start + 600, units.length);
    let end = start, lines = 0, lastBreak = -1;
    while (end < limit) {
      if (units[end] === '\n') lines++;
      if (/\s/u.test(units[end])) lastBreak = end + 1;
      end++;
      if (lines >= 8) break;
    }
    if (end < units.length && lines < 8 && lastBreak > start + 300) end = lastBreak;
    result.push(units.slice(start, end).join(''));
    start = end;
  }
  return result;
}

function ticketRows(date: string, item: TicketReport): TableCell[][] {
  return splitDescription(item.descricao || '').map((part, i)=>{
    const dateCell: TableCell = { text: date, fontSize: 8, bold: true };
    const descriptionCell: TableCell = { stack: [
      { text: (item.titulo || '') + (i ? ' — continuação' : ''), bold: true, margin: [0, 0, 0, 3] },
      { text: part, fontSize: 9 },
    ] };
    const ticketCell: TableCell = { text: '#' + item.id, color: blue, alignment: 'center', bold: true };
    return [dateCell, descriptionCell, ticketCell];
  });
}

function activities(record: RDARecord): Content {
  const data = record.snapshot;
  const byDate = new Map<string, TicketReport[]>();
  for (const ticket of data.tickets) {
    const date = ticket.data_referencia || ticket.data_criacao.split(' ')[0];
    const current = byDate.get(date);
    if (current) current.push(ticket);
    else byDate.set(date, [ticket]);
  }
  const body: TableCell[][] = [[header('Data / Dia'), header('Atividades realizadas'), header('Chamados')]];
  for (const date of data.dates) {
    const day = new Date(date + 'T12:00:00');
    const dateText = day.toLocaleDateString('pt-BR') + '\n' + day.toLocaleDateString('pt-BR', { weekday: 'long' });
    const items = byDate.get(date) || [];
    if (!items.length) body.push([{ text: dateText, fontSize: 8, bold: true }, { text: 'Sem lançamento', color: slate, bold: true }, { text: '-', alignment: 'center' }]);
    for (const item of items) body.push(...ticketRows(dateText, item));
  }
  const knownDates = new Set(data.dates);
  for (const [date, items] of byDate) if (!knownDates.has(date)) {
    for (const item of items) body.push(...ticketRows(date || notInformed, item));
  }
  if (body.length === 1) body.push([{ text: '-', color: slate }, { text: 'Sem lançamento', color: slate }, { text: '-', alignment: 'center' }]);
  return table([68, '*', 57], body, true);
}

function individual(record: RDARecord, verifyUrl: string): Content[] {
  const d = record.snapshot;
  const user = d.user;
  const fields: TableCell[][] = [
    [field('COLABORADOR', user.name), field('NOME DE USUÁRIO', user.username)],
    [field('CHAVE', user.chave), field('GERÊNCIA', label(user.gerencia))],
    ...(user.localizacao_fisica !== undefined ? [[field('LOCALIZAÇÃO FÍSICA', label(user.localizacao_fisica)), field('CARGO', user.profile)]] : [[field('CARGO', user.profile), field('E-MAIL', user.email)]]),
    ...(user.localizacao_fisica !== undefined ? [[field('E-MAIL', user.email), field('ATIVIDADE', label(user.entidade))], [field('PERÍODO', d.period), { text: '' }]] : [[field('ATIVIDADE', label(user.entidade)), field('PERÍODO', d.period)]]),
  ];
  return [
    { pageBreak: 'before', columns: [
      { stack: [
        { text: 'Relatório Diário de Atividade - RDA', style: 'titleSmall' },
        { text: 'Contrato: ' + d.contract + ' - G4F SOLUÇÕES CORPORATIVAS LTDA', fontSize: 9, bold: true },
      ] },
      { image: RDA_LOGO, fit: [92, 32], alignment: 'right', width: 92 },
    ], columnGap: 12, margin: [0, 0, 0, 12] },
    table(['*', '*'], fields),
    { text: '', margin: [0, 6, 0, 0] },
    activities(record),
    { unbreakable: true, margin: [0, 34, 0, 0], columns: [
      { stack: [
        { text: '________________________________', alignment: 'center' },
        { text: 'ASSINATURA DO COLABORADOR', bold: true, alignment: 'center', fontSize: 9, margin: [0, 4, 0, 0] },
        { text: user.name, alignment: 'center', fontSize: 9 },
      ] },
      { stack: [
        { text: '________________________________', alignment: 'center' },
        { text: 'APROVAÇÃO / VALIDAÇÃO', bold: true, alignment: 'center', fontSize: 9, margin: [0, 4, 0, 0] },
        { text: user.preposto || 'Preposto não cadastrado', alignment: 'center', fontSize: 9, bold: true },
        { text: 'Preposto responsável', alignment: 'center', color: slate, fontSize: 8 },
      ] },
    ], columnGap: 25 },
    verifyBox('REGISTRO DE EMISSÃO / VALIDAÇÃO ELETRÔNICA G4F', [
      field('EMITIDO POR', d.currentUser.name + ' (' + d.currentUser.username + ')', 8),
      field('PERFIL DO EMISSOR', d.currentUser.profile, 8),
      field('DATA/HORA (Brasília)', dateTime(d.issued_at), 8),
      field('VERSÃO DO DOCUMENTO', record.revision, 8),
      field('MÉTODO', 'Sessão autenticada via senha individual', 8),
      field('IP DE ORIGEM', d.ip || 'Não identificado', 8),
      field('NAVEGADOR', browserName(d.browser), 8),
      field('LOCALIZAÇÃO INFORMADA PELO NAVEGADOR', d.location, 8),
      field('CÓDIGO DE AUTENTICIDADE', d.code, 8),
      field('SHA-256 DO REGISTRO', record.sha256, 8),
      { text: [{ text: 'CONSULTA: ', bold: true }, { text: verifyUrl, link: verifyUrl, color: blue }], fontSize: 8 },
    ]),
  ];
}

/** Valida a composição e usa exclusivamente os snapshots já emitidos, na ordem registrada. */
export function orderedGroupRecords(group: RDAGroupRecord, records: RDARecord[]): RDARecord[] {
  const { items, period } = group.snapshot;
  const byCode = new Map(records.map(record => [record.snapshot.code, record]));
  if (!items.length || byCode.size !== items.length || records.length !== items.length) throw new Error('Composição do consolidado divergente.');
  const seen = new Set<string>();
  return items.map(item => {
    const record = byCode.get(item.code);
    if (!record || seen.has(item.code) || record.sha256 !== item.sha256 ||
        record.snapshot.period !== period || Number(record.snapshot.user.id) !== Number(item.user_id) ||
        record.revision !== item.revision || record.snapshot.tickets.length !== item.ticket_count) {
      throw new Error('Integridade do RDA individual divergente.');
    }
    seen.add(item.code);
    return record;
  });
}

export function consolidatedDefinition(group: RDAGroupRecord, records: RDARecord[], verifyUrl: string): TDocumentDefinitions {
  const ordered = orderedGroupRecords(group, records);
  const s = group.snapshot;
  const filtered = s.management_filter !== undefined;
  const general = s.group_id === 0 && (!filtered || (!s.management_filter && !s.building_filter));
  const total = s.items.reduce((n, item) => n + item.ticket_count, 0);
  const withTickets = s.items.filter(item => item.ticket_count > 0).length;
  const showManagement = general || filtered;
  const indexWidths: Array<string | number> = [20, '*', ...(showManagement ? [104] : []), ...(filtered ? [90] : []), 38, 50];
  const indexRows: TableCell[][] = [[header('Nº'), header('Colaborador'), ...(showManagement ? [header('Gerência')] : []), ...(filtered ? [header('Localização física')] : []), header('Versão'), header('Chamados')]];
  s.items.forEach((item, n) => indexRows.push([
    String(n + 1), item.name, ...(showManagement ? [label(item.gerencia)] : []),
    ...(filtered ? [label(item.localizacao_fisica)] : []), { text: String(item.revision), alignment: 'center' }, { text: String(item.ticket_count), alignment: 'center' },
  ]));
  const content: Content[] = [
    { image: RDA_LOGO, fit: [124, 42], margin: [0, 0, 0, 20] },
    { text: 'RELATÓRIO CONSOLIDADO ' + (general ? 'GERAL ' : '') + 'DE ATIVIDADES — PETROBRAS TEC', style: 'title', margin: [0, 0, 0, 15] },
    field('Contrato', s.contract + ' — G4F SOLUÇÕES CORPORATIVAS LTDA', 11),
    field('Gerência', label(s.group_name), 11),
    ...(filtered ? [field('Localização física', label(s.building_name || 'Todas as localizações'), 11)] : []),
    field('Competência', s.period, 11),
    field('Escopo', filtered ? 'Todos os colaboradores que atendem aos filtros de lotação' : s.scope === 'ALL' ?
      (general ? 'Todos os colaboradores das gerências e perfis operacionais' : 'Todos os colaboradores cadastrados na gerência') : 'Equipe autorizada do preposto', 10),
    sectionTitle('Resumo do consolidado'),
    table(['*', '*'], [[field('Colaboradores', s.items.length), field('Chamados', total)], [field('Com atividades', withTickets), field('Sem atividades', s.items.length - withTickets)]]),
    verifyBox('AUTENTICIDADE DO CONSOLIDADO', [
      field('Emissor', s.issuer.name + ' (' + s.issuer.username + ') — ' + s.issuer.profile),
      field('Emissão (Brasília)', dateTime(s.issued_at)),
      field('Versão', group.revision),
      field('Código', s.code),
      field('SHA-256', group.sha256),
      { text: [{ text: 'Consulta: ', bold: true }, { text: verifyUrl, link: verifyUrl, color: blue }], fontSize: 9 },
    ]),
    { text: 'Índice de colaboradores', style: 'titleSmall', pageBreak: 'before', margin: [0, 0, 0, 12] },
    table(indexWidths, indexRows, true),
    ...ordered.flatMap(record => individual(record, verifyUrl)),
  ];
  return {
    pageSize: 'A4', pageMargins: [34, 33, 34, 43],
    info: { title: consolidatedFileName(group).replace(/\.pdf$/, ''), author: 'G4F Soluções Corporativas', subject: 'RDA consolidado — ' + s.period },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: '#0f172a', lineHeight: 1.12 },
    styles: { title: { fontSize: 21, bold: true, color: blue }, titleSmall: { fontSize: 15, bold: true, color: blue } },
    footer: (currentPage, pageCount) => ({
      margin: [34, 10, 34, 0], columns: [
        { text: 'Portal RDA — G4F SOLUÇÕES | Documento interno', color: slate, fontSize: 8 },
        { text: currentPage + ' / ' + pageCount, alignment: 'right', color: slate, fontSize: 8 },
      ],
    }),
    content,
  };
}
