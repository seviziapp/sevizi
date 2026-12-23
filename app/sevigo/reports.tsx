// Sèvi Go — reports & analytics (Starter and above). Invoice analytics for
// every paid plan; the till section (sales, payment split, best sellers,
// stock alerts) appears for Unlimited. Aggregated server-side by
// sevigo_report(), which also refuses unpaid plans.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, GestureResponderEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { AlertTriangle, ChevronRight, Lock, Package } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Card, Choice, Empty, Figure, Figures, LoadError, ScreenHeader, s, type } from '../../src/components/sevigo/kit';
import { fetchReport, SevigoReport } from '../../src/lib/sevigo/reports';
import { money, plural, shortDate } from '../../src/lib/sevigo/format';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

const PERIODS = [7, 30, 90];
const INVOICED = '#B9B29F'; // reads on white next to the green, unlike the border colour

export default function ReportsScreen() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<SevigoReport | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'locked' | 'error'>('loading');

  const load = useCallback((d: number) => {
    setState('loading');
    fetchReport(d)
      .then(r => { setReport(r); setState('ok'); })
      .catch(e => {
        if (/réservés aux formules payantes/i.test(e.message)) setState('locked');
        else { reportError(e); setState('error'); }
      });
  }, []);
  useFocusEffect(useCallback(() => { load(days); }, [load, days]));

  const go = (route: string) => () => router.push(route as any);
  const inv = report?.invoices;
  const pos = report?.pos;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Rapports')} back="phone" />

      {state === 'locked' ? (
        <Empty icon={Lock} title={tr('Inclus dès la formule Starter')} body={tr('Suivez ce que vous facturez et encaissez jour par jour, et vos meilleurs clients.')} action={{ label: tr('Voir les formules'), onPress: go('/sevigo/plan') }} />
      ) : (
        <ScrollView contentContainerStyle={[s.scroll, inset]}>
          <Choice label={tr('Période')} value={days} onChange={setDays} options={PERIODS.map(d => ({ key: d, label: tr('{n} jours', { n: d }) }))} />

          {state === 'error' ? <LoadError onRetry={() => load(days)} /> : state === 'loading' || !inv ? <ActivityIndicator color={colors.vert} style={{ marginTop: 40 }} /> : (
            <>
              <Text role="heading" style={type.section}>{tr('Factures')}</Text>
              <Figures>
                <Figure label={tr('Encaissé')} value={money(inv.paid_total)} detail={plural(inv.paid_count, '{n} facture payée', '{n} factures payées')} />
                <Figure label={tr('Facturé')} value={money(inv.invoiced_total)} detail={plural(inv.invoiced_count, '{n} facture créée', '{n} factures créées')} />
                <Figure label={tr('À encaisser')} value={money(inv.outstanding_total)} detail={plural(inv.outstanding_count, '{n} facture en attente', '{n} factures en attente')} onPress={go('/sevigo/invoices?filter=sent')} />
                <Figure label={tr('En retard')} value={String(inv.overdue_count)} detail={inv.overdue_count ? tr('à relancer') : tr('Rien à relancer')} alert={inv.overdue_count > 0} onPress={inv.overdue_count ? go('/sevigo/invoices?filter=overdue') : undefined} />
              </Figures>

              <Grid min={380} max={2} gap={spacing.lg}>
                <Section title={tr('Jour par jour')}>
                  <Bars data={inv.series.map(d => ({ day: d.day, values: [d.invoiced, d.paid] }))} names={[tr('Facturé'), tr('Encaissé')]} tints={[INVOICED, colors.vert]} />
                </Section>
                <Section title={tr('Meilleurs clients')}>
                  {inv.top_clients.length === 0 ? <Nothing /> : inv.top_clients.map((c, i) => <Rank key={i} i={i} name={c.name} right={money(c.total)} sub={plural(c.count, '{n} facture', '{n} factures')} />)}
                </Section>
              </Grid>

              {pos && (
                <>
                  <Text role="heading" style={[type.section, { marginTop: spacing.sm }]}>{tr('Caisse')}</Text>
                  <Figures>
                    <Figure label={tr('Ventes')} value={money(pos.sales_total)} detail={plural(pos.sales_count, '{n} vente', '{n} ventes')} onPress={go('/sevigo/sales')} />
                    <Figure label={tr('Panier moyen')} value={money(pos.sales_count ? Math.round(pos.sales_total / pos.sales_count) : 0)} detail={tr('par vente')} />
                    <Figure label={tr('Espèces')} value={money(pos.cash_total)} />
                    <Figure label={tr('Mobile money')} value={money(pos.mobile_total)} />
                  </Figures>

                  {pos.low_stock_count > 0 && (
                    <Pressable accessibilityRole="button" style={({ pressed }) => [s.card, styles.watch, pressed && { backgroundColor: colors.surface }]} onPress={go('/sevigo/products?filter=low')}>
                      <Package size={19} color={colors.terreDark} />
                      <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{plural(pos.low_stock_count, '{n} produit à réapprovisionner', '{n} produits à réapprovisionner')}</Text>
                      <ChevronRight size={18} color={colors.textMuted} />
                    </Pressable>
                  )}
                  {pos.voided_count > 0 && (
                    <View style={[s.card, styles.watch]}>
                      <AlertTriangle size={19} color={colors.soleilDark} />
                      <Text style={[text.body, { color: colors.encre, flex: 1 }]}>{plural(pos.voided_count, '{n} vente annulée sur la période', '{n} ventes annulées sur la période')}</Text>
                    </View>
                  )}

                  <Grid min={380} max={2} gap={spacing.lg}>
                    <Section title={tr('Ventes par jour')}>
                      <Bars data={pos.series.map(d => ({ day: d.day, values: [d.total] }))} names={[tr('Ventes')]} tints={[colors.vert]} />
                    </Section>
                    <Section title={tr('Produits les plus vendus')}>
                      {pos.top_products.length === 0 ? <Nothing /> : pos.top_products.map((p, i) => <Rank key={i} i={i} name={p.name} right={money(p.revenue)} sub={plural(p.qty, '{n} vendu', '{n} vendus')} />)}
                    </Section>
                  </Grid>
                </>
              )}
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card style={{ flexGrow: 1 }}><Text role="heading" style={[text.bodyMd, { color: colors.encre, marginBottom: spacing.md }]}>{title}</Text>{children}</Card>
);
const Nothing = () => <Text style={type.meta}>{tr('Rien sur cette période.')}</Text>;
const Rank = ({ i, name, right, sub }: { i: number; name: string; right: string; sub: string }) => (
  <View style={[styles.rank, i > 0 && styles.divider]}>
    <Text style={[type.amount, { color: colors.textMuted, width: 20 }]}>{i + 1}</Text>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[text.body, { color: colors.encre }]} numberOfLines={1}>{name}</Text>
      <Text style={type.meta}>{sub}</Text>
    </View>
    <Text style={type.amount}>{right}</Text>
  </View>
);

/** One bar per day and per series, on one scale. Touching a day gives its amounts. */
function Bars({ data, names, tints }: { data: { day: string; values: number[] }[]; names: string[]; tints: string[] }) {
  const [width, setWidth] = useState(1);
  const [picked, setPicked] = useState<number | null>(null);
  const max = Math.max(0, ...data.flatMap(d => d.values));
  if (max === 0) return <Nothing />;

  const pick = (e: GestureResponderEvent) => setPicked(Math.max(0, Math.min(data.length - 1, Math.floor((e.nativeEvent.locationX / width) * data.length))));
  const sums = names.map((_, n) => data.reduce((t, d) => t + d.values[n], 0));
  const day = picked !== null ? data[picked] : undefined;
  return (
    <View>
      <View style={styles.legend}>
        <Text style={[type.meta, { color: colors.encre }]}>{day ? shortDate(day.day) : tr('Total')}</Text>
        {names.map((name, n) => (
          <View key={name} style={styles.legendItem}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: tints[n] }} />
            <Text style={type.meta}>{name} <Text style={{ color: colors.encre }}>{money(day ? day.values[n] : sums[n])}</Text></Text>
          </View>
        ))}
      </View>
      <View
        style={styles.chart} onLayout={e => setWidth(e.nativeEvent.layout.width)}
        role="img" aria-label={names.map((name, n) => `${name} : ${money(sums[n])}`).join(', ')}
        onStartShouldSetResponder={() => true} onResponderGrant={pick} onResponderMove={pick}
      >
        <View style={styles.bars} pointerEvents="none">
          {data.map((d, i) => (
            <View key={d.day} style={[styles.day, picked === i && { backgroundColor: colors.surface }]}>
              {d.values.map((v, n) => <View key={n} style={{ flex: 1, height: v ? `${Math.max(3, (v / max) * 100)}%` : 2, backgroundColor: v ? tints[n] : colors.border, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />)}
            </View>
          ))}
        </View>
      </View>
      <View style={styles.axis}>
        <Text style={type.meta}>{shortDate(data[0].day)}</Text>
        <Text style={type.meta}>{tr('Touchez un jour pour le détail')}</Text>
        <Text style={type.meta}>{shortDate(data[data.length - 1].day)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  watch: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  rank: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: 2 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chart: { height: 140, marginTop: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, cursor: 'pointer' } as any,
  bars: { flex: 1, flexDirection: 'row', alignItems: 'stretch', gap: 2 },
  day: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 1, borderTopLeftRadius: radii.sm / 2, borderTopRightRadius: radii.sm / 2 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, marginTop: 6 },
});
