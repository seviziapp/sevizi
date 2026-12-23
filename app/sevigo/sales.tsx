// Sèvi Go POS — sales history, today's takings, and voiding a sale made by
// mistake (which puts the stock back). Unlimited plan.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ban, Banknote, ChevronRight, Receipt, Smartphone, Store } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { PosGate } from '../../src/components/PosGate';
import { DocumentActions } from '../../src/components/DocumentActions';
import { Card, Column, DataList, Empty, Figure, Figures, ListRow, LoadError, MiniButton, Panel, Pill, ScreenHeader, s, type } from '../../src/components/sevigo/kit';
import { alert } from '../../src/lib/alert';
import { fetchSales, voidSale, SevigoSale } from '../../src/lib/sevigo/pos';
import { fetchSevigoBusinessProfile } from '../../src/lib/sevigo/api';
import type { SevigoBusinessProfile } from '../../src/lib/sevigo/types';
import type { SevigoDocument } from '../../src/lib/sevigo/document';
import { longDate, money, plural } from '../../src/lib/sevigo/format';
import { reportError } from '../../src/lib/reportError';
import { tr, locale } from '../../src/i18n';

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
const paidWith = (v: SevigoSale) => (v.paymentMethod === 'cash' ? tr('Espèces') : tr('Mobile money'));
const dayOf = (v: SevigoSale) => {
  const day = new Date(v.createdAt), yesterday = new Date();
  if (sameDay(day, yesterday)) return tr('Aujourd’hui');
  yesterday.setDate(yesterday.getDate() - 1);
  return sameDay(day, yesterday) ? tr('Hier') : longDate(day);
};
const PayIcon = ({ sale }: { sale: SevigoSale }) => {
  const Icon = sale.paymentMethod === 'cash' ? Banknote : Smartphone;
  return <View style={styles.pay}><Icon size={19} color={colors.vertDark} /></View>;
};
const Amount = ({ sale }: { sale: SevigoSale }) => <Text style={[type.amount, sale.status === 'voided' && { textDecorationLine: 'line-through' }]} numberOfLines={1}>{money(sale.total)}</Text>;
const items = (sale: SevigoSale) => (sale.items ?? []).map(i => `${i.qty} × ${i.name}`).join(', ');

const COLUMNS = (): Column<SevigoSale>[] => [
  { key: 'time', label: tr('Heure'), width: 56, render: v => <Text style={type.meta}>{time(v.createdAt)}</Text> },
  { key: 'items', label: tr('Articles'), flex: 2, render: v => <Text style={[text.body, { color: colors.encre }]} numberOfLines={1}>{items(v) || v.number}</Text> },
  { key: 'client', label: tr('Client'), extra: true, render: v => <Text style={type.meta} numberOfLines={1}>{v.clientName ?? tr('De passage')}</Text> },
  { key: 'method', label: tr('Paiement'), width: 116, render: v => (v.status === 'voided' ? <Pill label={tr('Annulée')} color={colors.textMuted} /> : <Text style={type.meta}>{paidWith(v)}</Text>) },
  { key: 'total', label: tr('Montant'), width: 110, right: true, render: v => <Amount sale={v} /> },
];

export default function SalesScreen() {
  return <PosGate title={tr('Ventes')}><Sales /></PosGate>;
}

