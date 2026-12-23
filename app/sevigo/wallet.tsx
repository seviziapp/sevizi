// Sèvi Go — money clients paid by mobile money, and asking for it to be sent.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { CheckCircle } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { Card, Choice, Field, ListRow, LoadError, Pill, ScreenHeader, TextField, s, type } from '../../src/components/sevigo/kit';
import { fetchSevigoWalletBalance, requestSevigoWithdrawal } from '../../src/lib/sevigo/api';
import { fetchMyWithdrawalRequests } from '../../src/lib/api';
import type { WithdrawalRequest } from '../../src/lib/types';
import { money, toInt, typedAmount } from '../../src/lib/sevigo/format';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

const STATUS = {
  sent: { get label() { return tr('Envoyé'); }, color: colors.vertDark },
  rejected: { get label() { return tr('Refusé'); }, color: colors.terreDark },
  pending: { get label() { return tr('En attente'); }, color: colors.soleilDark },
};

export default function SevigoWallet() {
  const { inset, content } = useLayout('list');
  const beside = content >= 760;
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [balance, setBalance] = useState(0);
  const [method, setMethod] = useState<'flooz' | 'mixx'>('flooz');
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<{ field: 'amount' | 'phone' | 'send'; message: string } | null>(null);
  const [success, setSuccess] = useState(false);
  const [requests, setRequests] = useState<WithdrawalRequest[]>([]);

  const load = useCallback(() => {
    Promise.all([fetchSevigoWalletBalance(), fetchMyWithdrawalRequests()])
      .then(([{ balance: bal }, reqs]) => { setBalance(bal); setAmount(bal > 0 ? typedAmount(String(bal)) : ''); setRequests(reqs); setState('ok'); })
      .catch(e => { reportError(e); setState('failed'); });
  }, []);
  useFocusEffect(load);

  const amountNum = toInt(amount);
  const errorOf = (field: string) => (problem?.field === field ? problem.message : undefined);

  async function submit() {
    if (amountNum <= 0) { setProblem({ field: 'amount', message: tr('Indiquez le montant à retirer.') }); return; }
    if (amountNum > balance) { setProblem({ field: 'amount', message: tr('Le montant dépasse votre solde disponible.') }); return; }
    if (phone.replace(/\D/g, '').length < 8) { setProblem({ field: 'phone', message: tr('Indiquez le numéro qui recevra l’argent (8 chiffres).') }); return; }
    setProblem(null);
    setSubmitting(true);
    try {
      await requestSevigoWithdrawal({ amount: amountNum, method, phone: phone.trim() });
      setSuccess(true);
      setBalance(b => b - amountNum);
      fetchMyWithdrawalRequests().then(setRequests).catch(reportError);
    } catch (e: any) {
      setProblem({ field: 'send', message: e.message ?? tr('Échec de la demande de retrait.') });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Portefeuille')} back="phone" />

      {state !== 'ok' ? (
        state === 'loading' ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
          : <View style={[{ paddingHorizontal: spacing.lg }, inset]}><LoadError onRetry={() => { setState('loading'); load(); }} /></View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView contentContainerStyle={[s.scroll, inset]} keyboardShouldPersistTaps="handled">
            <View style={[{ gap: spacing.lg }, beside && { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xl }]}>
              <View style={[{ gap: spacing.lg }, beside && { flex: 1, minWidth: 0 }]}>
                <View style={styles.balance}>
                  <Text style={[type.meta, { color: colors.creme }]}>{tr('Solde disponible')}</Text>
                  <Text style={[type.figure, { color: colors.white, fontSize: 36, lineHeight: 44 }]} numberOfLines={1} adjustsFontSizeToFit>{money(balance)}</Text>
                  <Text style={[type.meta, { color: colors.creme }]}>{tr('Les paiements reçus par mobile money sur vos factures, commission déduite.')}</Text>
                </View>

                {success ? (
                  <View style={styles.success}>
                    <CheckCircle size={20} color={colors.vertDark} />
                    <Text style={[text.body, { color: colors.encre, flex: 1 }]}>{tr('Demande envoyée. Notre équipe vous enverra votre retrait sous peu et vous serez notifié.')}</Text>
                  </View>
                ) : balance <= 0 ? (
                  <Text style={[text.body, { color: colors.textMuted }]}>{tr('Rien à retirer pour l’instant. Dès qu’un client paie une facture par mobile money, l’argent arrive ici.')}</Text>
                ) : (
                  <Card style={{ gap: spacing.lg }}>
                    <Text role="heading" style={type.section}>{tr('Retirer de l’argent')}</Text>
                    <TextField label={tr('Montant (F)')} placeholder="0" value={amount} error={errorOf('amount')} onChangeText={v => { setAmount(typedAmount(v)); setProblem(null); }} keyboardType="number-pad" />
                    <Field label={tr('Recevoir sur')}>
                      <Choice label={tr('Recevoir sur')} layout="fill" value={method} onChange={setMethod} options={[{ key: 'flooz', label: tr('Flooz') }, { key: 'mixx', label: tr('Mixx by Yas') }]} />
                    </Field>
                    <TextField label={method === 'flooz' ? tr('Numéro Flooz') : tr('Numéro Mixx by Yas')} placeholder={tr('9X XX XX XX')} value={phone} error={errorOf('phone')} onChangeText={v => { setPhone(v); setProblem(null); }} keyboardType="phone-pad" />
                    {!!errorOf('send') && <Text style={s.fieldError}>{errorOf('send')}</Text>}
                    <Button label={amountNum > 0 && amountNum <= balance ? tr('Demander {total}', { total: money(amountNum) }) : tr('Demander le retrait')} onPress={submit} loading={submitting} />
                  </Card>
                )}
              </View>

              {requests.length > 0 && (
                <View style={[{ gap: spacing.md, marginTop: spacing.sm }, beside && { width: 380, marginTop: 0 }]}>
                  <Text role="heading" style={type.section}>{tr('Mes retraits')}</Text>
                  <View style={[s.card, { padding: 0, overflow: 'hidden' }]}>
                    {requests.map((r, i) => (
                      <View key={r.id} style={[styles.request, i > 0 && styles.divider]}>
                        <ListRow title={money(r.amount)} detail={`${r.method === 'flooz' ? tr('Flooz') : tr('Mixx')} · ${r.phone}`} end={<Pill {...(STATUS[r.status as keyof typeof STATUS] ?? STATUS.pending)} />} />
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  balance: { backgroundColor: colors.encre, borderRadius: radii.lg, padding: spacing.xl, gap: spacing.xs },
  success: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg },
  request: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
});
