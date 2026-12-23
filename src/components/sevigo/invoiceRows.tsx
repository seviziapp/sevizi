// How an invoice reads in a list: on the home page and on the invoices page.
import React from 'react';
import { Text, View } from 'react-native';
import { colors, text } from '../../theme/tokens';
import { ListRow, StatusPill, type } from './kit';
import type { Column } from './kit';
import { money, shortDate } from '../../lib/sevigo/format';
import type { SevigoInvoice } from '../../lib/sevigo/types';
import { tr } from '../../i18n';

const unpaid = (i: SevigoInvoice) => i.status !== 'paid' && i.status !== 'cancelled';
const Meta = ({ children, late }: { children: React.ReactNode; late?: boolean }) => (
  <Text style={[type.meta, late && { color: colors.terreDark }]} numberOfLines={1}>{children}</Text>
);

/** `content`: the width the table has. When it is short, the number goes under the name so the name isn't cut. */
export const invoiceColumns = (content: number): Column<SevigoInvoice>[] => [
  {
    key: 'client', label: tr('Client'), flex: 2, render: i => (
      <>
        <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{i.clientName}</Text>
        {content < 760 && <Meta>{i.number}</Meta>}
      </>
    ),
  },
  ...(content < 760 ? [] : [{ key: 'number', label: tr('Numéro'), width: 92, render: (i: SevigoInvoice) => <Meta>{i.number}</Meta> }]),
  { key: 'date', label: tr('Date'), width: 76, extra: true, render: i => <Meta>{shortDate(i.createdAt)}</Meta> },
  { key: 'due', label: tr('Échéance'), width: 84, render: i => <Meta late={i.status === 'overdue'}>{i.dueDate && unpaid(i) ? shortDate(i.dueDate) : '–'}</Meta> },
  { key: 'total', label: tr('Montant'), width: 116, right: true, render: i => <Text style={type.amount} numberOfLines={1}>{money(i.total)}</Text> },
  { key: 'status', label: tr('Statut'), width: 112, render: i => <StatusPill status={i.status} /> },
];

export function InvoicePhoneRow({ invoice: i }: { invoice: SevigoInvoice }) {
  return (
    <ListRow
      title={i.clientName}
      detail={i.dueDate && unpaid(i)
        ? <Meta late={i.status === 'overdue'}>{tr('À payer le {date}', { date: shortDate(i.dueDate) })}</Meta>
        : `${i.number} · ${shortDate(i.createdAt)}`}
      end={<View style={{ alignItems: 'flex-end', gap: 4 }}><Text style={type.amount}>{money(i.total)}</Text><StatusPill status={i.status} /></View>}
    />
  );
}