function Sales() {
  const router = useRouter();
  const [sales, setSales] = useState<SevigoSale[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<SevigoSale | null>(null);
  const [biz, setBiz] = useState<SevigoBusinessProfile | null>(null);
  useEffect(() => { fetchSevigoBusinessProfile().then(setBiz).catch(reportError); }, []);

  function toDocument(v: SevigoSale): SevigoDocument {
    return {
      kind: 'sale', number: v.number, date: new Date(v.createdAt),
      business: {
        name: biz?.businessName || tr('Ma boutique'), logoUrl: biz?.logoUrl, email: biz?.contactEmail,
        phone: biz?.contactPhone, address: biz?.address, accent: biz?.brandColor || undefined,
      },
      client: v.clientName ? { name: v.clientName, email: v.clientEmail, phone: v.clientPhone } : undefined,
      lines: (v.items ?? []).map(i => ({ description: i.name, qty: i.qty, unitPrice: i.unitPrice, total: i.lineTotal })),
      subtotal: v.total, adjustments: [], total: v.total, paymentLabel: paidWith(v),
    };
  }

  const load = useCallback(() => {
    fetchSales().then(v => { setSales(v); setFailed(false); }).catch(e => { reportError(e); setFailed(true); });
  }, []);
  useFocusEffect(load);

  const now = new Date();
  const today = (sales ?? []).filter(v => v.status === 'completed' && sameDay(new Date(v.createdAt), now));
  const sum = (list: SevigoSale[]) => list.reduce((t, v) => t + v.total, 0);
  const cash = sum(today.filter(v => v.paymentMethod === 'cash'));

  function confirmVoid(v: SevigoSale) {
    alert(tr('Annuler cette vente'), tr('{number} ({total}) sera annulée et les produits remis en stock.', { number: v.number, total: money(v.total) }), [
      { text: tr('Garder'), style: 'cancel' },
      { text: tr('Annuler la vente'), style: 'destructive', onPress: async () => {
        try { await voidSale(v.id); setOpen(null); load(); } catch (e: any) { alert(tr('Erreur'), e.message); }
      } },
    ]);
  }

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Ventes')} back="phone" action={{ label: tr('Vendre'), icon: Store, onPress: () => router.push('/sevigo/pos' as any) }} />
      {!sales && !failed ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} /> : (
        <DataList
          top={
            <View style={{ gap: spacing.md, paddingBottom: spacing.lg }}>
              {failed && <LoadError onRetry={load} />}
              {!!sales?.length && (
                <Figures>
                  <Figure wide label={tr('Vendu aujourd’hui')} value={money(sum(today))} detail={plural(today.length, '{n} vente', '{n} ventes')} />
                  <Figure label={tr('En espèces')} value={money(cash)} />
                  <Figure label={tr('Par mobile money')} value={money(sum(today) - cash)} />
                </Figures>
              )}
            </View>
          }
          rows={sales ?? []} keyOf={v => v.id} columns={COLUMNS()} section={dayOf} dim={v => v.status === 'voided'} onPress={setOpen}
          phone={v => (
            <ListRow
              lead={<PayIcon sale={v} />} title={items(v) || v.number}
              detail={`${time(v.createdAt)} · ${v.status === 'voided' ? tr('Annulée') : v.clientName ?? v.number}`}
              end={<><Amount sale={v} /><ChevronRight size={18} color={colors.textMuted} /></>}
            />
          )}
          empty={failed ? <View /> : <Empty icon={Receipt} title={tr('Aucune vente')} body={tr('Chaque vente faite à la caisse apparaîtra ici, avec son reçu.')} action={{ label: tr('Ouvrir la caisse'), onPress: () => router.push('/sevigo/pos' as any) }} />}
        />
      )}

      <Panel visible={!!open} title={open ? tr('Vente {number}', { number: open.number }) : ''} onClose={() => setOpen(null)}>
        {open && (
          <>
            <Card style={{ gap: spacing.md }}>
              <Text style={type.meta}>{dayOf(open)}, {time(open.createdAt)} · {paidWith(open)}{open.clientName ? ` · ${open.clientName}` : ''}</Text>
              {(open.items ?? []).map((i, n) => (
                <View key={n} style={styles.line}>
                  <Text style={[text.body, { color: colors.encre, flex: 1 }]}>{i.qty} × {i.name}</Text>
                  <Text style={type.amount}>{money(i.lineTotal)}</Text>
                </View>
              ))}
              <View style={[styles.line, styles.total]}><Text style={type.section}>{tr('Total')}</Text><Text style={type.figure}>{money(open.total)}</Text></View>
            </Card>
            {open.status === 'voided' ? (
              <Text style={[text.body, { color: colors.textMuted }]}>{tr('Cette vente est annulée : les produits ont été remis en stock.')}</Text>
            ) : (
              <>
                <DocumentActions doc={toDocument(open)} />
                <MiniButton icon={Ban} danger label={tr('Annuler cette vente')} onPress={() => confirmVoid(open)} />
              </>
            )}
          </>
        )}
      </Panel>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  pay: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  total: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
});
