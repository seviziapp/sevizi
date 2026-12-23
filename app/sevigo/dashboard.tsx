// Sèvi Go — home: start an invoice or a sale, see the money to collect, pick up
// the latest invoices. The plan comes last: it matters once a month.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Check, ChevronRight, Plus, Store } from 'lucide-react-native';
import { colors, text, radii, spacing, tapArea } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import { SevigoLogoFull } from '../../src/components/SevigoLogo';
import { Card, DataRows, Figure, Figures, LoadError, ScreenHeader, s, type } from '../../src/components/sevigo/kit';
import { InvoicePhoneRow, invoiceColumns } from '../../src/components/sevigo/invoiceRows';
import { fetchSevigoBusinessProfile, fetchSevigoInvoices, fetchSevigoUsage, fetchSevigoWalletBalance } from '../../src/lib/sevigo/api';
import { fetchProducts } from '../../src/lib/sevigo/pos';
import { money, plural } from '../../src/lib/sevigo/format';
import { nextInvoiceFee, planById } from '../../src/lib/sevigo/types';
import type { SevigoInvoice, SevigoUsage } from '../../src/lib/sevigo/types';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

type Home = { invoices: SevigoInvoice[]; usage: SevigoUsage; balance: number | null; hasLogo: boolean; hasProducts: boolean };

