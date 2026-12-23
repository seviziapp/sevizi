// Sèvi Go — the four plans, side by side where there is room.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Platform, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { BarChart3, Check, FileText, Percent, Store } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { Card, Choice, LoadError, Pill, ScreenHeader, s, type } from '../../src/components/sevigo/kit';
import { alert } from '../../src/lib/alert';
import { fetchSevigoUsage, setSevigoPlan } from '../../src/lib/sevigo/api';
import { paySevigoPlan } from '../../src/lib/payments';
import { MobileMoneySheet } from '../../src/components/MobileMoneySheet';
import { SEVIGO_PLANS, planById } from '../../src/lib/sevigo/types';
import type { SevigoPlanId, SevigoUsage } from '../../src/lib/sevigo/types';
import { longDate, money } from '../../src/lib/sevigo/format';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

export default function SevigoPlanScreen() {
  const { inset } = useLayout('list');
  const [usage, setUsage] = useState<SevigoUsage | null>(null);
  const currentPlan: SevigoPlanId = usage?.planId ?? 'payg';
  const setCurrentPlan = (planId: SevigoPlanId) => setUsage(u => ({ ...(u ?? { cycleStart: '', invoicesThisCycle: 0, expiresAt: null, source: 'paid' as const }), planId }));
  const [cycle, setCycle] = useState<'monthly' | 'annual'>('monthly');
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState<SevigoPlanId | null>(null);
  // The plan being paid for and its amount; opens the sheet.
  const [toPay, setToPay] = useState<{ planId: Exclude<SevigoPlanId, 'payg'>; amount: number } | null>(null);

  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    fetchSevigoUsage()
      .then(u => { setUsage(u); setFailed(false); })
      .catch(e => { reportError(e); setFailed(true); })
      .finally(() => setLoading(false));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => sub.remove();
  }, [load]);

  async function choose(planId: SevigoPlanId) {
    if (planId === currentPlan && !(planId !== 'payg' && usage?.expiresAt)) return;
    if (planId === 'payg') {
      // Free and instant, so it ends the current plan on the spot: ask first.
      alert(tr('Repasser en Pay As You Go'), tr('Votre formule {plan} prendra fin immédiatement, sans remboursement. Continuer ?', { plan: planById(currentPlan).label }), [
        { text: tr('Annuler'), style: 'cancel' },
        { text: tr('Confirmer'), style: 'destructive', onPress: async () => {
          setSwitching('payg');
          try { await setSevigoPlan('payg'); setCurrentPlan('payg'); }
          catch (e: any) { alert(tr('Erreur'), e.message ?? tr('Échec du changement de formule.')); }
          finally { setSwitching(null); }
        } },
      ]);
      return;
    }
    setSwitching(planId);
    try {
      // A paid plan only changes once its payment is confirmed. Referral
      // credit covering it all switches it at once.
      const result = await paySevigoPlan(planId, cycle);
      if ('confirmed' in result) { load(); return; }
      setToPay({ planId, amount: result.amount });
    } catch (e: any) {
      alert(tr('Erreur'), e.message ?? tr('Échec du changement de formule.'));
    } finally {
      setSwitching(null);
    }
  }

  const renewable = currentPlan !== 'payg' && !!usage?.expiresAt;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Formule')} back="phone" />
      <ScrollView contentContainerStyle={[s.scroll, inset]}>
        {failed && <LoadError onRetry={load} />}
        {usage && (
          <Text style={[text.body, { color: colors.encre }]}>
            {tr('Vous êtes en formule {plan}.', { plan: planById(currentPlan).label })}
            {currentPlan !== 'payg' && usage.expiresAt ? ` ${usage.source === 'granted' ? tr('Offerte jusqu’au {date}.', { date: longDate(usage.expiresAt) }) : tr('Valable jusqu’au {date}.', { date: longDate(usage.expiresAt) })}` : ''}
          </Text>
        )}

        <Choice
          label={tr('Durée')} value={cycle} onChange={setCycle}
          options={[{ key: 'monthly', label: tr('Par mois') }, { key: 'annual', label: tr('Par an, 2 mois offerts') }]}
        />

        {loading ? <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} /> : (
          <Grid min={226} max={4} gap={spacing.lg}>{SEVIGO_PLANS.map(plan => {
            const active = plan.id === currentPlan;
            const yearly = cycle === 'annual' && plan.annualFee > 0;
            return (
              <Card key={plan.id} style={[styles.card, active && styles.cardActive]}>
                <View style={styles.cardHead}>
                  <Text role="heading" style={type.section}>{plan.label}</Text>
                  {active && <Pill label={tr('Actuelle')} color={colors.vertDark} />}
                </View>
                <View>
                  <Text style={type.figure}>{yearly ? tr('{price} / an', { price: money(plan.annualFee) }) : plan.monthlyFee ? tr('{price} / mois', { price: money(plan.monthlyFee) }) : tr(plan.priceLabel)}</Text>
                  {yearly && <Text style={type.meta}>{tr('soit {price} par mois', { price: money(Math.round(plan.annualFee / 12)) })}</Text>}
                </View>

                <View style={{ gap: spacing.sm, flexGrow: 1 }}>
                  <Feature icon={FileText} label={plan.includedInvoices === null ? tr('Factures illimitées') : plan.includedInvoices === 0 ? tr('{fee} par facture', { fee: money(plan.extraInvoiceFee) }) : tr('{n} factures incluses par mois, puis {fee} par facture', { n: plan.includedInvoices, fee: money(plan.extraInvoiceFee) })} />
                  <Feature icon={Percent} label={tr('{pct} % retenus sur les paiements mobile money', { pct: Math.round(plan.onlineFeePct * 100) })} />
                  {plan.hasReports && <Feature icon={BarChart3} label={tr('Rapports & analyses')} />}
                  {plan.hasPos && <Feature icon={Store} label={tr('Caisse (POS) & gestion de stock')} />}
                </View>

                {active && !renewable ? (
                  <View style={styles.current}><Check size={18} color={colors.vertDark} /><Text style={[type.field, { color: colors.vertDark }]}>{tr('Votre formule')}</Text></View>
                ) : (
                  <Button
                    label={active ? (cycle === 'annual' ? tr('Renouveler 1 an') : tr('Renouveler 30 jours')) : plan.id === 'payg' ? tr('Repasser à cette formule') : tr('Choisir {plan}', { plan: plan.label })}
                    // Going back to paying per invoice is possible, not promoted.
                    variant={plan.id === 'payg' ? 'ghost' : 'primary'}
                    onPress={() => choose(plan.id)} disabled={!!switching} loading={switching === plan.id}
                  />
                )}
              </Card>
            );
          })}</Grid>
        )}
        <Text style={type.meta}>{tr('Le paiement se fait par mobile money. La formule change dès qu’il est confirmé.')}</Text>
      </ScrollView>
      <MobileMoneySheet
        visible={toPay !== null}
        title={toPay ? tr('Formule {plan}', { plan: planById(toPay.planId).label }) : ''}
        amount={toPay?.amount ?? 0}
        start={payer => paySevigoPlan(toPay!.planId, cycle, payer)}
        onPaid={() => { setToPay(null); load(); }}
        onClose={() => { setToPay(null); load(); }}
      />
    </SafeAreaView>
  );
}

const Feature = ({ icon: Icon, label }: { icon: LucideIcon; label: string }) => (
  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
    <View style={{ height: 20, justifyContent: 'center' }}><Icon size={16} color={colors.vertDark} /></View>
    <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{label}</Text>
  </View>
);

const styles = StyleSheet.create({
  card: { flexGrow: 1, gap: spacing.lg },
  cardActive: { borderColor: colors.vertDark, borderWidth: 2, padding: spacing.lg - 1 },
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, minHeight: 28 },
  current: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: 52, borderRadius: radii.md, backgroundColor: colors.surface },
});
