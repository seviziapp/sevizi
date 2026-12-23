// Sèvi Go POS — sales history, today's takings, and voiding a sale made by
// mistake (which puts the stock back). Unlimited plan.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ArrowLeft, Banknote, Smartphone, Receipt, ChevronDown, ChevronUp } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { PosGate } from '../../src/components/PosGate';
import { alert } from '../../src/lib/alert';
import { fetchSales, voidSale, SevigoSale } from '../../src/lib/sevigo/pos';
import { reportError } from '../../src/lib/reportError';
import { sevigoBack } from '../../src/lib/sevigo/nav';
import { DocumentActions } from '../../src/components/DocumentActions';
import { fetchSevigoBusinessProfile } from '../../src/lib/sevigo/api';
import type { SevigoBusinessProfile } from '../../src/lib/sevigo/types';
import type { SevigoDocument } from '../../src/lib/sevigo/document';

import { tr, locale } from '../../src/i18n';
const money = (n: number) => `${n.toLocaleString(locale())} F`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export default function SalesScreen() {
  return <PosGate title={tr('Ventes')}><Sales /></PosGate>;
}

function Sales() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [sales, setSales] = useState<SevigoSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [biz, setBiz] = useState<SevigoBusinessProfile | null>(null);
  React.useEffect(() => { fetchSevigoBusinessProfile().then(setBiz).catch(reportError); }, []);

  function toDocument(s: SevigoSale): SevigoDocument {
    return {
      kind: 'sale', number: s.number, date: new Date(s.createdAt),
      business: {
        name: biz?.businessName || tr('Ma boutique'), logoUrl: biz?.logoUrl, email: biz?.contactEmail,
        phone: biz?.contactPhone, address: biz?.address, accent: biz?.brandColor || undefined,
      },
      client: s.clientName ? { name: s.clientName, email: s.clientEmail, phone: s.clientPhone } : undefined,
      lines: (s.items ?? []).map(i => ({ description: i.name, qty: i.qty, unitPrice: i.unitPrice, total: i.lineTotal })),
      subtotal: s.total, adjustments: [], total: s.total,
      paymentLabel: s.paymentMethod === 'cash' ? tr('Espèces') : tr('Mobile money'),
    };
  }

  const load = useCallback(() => {
    fetchSales().then(setSales).catch(reportError).finally(() => setLoading(false));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const now = new Date();
  const today = sales.filter(s => s.status === 'completed' && sameDay(new Date(s.createdAt), now));
  const todayTotal = today.reduce((t, s) => t + s.total, 0);
  const todayCash = today.filter(s => s.paymentMethod === 'cash').reduce((t, s) => t + s.total, 0);

  function confirmVoid(s: SevigoSale) {
    alert(tr('Annuler cette vente'), tr('{number} ({total}) sera annulée et les produits remis en stock.', { number: s.number, total: money(s.total) }), [
      { text: tr('Garder'), style: 'cancel' },
      { text: tr('Annuler la vente'), style: 'destructive', onPress: async () => {
        try { await voidSale(s.id); load(); } catch (e: any) { alert(tr('Erreur'), e.message); }
      } },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.iconBtn, shadow.sm]} onPress={() => sevigoBack(router)}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Ventes')}</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? <ActivityIndicator color={colors.vert} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          <View style={[styles.summary, shadow.card]}>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr("AUJOURD'HUI")}</Text>
            <Text style={[text.data, { color: colors.encre, fontSize: 30, lineHeight: 36, marginTop: 2 }]}>{money(todayTotal)}</Text>
            <Text style={[text.small, { color: colors.textMuted }]}>
              {today.length} {tr('vente')}{today.length > 1 ? 's' : ''} {tr('· dont')} {money(todayCash)} {tr('en espèces')}</Text>
          </View>

          {sales.length === 0 ? (
            <View style={styles.empty}>
              <Receipt size={40} color={colors.border} />
              <Text style={[text.small, { color: colors.textMuted }]}>{tr("Aucune vente pour l'instant.")}</Text>
            </View>
          ) : <Grid>{sales.map(s => {
            const voided = s.status === 'voided';
            const isOpen = open === s.id;
            return (
              <View key={s.id} style={[styles.card, shadow.card, voided && { opacity: 0.55 }]}>
                <Pressable accessibilityRole="button" style={styles.row} onPress={() => setOpen(isOpen ? null : s.id)}>
                  {s.paymentMethod === 'cash' ? <Banknote size={20} color={colors.vert} /> : <Smartphone size={20} color={colors.vert} />}
                  <View style={{ flex: 1 }}>
                    <Text style={[text.bodyMd, { color: colors.encre }]}>{s.number}{voided ? tr(' · ANNULÉE') : ''}{s.clientName ? ` · ${s.clientName}` : ''}</Text>
                    <Text style={[text.label, { color: colors.textMuted }]}>
                      {new Date(s.createdAt).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  <Text style={[text.bodyMd, { color: colors.encre, textDecorationLine: voided ? 'line-through' : 'none' }]}>{money(s.total)}</Text>
                  {isOpen ? <ChevronUp size={18} color={colors.textMuted} /> : <ChevronDown size={18} color={colors.textMuted} />}
                </Pressable>
                {isOpen && (
                  <View style={styles.detail}>
                    {(s.items ?? []).map((i, idx) => (
                      <View key={idx} style={styles.itemRow}>
                        <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{i.qty} {tr('×')} {i.name}</Text>
                        <Text style={[text.small, { color: colors.encre }]}>{money(i.lineTotal)}</Text>
                      </View>
                    ))}
                    {!voided && <View style={{ marginTop: spacing.md }}><DocumentActions doc={toDocument(s)} /></View>}
                    {!voided && (
                      <Pressable accessibilityRole="button" style={styles.voidBtn} onPress={() => confirmVoid(s)}>
                        <Text style={[text.small, { color: colors.terreDark }]}>{tr('Annuler cette vente')}</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            );
          })}</Grid>}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  iconBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, paddingTop: 0, gap: spacing.md, paddingBottom: spacing.xxxl },
  summary: { backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  card: { backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  detail: { marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: 'rgba(6,41,31,0.05)' },
  itemRow: { flexDirection: 'row', paddingVertical: 3 },
  voidBtn: { alignSelf: 'flex-start', marginTop: spacing.sm, paddingVertical: 6 },
  empty: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxxl },
});
