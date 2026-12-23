// Sèvi Go — every invoice: find one by client or number, or by what is left to do with it.
import React, { useCallback, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { FileText, Plus } from 'lucide-react-native';
import { colors, spacing } from '../../src/theme/tokens';
import { Choice, DataList, Empty, LoadError, ScreenHeader, SearchField, s, useSearch } from '../../src/components/sevigo/kit';
import { useLayout } from '../../src/theme/responsive';
import { InvoicePhoneRow, invoiceColumns } from '../../src/components/sevigo/invoiceRows';
import { fetchSevigoInvoices } from '../../src/lib/sevigo/api';
import type { SevigoInvoice, SevigoInvoiceStatus } from '../../src/lib/sevigo/types';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

type Filter = 'all' | SevigoInvoiceStatus;

// What needs doing first, what is settled last.
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', get label() { return tr('Toutes'); } },
  { key: 'overdue', get label() { return tr('En retard'); } },
  { key: 'pending_fee', get label() { return tr('À débloquer'); } },
  { key: 'draft', get label() { return tr('À envoyer'); } },
  { key: 'sent', get label() { return tr('Envoyées'); } },
  { key: 'paid', get label() { return tr('Payées'); } },
  { key: 'cancelled', get label() { return tr('Annulées'); } },
];

export default function SevigoInvoices() {
  const { content } = useLayout('list');
  const router = useRouter();
  const { filter: asked } = useLocalSearchParams<{ filter?: Filter }>();
  const [invoices, setInvoices] = useState<SevigoInvoice[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    fetchSevigoInvoices()
      .then(inv => { setInvoices(inv); setFailed(false); })
      .catch(e => { reportError(e); setFailed(true); });
  }, []);
  useFocusEffect(load);
  // Opened from an amount on the home page. Used once, so it doesn't come back later.
  useFocusEffect(useCallback(() => {
    if (!asked) return;
    setFilter(asked); setSearch('');
    router.setParams({ filter: undefined } as any);
  }, [asked]));

  const all = invoices ?? [];
  const found = useSearch(all, search, i => `${i.clientName} ${i.number} ${i.clientContact ?? ''}`);
  const shown = filter === 'all' ? found : found.filter(i => i.status === filter);
  const count = (key: Filter) => (key === 'all' ? found.length : found.filter(i => i.status === key).length);
  const create = () => router.push('/sevigo/new-invoice');

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Factures')} action={{ label: tr('Nouvelle facture'), icon: Plus, onPress: create }} />
      {!invoices && !failed ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} /> : (
        <DataList
          top={
            <View style={{ gap: spacing.md, paddingBottom: spacing.lg }}>
              {failed && <LoadError onRetry={load} />}
              {all.length > 0 && (
                <>
                  <SearchField value={search} onChange={setSearch} placeholder={tr('Client ou numéro de facture…')} />
                  <Choice
                    label={tr('Statut')} layout="scroll" value={filter} onChange={setFilter}
                    options={FILTERS.filter(f => f.key === 'all' || f.key === filter || all.some(i => i.status === f.key)).map(f => ({ ...f, label: f.label, count: count(f.key) }))}
                  />
                </>
              )}
            </View>
          }
          rows={shown} keyOf={i => i.id} columns={invoiceColumns(content)}
          phone={i => <InvoicePhoneRow invoice={i} />} dim={i => i.status === 'cancelled'}
          onPress={i => router.push({ pathname: '/sevigo/invoice/[id]', params: { id: i.id } })}
          empty={failed ? <View /> : all.length === 0
            ? <Empty icon={FileText} title={tr('Aucune facture')} body={tr('Créez la première : elle apparaîtra ici avec son statut, de l’envoi au paiement.')} action={{ label: tr('Créer une facture'), onPress: create }} />
            : <Empty icon={FileText} title={tr('Aucun résultat.')} body={tr('Essayez un autre nom, ou affichez toutes les factures.')} action={{ label: tr('Tout afficher'), onPress: () => { setSearch(''); setFilter('all'); } }} />}
        />
      )}
    </SafeAreaView>
  );
}
