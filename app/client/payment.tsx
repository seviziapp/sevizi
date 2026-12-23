import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, ShieldCheck } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { MobileMoneySheet } from '../../src/components/MobileMoneySheet';
import { payJob } from '../../src/lib/payments';
import { formatCommissionPct } from '../../src/lib/pricing';

import { tr, locale } from '../../src/i18n';

export default function Payment() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const { amount, providerName, jobId } = useLocalSearchParams<{ amount?: string; providerName?: string; jobId?: string }>();
  const [startingCheckout, setStartingCheckout] = useState(false);
  const [error, setError] = useState('');
  // The amount the server will charge; opens the sheet.
  const [toPay, setToPay] = useState<number | null>(null);

  const amountNum = parseInt(amount ?? '0', 10);

  async function pay() {
    if (!jobId) return;
    setError('');
    setStartingCheckout(true);
    try {
      const result = await payJob(jobId);
      if ('confirmed' in result) { router.replace('/client/job-status'); return; }
      setToPay(result.amount);
    } catch (e: any) {
      setError(e.message ?? tr('Échec du démarrage du paiement.'));
    } finally {
      setStartingCheckout(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.back, shadow.sm]} onPress={() => router.back()}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Paiement')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          {/* Summary */}
          <View style={[styles.summary, shadow.lg]}>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('MONTANT À RÉGLER')}</Text>
            <Text style={[text.display, { color: colors.encre, fontSize: 40 }]}>
              {amountNum.toLocaleString(locale())} {tr('F')}</Text>
            <Text style={[text.small, { color: colors.textMuted }]}>
              {providerName ?? tr('Prestataire')}
            </Text>
            <Text style={[text.caption, { color: colors.textMuted, marginTop: spacing.xs, textAlign: 'center' }]}>
              {tr("Ce prix inclut les frais de service Sèvizi (jusqu'à")} {formatCommissionPct()}{tr(', prélevés sur le prestataire).')}</Text>
          </View>

          <View style={styles.noteRow}>
            <ShieldCheck size={14} color={colors.textMuted} />
            <Text style={[text.caption, { color: colors.textMuted, flex: 1 }]}>
              {tr('Paiement par mobile money (Flooz ou Mixx by Yas) via FedaPay.')}</Text>
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>

      <View style={[styles.footer, inset]}>
        <Button
          label={tr('Payer {v0} F', { v0: amountNum.toLocaleString(locale()) })}
          onPress={pay}
          loading={startingCheckout}
          disabled={!jobId}
        />
      </View>
      <MobileMoneySheet
        visible={toPay !== null}
        title={tr('Paiement de la mission')}
        amount={toPay ?? 0}
        start={payer => payJob(jobId!, payer)}
        onPaid={() => { setToPay(null); router.replace('/client/job-status'); }}
        onClose={() => setToPay(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing.xxxl },
  summary: { backgroundColor: colors.white, borderRadius: radii.xxl, padding: spacing.xl, gap: spacing.sm, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg },
  error: { color: colors.terreDark, fontSize: 14, textAlign: 'center' },
  footer: { padding: spacing.xl, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.creme },
});