export default function SevigoDashboard() {
  const { inset, isPhone, content } = useLayout('list');
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    Promise.all([fetchSevigoInvoices(), fetchSevigoUsage(),
      // Not worth hiding the whole page for: the figure shows a dash instead.
      fetchSevigoWalletBalance().catch(e => { reportError(e); return null; }), fetchSevigoBusinessProfile()])
      .then(async ([invoices, usage, wallet, biz]) => {
        // Only the first steps need it, and only until there is an invoice.
        const products = !invoices.length && planById(usage.planId).hasPos ? await fetchProducts().catch(() => []) : [];
        setHome({ invoices, usage, balance: wallet?.balance ?? null, hasLogo: !!biz?.logoUrl, hasProducts: products.length > 0 });
        setFailed(false);
      })
      .catch(e => { reportError(e); setFailed(true); });
  }, []);
  useFocusEffect(load);

  const go = (route: string) => () => router.push(route as any);
  const hasPos = !!home && planById(home.usage.planId).hasPos;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      {isPhone ? (
        <View style={styles.phoneHead}><SevigoLogoFull height={30} /><LanguageSwitch compact /></View>
      ) : <ScreenHeader title={tr('Accueil')} right={<LanguageSwitch compact />} />}

      <ScrollView contentContainerStyle={[s.scroll, inset]}>
        {failed && <LoadError onRetry={load} />}
        {!home ? !failed && <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} /> : (
          <>
            {/* On wider screens both are always in the side navigation */}
            {isPhone && (
              <View style={styles.actions}>
                <Button label={tr('Nouvelle facture')} icon={<Plus size={20} color={colors.white} />} onPress={go('/sevigo/new-invoice')} full={false} style={styles.action} />
                {hasPos && <Button label={tr('Vendre')} variant="secondary" icon={<Store size={19} color={colors.vertDark} />} onPress={go('/sevigo/pos')} full={false} style={{ ...styles.action, flexGrow: 0 }} />}
              </View>
            )}

            {home.invoices.length === 0
              ? <FirstSteps home={home} hasPos={hasPos} go={go} />
              : <Money home={home} go={go} />}

            {home.invoices.length > 0 && (
              <View style={{ gap: spacing.md }}>
                <View style={styles.sectionHead}>
                  <Text role="heading" style={type.section}>{tr('Dernières factures')}</Text>
                  <Pressable accessibilityRole="button" style={tapArea} onPress={go('/sevigo/invoices')}>
                    <Text style={[type.field, { color: colors.vertDark }]}>{tr('Tout voir')}</Text>
                  </Pressable>
                </View>
                <DataRows
                  rows={home.invoices.slice(0, isPhone ? 5 : 8)} keyOf={i => i.id} columns={invoiceColumns(content)}
                  phone={i => <InvoicePhoneRow invoice={i} />} dim={i => i.status === 'cancelled'}
                  onPress={i => router.push({ pathname: '/sevigo/invoice/[id]', params: { id: i.id } })}
                />
              </View>
            )}

            <PlanRow usage={home.usage} onPress={go('/sevigo/plan')} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const sum = (list: SevigoInvoice[]) => list.reduce((t, i) => t + i.total, 0);

function Money({ home, go }: { home: Home; go: (route: string) => () => void }) {
  const late = home.invoices.filter(i => i.status === 'overdue');
  const due = home.invoices.filter(i => i.status === 'sent' || i.status === 'overdue');
  const now = new Date();
  const paid = home.invoices.filter(i => {
    if (i.status !== 'paid' || !i.paidAt) return false;
    const d = new Date(i.paidAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  return (
    <Figures>
      <Figure
        wide label={tr('À encaisser')} value={money(sum(due))} alert={late.length > 0}
        detail={late.length > 0 ? tr('dont {amount} en retard', { amount: money(sum(late)) }) : due.length ? plural(due.length, '{n} facture en attente', '{n} factures en attente') : tr('Rien en attente')}
        onPress={go(`/sevigo/invoices?filter=${late.length ? 'overdue' : due.length ? 'sent' : 'all'}`)}
      />
      <Figure label={tr('Encaissé ce mois-ci')} value={money(sum(paid))} detail={plural(paid.length, '{n} facture payée', '{n} factures payées')} onPress={go('/sevigo/invoices?filter=paid')} />
      <Figure label={tr('Portefeuille')} value={home.balance === null ? '–' : money(home.balance)} detail={tr('Disponible au retrait')} onPress={go('/sevigo/wallet')} />
    </Figures>
  );
}

/** A new account sees what to do, not three zeros. */
function FirstSteps({ home, hasPos, go }: { home: Home; hasPos: boolean; go: (route: string) => () => void }) {
  const steps = [
    { label: tr('Ajoutez votre logo'), detail: tr('Il apparaîtra sur chaque facture et chaque reçu.'), done: home.hasLogo, route: '/sevigo/business-profile' },
    { label: tr('Créez votre première facture'), detail: tr('Le client, ce que vous facturez, le prix : une minute suffit.'), done: false, route: '/sevigo/new-invoice' },
    ...(hasPos ? [{ label: tr('Ajoutez vos produits'), detail: tr('Pour vendre à la caisse et suivre votre stock.'), done: home.hasProducts, route: '/sevigo/products' }] : []),
  ];
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <Text role="heading" style={[type.section, { padding: spacing.lg, paddingBottom: spacing.sm }]}>{tr('Pour bien démarrer')}</Text>
      {steps.map((step, i) => (
        <Pressable key={step.route} accessibilityRole="button" style={({ pressed }) => [styles.step, i > 0 && styles.stepLine, pressed && { backgroundColor: colors.surface }]} onPress={go(step.route)}>
          <View style={[styles.stepMark, step.done && { backgroundColor: colors.vertDark, borderColor: colors.vertDark }]}>
            {step.done ? <Check size={16} color={colors.white} strokeWidth={3} /> : <Text style={type.field}>{i + 1}</Text>}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[text.bodyMd, { color: colors.encre }]}>{step.label}</Text>
            <Text style={type.meta}>{step.detail}</Text>
          </View>
          <ChevronRight size={18} color={colors.textMuted} />
        </Pressable>
      ))}
    </Card>
  );
}

function PlanRow({ usage, onPress }: { usage: SevigoUsage; onPress: () => void }) {
  const plan = planById(usage.planId);
  const fee = nextInvoiceFee(usage);
  const included = plan.includedInvoices;
  return (
    <Pressable accessibilityRole="button" style={({ pressed }) => [s.card, styles.plan, pressed && { backgroundColor: colors.surface }]} onPress={onPress}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[text.bodyMd, { color: colors.encre }]}>{tr('Formule {plan}', { plan: plan.label })}</Text>
        <Text style={type.meta}>
          {included === null ? tr('Factures illimitées') : tr('{v0} / {includedInvoices} factures ce mois-ci', { v0: Math.min(usage.invoicesThisCycle, included), includedInvoices: included })}
          {fee > 0 ? ` · ${tr('la prochaine coûtera {fee}', { fee: money(fee) })}` : ''}
        </Text>
        {included !== null && (
          <View style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, (usage.invoicesThisCycle / included) * 100)}%` }, fee > 0 && { backgroundColor: colors.terre }]} /></View>
        )}
      </View>
      <ChevronRight size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  phoneHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flexGrow: 1, paddingHorizontal: spacing.lg },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 72 },
  stepLine: { borderTopWidth: 1, borderTopColor: colors.border },
  stepMark: { width: 32, height: 32, borderRadius: radii.pill, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  plan: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.border, marginTop: spacing.sm, overflow: 'hidden', maxWidth: 320 },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.vert },
});
