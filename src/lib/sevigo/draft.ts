// The invoice being written. Leaving the form (a tab, the back button) used to
// throw away what was typed; it is kept here until it is created, cleared, the
// app is closed or the account signs out.
import type { SevigoInvoiceTemplate } from './types';

export type DraftLine = { id: string; description: string; quantity: string; unitPrice: string };
export type InvoiceDraft = {
  savedClientId?: string; saveNewClient: boolean;
  clientName: string; clientEmail: string; clientContact: string;
  lines: DraftLine[];
  discountPct: string; discountFlat: string;
  dueChoice: 'none' | 'custom' | number; dueText: string;
  template: SevigoInvoiceTemplate;
};

let current: InvoiceDraft | null = null;

export const getInvoiceDraft = () => current;
export const clearInvoiceDraft = () => { current = null; };
/** Only a form with something in it is worth bringing back. */
export function keepInvoiceDraft(d: InvoiceDraft) {
  const started = d.clientName.trim() || d.lines.some(l => l.description.trim() || l.unitPrice);
  current = started ? d : null;
}
