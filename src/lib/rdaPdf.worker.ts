import * as pdfMakeModule from 'pdfmake/build/pdfmake';
import * as fontModule from 'pdfmake/build/vfs_fonts';
import { consolidatedDefinition } from './rdaPdfDefinition';
import type { RDAGroupRecord, RDARecord } from './glpi';

type Job = { group: RDAGroupRecord; records: RDARecord[]; verifyUrl: string };
type Result = { blob: Blob } | { error: string };
const ctx = self as unknown as { onmessage: ((event: MessageEvent<Job>) => void) | null; postMessage: (result: Result) => void };
const pdfMake = (pdfMakeModule as typeof pdfMakeModule & { default?: typeof pdfMakeModule }).default ?? pdfMakeModule;
const bundledFonts = fontModule as unknown as { default?: Record<string, string>; vfs?: Record<string, string> };
const vfs = bundledFonts.default ?? bundledFonts.vfs ?? fontModule as unknown as Record<string, string>;

const fail = () => ctx.postMessage({ error: 'Não foi possível montar o PDF. O relatório registrado permanece no histórico.' });
self.addEventListener('unhandledrejection', event => { event.preventDefault(); fail(); });
ctx.onmessage = ({ data }) => {
  try {
    const definition = consolidatedDefinition(data.group, data.records, data.verifyUrl);
    pdfMake.createPdf(definition, undefined, undefined, vfs).getBlob(blob => {
      if (blob.type !== 'application/pdf' || !blob.size) { fail(); return; }
      ctx.postMessage({ blob });
    });
  } catch {
    fail();
  }
};
