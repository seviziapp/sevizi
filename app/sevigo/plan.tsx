import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Platform, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Check, FileText, BarChart3, Store } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { alert } from '../../src/lib/alert';
import { fetchSevigoUsage, setSevigoPlan } from '../../src/lib/sevigo/api';
import { paySevigoPlan } from '../../src/lib/payments';
import { MobileMoneySheet } from '../../src/components/MobileMoneySheet';
import { SEVIGO_PLANS, planById } from '../../src/lib/sevigo/types';
import type { SevigoPlanId, SevigoUsage } from '../../src/lib/sevigo/types';
import { reportError } from '../../src/lib/reportError';

import { tr, locale } from '../../src/i18n';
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

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Choisissez votre formule')}</Text>
        <Text style={[text.body, { color: colors.textMuted }]}>
          {tr("Passez à une formule payante à tout moment — l'abonnement est réglé et prend effet dès confirmation du paiement.")}</Text>


        {failed && (
          <Pressable accessibilityRole="button" style={styles.errorBox} onPress={load}>
            <Text style={[text.small, { color: colors.terreDark }]}>{tr('Impossible de charger vos données. Touchez pour réessayer.')}</Text>
          </Pressable>
        )}

        {usage && usage.planId !== 'payg' && (
          <View style={styles.statusBanner}>
            <Text style={[text.bodyMd, { color: colors.vertDark }]}>
              {usage.source === 'granted' ? tr('Formule offerte') : tr('Formule active')}
            </Text>
            <Text style={[text.small, { color: colors.vertDark }]}>
              {usage.expiresAt ? `${usage.source === 'granted' ? tr('Offerte jusqu\u2019au') : tr('Valable jusqu\u2019au')} ${new Date(usage.expiresAt).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })}` : tr('Sans date de fin')}
            </Text>
          </View>
        )}

        <View style={styles.cycleRow}>
          {(['monthly', 'annual'] as const).map(c => (
            <Pressable accessibilityRole="button" key={c} onPress={() => setCycle(c)} style={[styles.cycleChip, cycle === c && styles.cycleChipOn]}>
              <Text style={[text.small, { color: cycle === c ? colors.white : colors.encre }]}>
                {c === 'monthly' ? tr('Mensuel') : tr('Annuel · 2 mois offerts')}
              </Text>
            </Pressable>
          ))}
        </View>

        {loading ? (
          <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />
        ) : (
          <View style={{ gap: spacing.lg, marginTop: spacing.md }}>
            <Grid min={240} max={4} gap={spacing.lg}>{SEVIGO_PLANS.map(plan => {
              const active = plan.id === currentPlan;
              return (
                <View key={plan.id} style={[styles.card, shadow.card, active && styles.cardActive]}>
                  <View style={styles.cardHead}>
                    <View>
                      <Text style={[text.h3, { color: colors.encre }]}>{plan.label}</Text>
                      <Text style={[text.bodyMd, { color: colors.vertDark, marginTop: 2 }]}>{cycle === 'annual' && plan.annualFee > 0 ? tr('{v0} F / an', { v0: plan.annualFee.toLocaleString(locale()) }) : tr(plan.priceLabel)}</Text>
                      {cycle === 'annual' && plan.annualFee > 0 && (
                        <Text style={[text.small, { color: colors.textMuted }]}>
                          {tr('soit')} {Math.round(plan.annualFee / 12).toLocaleString(locale())} {tr('F / mois · 2 mois offerts')}</Text>
                      )}
                    </View>
                    {active && (
                      <View style={styles.activeTag}>
                        <Check size={13} color={colors.vert} />
                        <Text style={[text.label, { color: colors.vertDark }]}>{tr('ACTUELLE')}</Text>
                      </View>
                    )}
                  </View>

                  <View style={{ gap: spacing.xs, marginTop: spacing.md }}>
                    <Feature
                      icon={<FileText size={14} color={colors.textMuted} />}
                      text={
                        plan.includedInvoices === null ? tr('Factures illimitées') : plan.includedInvoices === 0 ? tr('{v0} F par facture', { v0: plan.extraInvoiceFee.toLocaleString(locale()) }) : tr('{includedInvoices} factures incluses, puis {v1} F/facture', { includedInvoices: plan.includedInvoices, v1: plan.extraInvoiceFee.toLocaleString(locale()) })
                      }
                    />
                    <Feature
                      icon={<BarChart3 size={14} color={colors.textMuted} />}
                      text={tr('Commission : {v0}%', { v0: Math.round(plan.onlineFeePct * 100) })}
                    />
                    {plan.hasReports && <Feature icon={<BarChart3 size={14} color={colors.textMuted} />} text={tr('Rapports & analyses')} />}
                    {plan.hasPos && <Feature icon={<Store size={14} color={colors.textMuted} />} text={tr('Caisse (POS) & gestion de stock')} />}
                  </View>

                  <Button
                    label={active ? (plan.id !== 'payg' && usage?.expiresAt ? (cycle === 'annual' ? tr('Renouveler 1 an') : tr('Renouveler 30 jours')) : tr('Formule actuelle')) : switching === plan.id ? (plan.id === 'payg' ? tr('Changement…') : tr('Redirection…')) : tr('Choisir cette formule')}
                    variant={active && !(plan.id !== 'payg' && usage?.expiresAt) ? 'ghost' : 'primary'}
                    onPress={() => choose(plan.id)}
                    disabled={(active && !(plan.id !== 'payg' && !!usage?.expiresAt)) || !!switching}
                    loading={switching === plan.id}
                    style={{ marginTop: spacing.lg }}
                  />
                </View>
              );
            })}</Grid>
          </View>
        )}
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

function Feature({ icon, text: label }: { icon: React.ReactNode; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      {icon}
      <Text style={[text.small, { color: colors.textMuted, flex: 1 }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.sm },
  cycleRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md },
  cycleChip: { paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  cycleChipOn: { backgroundColor: colors.vertDark, borderColor: colors.vert },
  errorBox: { backgroundColor: '#FBE9E3', borderRadius: radii.md, padding: spacing.md, marginTop: spacing.md },
  statusBanner: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, marginTop: spacing.md, gap: 2 },
  card: { backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  cardActive: { borderColor: colors.vert, borderWidth: 1.5 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  activeTag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surface, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radii.pill },
});
