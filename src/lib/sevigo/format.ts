// How Sèvi Go writes and reads amounts, dates and invoice statuses. One place,
// so a status has the same name and colour on every screen.
import { colors } from '../../theme/tokens';
import { getLang, tr, locale } from '../../i18n';
import type { SevigoInvoiceStatus } from './types';

// The space before F never breaks, so an amount stays on one line.
export const money = (n: number) => `${n.toLocaleString(locale())}\u00A0F`;

/** "1 facture", "2 factures". French keeps the singular for zero, English doesn't. */
export const plural = (n: number, one: string, many: string) =>
  tr((getLang() === 'en' ? n === 1 : n < 2) ? one : many, { n: n.toLocaleString(locale()) });

// Amounts typed as "15 000" or "15.000" must not be read as 15.
export const toInt = (s: string) => parseInt(s.replace(/\D/g, ''), 10) || 0;
export const toDecimal = (s: string) => parseFloat(s.replace(',', '.')) || 0;

/** Groups the digits while an amount is typed: 15000 → 15 000. */
export function typedAmount(s: string): string {
  const digits = s.replace(/\D/g, '').slice(0, 10);
  return digits ? Number(digits).toLocaleString(locale()) : '';
}

export const shortDate = (d: string | Date) => new Date(d).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
export const longDate = (d: string | Date) => new Date(d).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });

export const INVOICE_STATUS: Record<SevigoInvoiceStatus, { label: string; color: string }> = {
  pending_fee: { get label() { return tr('À débloquer'); }, color: colors.terreDark },
  draft: { get label() { return tr('À envoyer'); }, color: colors.encre },
  sent: { get label() { return tr('Envoyée'); }, color: colors.soleilDark },
  paid: { get label() { return tr('Payée'); }, color: colors.vertDark },
  overdue: { get label() { return tr('En retard'); }, color: colors.terreDark },
  cancelled: { get label() { return tr('Annulée'); }, color: colors.textMuted },
};
