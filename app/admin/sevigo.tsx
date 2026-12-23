// Sèvizi — super-admin report for Sèvi Go: what it earns (plans, invoice fees,
// commission), its transactions and how much it is used. Registered with
// href:null on app/admin/_layout.tsx and linked from the admin dashboard. The
// RPCs refuse non-super-admins; the screen check below is only for a clean UX.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { fetchMyProfile, fetchRevenueReport, fetchSevigoTotals, REVENUE_STREAMS, RevenueReport, RevenueStream, SevigoTotals } from '../../src/lib/api';
import { reportError } from '../../src/lib/reportError';

type PeriodId = '7d' | '30d' | 'month' | '90d' | 'year' | 'all';
const PERIODS: { id: PeriodId; label: string }[] = [
  { id: '7d', label: '7 jours' },
  { id: '30d', label: '30 jours' },
  { id: 'month', label: 'Ce mois' },
  { id: '90d', label: '90 jours' },
  { id: 'year', label: 'Cette année' },
  { id: 'all', label: 'Tout' },
];

function windowFor(id: PeriodId): { from: Date; to: Date } {
  const now = new Date();
  const to = new Date(now.getTime() + 60_000);
  const day = 86_400_000;
  if (id === '7d') return { from: new Date(now.getTime() - 7 * day), to };
  if (id === '30d') return { from: new Date(now.getTime() - 30 * day), to };
  if (id === '90d') return { from: new Date(now.getTime() - 90 * day), to };
  if (id === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to };
  if (id === 'year') return { from: new Date(now.getFullYear(), 0, 1), to };
  return { from: new Date('2024-01-01T00:00:00Z'), to };
}

