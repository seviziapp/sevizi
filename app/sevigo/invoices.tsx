import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { FileText, Plus } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { fetchSevigoInvoices } from '../../src/lib/sevigo/api';
import type { SevigoInvoice, SevigoInvoiceStatus } from '../../src/lib/sevigo/types';
import { reportError } from '../../src/lib/reportError';

import { tr, locale } from '../../src/i18n';
const STATUS_LABEL: Record<SevigoInvoiceStatus, { label: string; color: string }> = {
  pending_fee: { get label() { return tr('Verrouillée'); }, color: colors.terreDark },
  draft: { get label() { return tr('Brouillon'); }, color: colors.textMuted },
  sent: { get label() { return tr('Envoyée'); }, color: colors.soleilDark },
  paid: { get label() { return tr('Payée'); }, color: colors.vertDark },
  overdue: { get label() { return tr('En retard'); }, color: colors.terreDark },
  cancelled: { get label() { return tr('Annulée'); }, color: colors.textMuted },
};

const FILTERS: { key: 'all' | SevigoInvoiceStatus; label: string }[] = [
  { key: 'all', get label() { return tr('Toutes'); } },
  { key: 'pending_fee', get label() { return tr('Verrouillées'); } },
  { key: 'draft', get label() { return tr('Brouillons'); } },
  { key: 'sent', get label() { return tr('Envoyées'); } },
  { key: 'paid', get label() { return tr('Payées'); } },
  { key: 'overdue', get label() { return tr('En retard'); } },
  { key: 'cancelled', get label() { return tr('Annulées'); } },
];

export default function SevigoInvoices() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [invoices, setInvoices] = useState<SevigoInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | SevigoInvoiceStatus>('all');
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    fetchSevigoInvoices()
      .then(inv => { setInvoices(inv); setFailed(false); })
      .catch(e => { reportError(e); setFailed(true); })
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const filtered = filter === 'all' ? invoices : invoices.filter(i => i.status === filter);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Factures')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Ajouter')} style={[styles.addBtn, shadow.sm]} onPress={() => router.push('/sevigo/new-invoice')}>
          <Plus size={20} color={colors.white} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, inset]} style={{ flexGrow: 0, flexShrink: 0 }}>
        {FILTERS.map(f => (
          <Pressable accessibilityRole="button" key={f.key} style={[styles.chip, filter === f.key && styles.chipActive]} onPress={() => setFilter(f.key)}>
            <Text style={[text.small, { color: filter === f.key ? colors.white : colors.encre }]}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
      ) : failed ? (
        <Pressable accessibilityRole="button" style={[styles.empty, inset]} onPress={load}>
          <FileText size={44} color={colors.border} />
          <Text style={[text.body, { color: colors.terreDark, textAlign: 'center' }]}>{tr('Impossible de charger vos données. Touchez pour réessayer.')}</Text>
        </Pressable>
      ) : filtered.length === 0 ? (
        <View style={[styles.empty, inset]}>
          <FileText size={44} color={colors.border} />
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>{tr('Aucune facture ici.')}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          <Grid gap={spacing.sm}>{filtered.map(inv => {
            const st = STATUS_LABEL[inv.status];
            return (
              <Pressable accessibilityRole="button"
                key={inv.id}
                style={[styles.row, shadow.card]}
                onPress={() => router.push({ pathname: '/sevigo/invoice/[id]', params: { id: inv.id } })}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{inv.clientName}</Text>
                  <Text style={[text.label, { color: colors.textMuted }]}>
                    {inv.number} · {new Date(inv.createdAt).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}
                  </Text>
                  {!!inv.dueDate && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                    <Text style={[text.label, { color: inv.status === 'overdue' ? colors.terreDark : colors.textMuted }]}>
                      {tr('Échéance : {date}', { date: new Date(inv.dueDate).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) })}
                    </Text>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={[text.data, { color: colors.encre }]}>{inv.total.toLocaleString(locale())} {tr('F')}</Text>
                  <View style={[styles.statusPill, { backgroundColor: st.color + '1A' }]}>
                    <Text style={[text.label, { color: st.color, fontSize: 11, lineHeight: 15 }]}>{st.label.toUpperCase()}</Text>
                  </View>
                </View>
              </Pressable>
            );
          })}</Grid>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.md },
  addBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.vertDark, alignItems: 'center', justifyContent: 'center' },
  chips: { paddingHorizontal: spacing.xl, gap: spacing.sm, paddingBottom: spacing.md },
  chip: { paddingHorizontal: spacing.md, height: 40, borderRadius: radii.pill, backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', alignItems: 'center', justifyContent: 'center' },
  chipActive: { backgroundColor: colors.encre, borderColor: colors.encre },
  scroll: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  statusPill: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.sm },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xxl, marginTop: -spacing.xxxl },
});
