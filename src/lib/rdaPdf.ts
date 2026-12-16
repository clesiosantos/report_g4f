import { glpiService } from './glpi';
import type { RDAGroupRecord, RDARecord } from './glpi';
import { consolidatedFileName, orderedGroupRecords } from './rdaPdfDefinition';

export { consolidatedFileName };

export type PreparedPdf = { blob: Blob; filename: string };

/** Uma tarefa por worker: geração de PDFs grandes não bloqueia os controles da tela. */
export async function prepareGroupPdf(group: RDAGroupRecord, records: RDARecord[]): Promise<PreparedPdf> {
  const ordered = orderedGroupRecords(group, records);
  const blob = await new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL('./rdaPdf.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { clearTimeout(timeout); worker.terminate(); };
    const timeout = window.setTimeout(() => {
      finish(); reject(new Error('A preparação do PDF excedeu o tempo limite. Tente baixar pelo histórico.'));
    }, 5 * 60 * 1000);
    worker.onmessage = event => {
      finish();
      if (event.data?.blob instanceof Blob && event.data.blob.size && event.data.blob.type === 'application/pdf') resolve(event.data.blob);
      else reject(new Error(event.data?.error || 'PDF indisponível.'));
    };
    worker.onerror = event => { event.preventDefault(); finish(); reject(new Error('Não foi possível montar o PDF.')); };
    worker.onmessageerror = () => { finish(); reject(new Error('Não foi possível receber o arquivo PDF.')); };
    try {
      worker.postMessage({ group, records: ordered, verifyUrl: window.location.origin + import.meta.env.BASE_URL + 'validar' });
    } catch (error) { finish(); reject(error); }
  });
  return { blob, filename: consolidatedFileName(group) };
}

/** Recupera apenas registros já emitidos e autorizados. Não emite nova versão. */
export async function prepareGroupPdfFromHistory(code: string): Promise<PreparedPdf> {
  const group = await glpiService.getGroupRDA(code);
  const records: RDARecord[] = [];
  for (const item of group.snapshot.items) records.push(await glpiService.getGroupIndividual(code, item.code));
  return prepareGroupPdf(group, records);
}

export function savePdf(pdf: PreparedPdf): void {
  const url = URL.createObjectURL(pdf.blob);
  const a = document.createElement('a');
  a.href = url; a.download = pdf.filename; a.style.display = 'none';
  document.body.appendChild(a);
  try { a.click(); }
  finally {
    a.remove();
    // Não revoga imediatamente: alguns navegadores só leem o Blob após o clique.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