const SEVIGO_STREAMS = REVENUE_STREAMS.filter(s => s.id.startsWith('sevigo_'));
const isSevigoStream = (s: RevenueStream) => s.startsWith('sevigo_');
const fmt = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} F`;

export default function AdminSevigoScreen() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [access, setAccess] = useState<'checking' | 'ok' | 'denied'>('checking');
  const [period, setPeriod] = useState<PeriodId>('30d');
  const [report, setReport] = useState<RevenueReport | null>(null);
  const [totals, setTotals] = useState<SevigoTotals | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    fetchMyProfile().then(p => setAccess(p?.isSuperAdmin ? 'ok' : 'denied')).catch(() => setAccess('denied'));
  }, []);

  const load = useCallback(() => {
    if (access !== 'ok') return;
    setLoading(true);
    const w = windowFor(period);
    const problems: string[] = [];
    // Loaded separately, and any failure is shown: one failing never hides the other.
    Promise.all([
      fetchRevenueReport(w.from, w.to).then(setReport).catch(e => { reportError(e); setReport(null); problems.push(`Revenus : ${e.message}`); }),
      fetchSevigoTotals(w.from, w.to).then(setTotals).catch(e => { reportError(e); setTotals(null); problems.push(`Activité : ${e.message}`); }),
    ]).finally(() => { setErrors(problems); setLoading(false); });
  }, [access, period]);
  useEffect(load, [load]);

  const streams = report ? SEVIGO_STREAMS.map(def => {
    const s = report.streams.find(x => x.stream === def.id);
    return { ...def, amount: s?.amount ?? 0, count: s?.count ?? 0 };
  }) : [];
  const revenue = streams.reduce((sum, s) => sum + s.amount, 0);
  const transactions = report ? report.transactions.filter(t => isSevigoStream(t.stream)) : [];
  const shownTx = showAll ? transactions : transactions.slice(0, 15);

  const header = (
    <View style={[styles.header, inset]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Retour" style={styles.iconBtn} onPress={() => router.back()}><ArrowLeft size={20} color={colors.encre} /></Pressable>
      <Text style={[text.h3, { color: colors.encre }]}>Rapports Sèvi Go</Text>
      <View style={{ width: 44 }} />
    </View>
  );

  if (access === 'checking') {
    return <SafeAreaView style={styles.safe}><ActivityIndicator color={colors.vert} style={{ marginTop: 80 }} /></SafeAreaView>;
  }
  if (access === 'denied') {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <Text style={[text.body, { color: colors.textMuted, textAlign: 'center', padding: spacing.xl }]}>
          Réservé aux super admins. Votre compte administrateur n'a pas accès aux rapports financiers : un super admin peut vous donner ce droit depuis « Équipe admin ».
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {header}
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs }}>
          {PERIODS.map(p => (
            <Pressable accessibilityRole="button" key={p.id} onPress={() => setPeriod(p.id)} style={[styles.chip, period === p.id && styles.chipOn]}>
              <Text style={[text.small, { color: period === p.id ? colors.white : colors.encre }]}>{p.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {errors.map(e => (
          <View key={e} style={styles.errorBox}><Text style={[text.small, { color: colors.terreDark }]}>{e}</Text></View>
        ))}

        {loading && !report && !totals && <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />}

        {report && (
          <>
            <View style={[styles.hero, shadow.card, loading && { opacity: 0.6 }]}>
              <Text style={[text.label, { color: colors.textMutedDark }]}>REVENUS SÈVI GO</Text>
              <Text style={[text.h1, { color: colors.textOnDark, marginTop: 4 }]}>{fmt(revenue)}</Text>
              <Text style={[text.small, { color: colors.textMutedDark, marginTop: spacing.xs }]}>
                Formules, frais de facture et commission réellement encaissés par mobile money (FedaPay).
              </Text>
            </View>

            <View style={[styles.card, shadow.card, { gap: spacing.xs }]}>
              <Text style={[text.bodyMd, { color: colors.encre }]}>Par source</Text>
              {streams.map(s => <Row key={s.id} label={`${s.label} (${s.count})`} value={fmt(s.amount)} />)}
            </View>

            <View style={styles.grid}>
              <Stat label="Abonnés payants" value={String(report.active.sevigo_paid)} />
              <Stat label="Formules offertes" value={String(report.active.sevigo_free)} />
              <Stat label="Récurrent mensuel" value={fmt(report.active.sevigo_mrr)} />
            </View>
          </>
        )}

        <Pressable accessibilityRole="button" style={[styles.card, shadow.card, styles.linkRow]} onPress={() => router.push({ pathname: '/admin/users', params: { filter: 'go' } } as any)}>
          <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>Voir les utilisateurs Sèvi Go</Text>
          <Text style={[text.small, { color: colors.vertDark }]}>→</Text>
        </Pressable>

        {totals && (
          <View style={[styles.card, shadow.card, { gap: spacing.xs }, loading && { opacity: 0.6 }]}>
            <Text style={[text.bodyMd, { color: colors.encre }]}>Activité</Text>
            <Text style={[text.small, { color: colors.textMuted }]}>Totaux uniquement : aucune facture ni aucun client n'est visible ici.</Text>
            <Row label="Entreprises inscrites" value={String(totals.businesses.total)} />
            <Row label="Profils créés ou modifiés sur la période" value={String(totals.businesses.new)} />
            <Row label="Entreprises actives" value={String(totals.businesses.active)} />
            <Row label="Factures créées" value={`${totals.invoices.created} · ${fmt(totals.invoices.total_amount)}`} />
            <Row label="Factures payées" value={`${totals.invoices.paid} · ${fmt(totals.invoices.paid_amount)}`} />
            <Row label="Ventes en caisse" value={`${totals.till.sales} · ${fmt(totals.till.amount)}`} />
            <Row label="  dont espèces" value={fmt(totals.till.cash)} />
            <Row label="  dont mobile" value={fmt(totals.till.mobile)} />
            {totals.top.length > 0 && <Text style={[text.small, { color: colors.encre, marginTop: spacing.sm }]}>Entreprises les plus actives</Text>}
            {totals.top.map((t, i) => (
              <Row key={i} label={`${i + 1}. ${t.name} (${t.invoices} fact., ${t.sales} ventes)`} value={fmt(t.amount)} />
            ))}
          </View>
        )}

        {report && (
          <View style={[styles.card, shadow.card]}>
            <Text style={[text.bodyMd, { color: colors.encre }]}>Transactions ({transactions.length})</Text>
            {shownTx.length === 0 && <Text style={[text.small, { color: colors.textMuted, marginTop: spacing.sm }]}>Aucune transaction sur cette période.</Text>}
            {shownTx.map((t, i) => (
              <View key={i} style={styles.txRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[text.small, { color: colors.encre }]} numberOfLines={1}>{t.who}</Text>
                  <Text style={[text.small, { color: colors.textMuted }]}>
                    {REVENUE_STREAMS.find(x => x.id === t.stream)?.label ?? t.stream} · {new Date(t.at).toLocaleDateString('fr-FR')}
                  </Text>
                </View>
                <Text style={[text.bodyMd, { color: colors.encre }]}>{fmt(t.amount)}</Text>
              </View>
            ))}
            {transactions.length > 15 && (
              <Pressable accessibilityRole="button" onPress={() => setShowAll(v => !v)} style={{ paddingTop: spacing.md }}>
                <Text style={[text.small, { color: colors.vertDark, textAlign: 'center' }]}>{showAll ? 'Voir moins' : 'Voir tout'}</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={[styles.stat, shadow.card]}>
      <Text style={[text.h3, { color: colors.encre }]}>{value}</Text>
      <Text style={[text.small, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 2 }}>
      <Text style={[text.small, { color: colors.textMuted, flex: 1 }]}>{label}</Text>
      <Text style={[text.small, { color: colors.encre }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  iconBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, paddingTop: 0, gap: spacing.md, paddingBottom: spacing.xxxl },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipOn: { backgroundColor: colors.vertDark, borderColor: colors.vert },
  errorBox: { backgroundColor: '#FBE9E3', borderRadius: radii.md, padding: spacing.md },
  hero: { backgroundColor: colors.encre, borderRadius: radii.xl, padding: spacing.xl },
  card: { backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  linkRow: { flexDirection: 'row', alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: { flexBasis: 140, flexGrow: 1, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.md, marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: 'rgba(6,41,31,0.05)' },
});
