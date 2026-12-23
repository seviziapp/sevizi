// Sèvizi — pay by mobile money (FedaPay). The payer picks Flooz or Mixx by
// Yas, gives their number, and approves the prompt that appears on that phone.
// The sheet then follows the payment until FedaPay confirms it. Used for every
// payment in the app; `start` is the call that sends the prompt.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { Smartphone, Check, X } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../theme/tokens';
import { useLayout } from '../theme/responsive';
import { Button } from './Button';
import { NETWORKS, guessNetwork, localDigits, checkPayment, type MobileNetwork, type Payer, type PaymentStart } from '../lib/payments';
import { tr, locale } from '../i18n';

const POLL_MS = 3000;
const GIVE_UP_MS = 4 * 60_000; // the operator's prompt has run out by then

type Step = 'form' | 'sending' | 'waiting' | 'late' | 'paid';

export function MobileMoneySheet({ visible, title, amount, forClient, defaultPhone, start, onPaid, onClose }: {
  visible: boolean;
  title: string;
  amount: number;
  forClient?: boolean;   // the prompt goes to someone else's phone (a Sèvi Go client)
  defaultPhone?: string;
  start: (payer: Payer) => Promise<PaymentStart>;
  onPaid: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>('form');
  const { isPhone } = useLayout();
  const [phone, setPhone] = useState('');
  const [network, setNetwork] = useState<MobileNetwork | null>(null);
  const [shownAmount, setShownAmount] = useState(amount);
  const [error, setError] = useState('');
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => { if (poll.current) clearInterval(poll.current); poll.current = null; };

  useEffect(() => {
    if (!visible) { stopPolling(); return; }
    const p = localDigits(defaultPhone ?? '');
    setPhone(p);
    setNetwork(guessNetwork(p));
    setShownAmount(amount);
    setError('');
    setStep('form');
  }, [visible]);
  useEffect(() => stopPolling, []);

  // Kept as typed or pasted ("+228 90 11 22 33" included); reduced to the 8
  // local digits only when used.
  function changePhone(t: string) {
    setPhone(t.replace(/[^\d+ ]/g, '').slice(0, 17));
    const guess = guessNetwork(localDigits(t));
    if (guess) setNetwork(guess);
    setError('');
  }

  function follow(identifier: string) {
    const startedAt = Date.now();
    stopPolling();
    poll.current = setInterval(async () => {
      const status = await checkPayment(identifier).catch(() => 'pending' as const);
      if (status === 'paid') { stopPolling(); setStep('paid'); return; }
      if (status === 'failed' || status === 'cancelled') {
        stopPolling();
        setError(tr("Le paiement n'a pas été validé : la demande a expiré ou a été refusée. Vous pouvez réessayer."));
        setStep('form');
        return;
      }
      if (Date.now() - startedAt > GIVE_UP_MS) { stopPolling(); setStep('late'); }
    }, POLL_MS);
  }

  async function submit() {
    const local = localDigits(phone);
    if (local.length !== 8) { setError(tr('Indiquez les 8 chiffres du numéro mobile money.')); return; }
    if (!network) { setError(tr('Choisissez Flooz ou Mixx by Yas.')); return; }
    setError('');
    setPhone(local);
    setStep('sending');
    try {
      const r = await start({ phone: local, network });
      if ('confirmed' in r) { setStep('paid'); return; }
      setShownAmount(r.amount);
      if (!r.identifier) {
        // The amount changed since it was shown (referral credit used elsewhere).
        setError(tr('Le montant à payer est maintenant de {amount} F. Confirmez pour continuer.', { amount: r.amount.toLocaleString(locale()) }));
        setStep('form');
        return;
      }
      setStep('waiting');
      follow(r.identifier);
    } catch (e: any) {
      setError(e?.message ?? tr("Le paiement n'a pas pu être lancé. Réessayez."));
      setStep('form');
    }
  }

  const amountLabel = `${shownAmount.toLocaleString(locale())} F`;
  const networkLabel = NETWORKS.find(n => n.key === network)?.label ?? '';

  return (
    <Modal visible={visible} transparent animationType={isPhone ? 'slide' : 'fade'} onRequestClose={onClose}>
      <KeyboardAvoidingView style={[styles.backdrop, !isPhone && styles.backdropWide]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable tabIndex={-1} accessible={false} style={StyleSheet.absoluteFill} onPress={step === 'sending' ? undefined : onClose} />
        <View role="dialog" aria-label={title} style={[styles.sheet, !isPhone && styles.dialog]}>
          <View style={styles.head}>
            <Text style={[text.h3, { color: colors.encre, flex: 1 }]}>{title}</Text>
            {step !== 'sending' && (
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.close} accessibilityLabel={tr('Fermer')}>
                <X size={22} color={colors.textMuted} />
              </Pressable>
            )}
          </View>

          {step === 'paid' ? (
            <View style={styles.center}>
              <View style={[styles.round, { backgroundColor: colors.surface }]}><Check size={30} color={colors.vert} /></View>
              <Text style={[text.h3, { color: colors.encre, textAlign: 'center' }]}>{tr('Paiement reçu')}</Text>
              <Button label={tr('Continuer')} onPress={onPaid} style={{ alignSelf: 'stretch', marginTop: spacing.md }} />
            </View>
          ) : step === 'waiting' || step === 'late' ? (
            <View style={styles.center}>
              <View style={[styles.round, { backgroundColor: '#FCEFC7' }]}><Smartphone size={28} color={colors.encre} /></View>
              <Text style={[text.h3, { color: colors.encre, textAlign: 'center' }]}>
                {forClient ? tr('Le client doit valider sur son téléphone') : tr('Validez sur votre téléphone')}</Text>
              <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
                {tr('Une demande de paiement de {amount} ({network}) a été envoyée au {phone}. Elle se valide avec le code secret mobile money.', { amount: amountLabel, network: networkLabel, phone })}</Text>
              {step === 'waiting' ? (
                <View style={styles.waitRow}>
                  <ActivityIndicator color={colors.vert} />
                  <Text style={[text.small, { color: colors.textMuted }]}>{tr('En attente de la validation…')}</Text>
                </View>
              ) : (
                <Text style={[text.small, { color: colors.terreDark, textAlign: 'center' }]}>
                  {tr('Toujours pas de validation. Si elle arrive plus tard, le paiement sera pris en compte automatiquement.')}</Text>
              )}
              <Button label={tr('Fermer')} variant="ghost" onPress={onClose} style={{ alignSelf: 'stretch', marginTop: spacing.sm }} />
            </View>
          ) : (
            <>
              <Text style={[text.display, { color: colors.encre, fontSize: 32 }]}>{amountLabel}</Text>
              <Text style={[text.label, { color: colors.textMuted, marginTop: spacing.md }]}>{tr('RÉSEAU')}</Text>
              <View style={styles.chips}>
                {NETWORKS.map(n => (
                  <Pressable accessibilityRole="button" key={n.key} style={[styles.chip, network === n.key && styles.chipOn]} onPress={() => { setNetwork(n.key); setError(''); }}>
                    <Text style={[text.bodyMd, { color: network === n.key ? colors.white : colors.encre }]}>{n.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[text.label, { color: colors.textMuted, marginTop: spacing.md }]}>
                {forClient ? tr('NUMÉRO MOBILE MONEY DU CLIENT') : tr('NUMÉRO MOBILE MONEY')}</Text>
              <View style={styles.phoneRow}>
                <Text style={[text.bodyMd, { color: colors.textMuted }]}>+228</Text>
                <TextInput
                  style={styles.phoneInput}
                  value={phone}
                  onChangeText={changePhone}
                  placeholder="90 00 00 00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                  accessibilityLabel={tr('Numéro mobile money')}
                />
              </View>
              <Text style={[text.small, { color: colors.textMuted, marginTop: spacing.sm }]}>
                {forClient
                  ? tr('Votre client reçoit une demande de paiement sur ce téléphone et la valide avec son code secret.')
                  : tr('Vous recevez une demande de paiement sur ce téléphone et la validez avec votre code secret.')}</Text>
              {!!error && <Text style={styles.error}>{error}</Text>}
              <Button
                label={step === 'sending' ? tr('Envoi de la demande…') : forClient ? tr('Envoyer la demande de {amount}', { amount: amountLabel }) : tr('Payer {amount}', { amount: amountLabel })}
                onPress={submit}
                loading={step === 'sending'}
                style={{ marginTop: spacing.lg }}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,41,31,0.45)' },
  backdropWide: { justifyContent: 'center', padding: spacing.xl },
  dialog: { maxWidth: 480, borderRadius: radii.xl, paddingBottom: spacing.xl },
  close: { width: 44, height: 44, marginVertical: -spacing.sm, marginRight: -spacing.sm, alignItems: 'center', justifyContent: 'center' },
  sheet: { backgroundColor: colors.creme, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, padding: spacing.xl, paddingBottom: spacing.xxl, width: '100%', maxWidth: 560, alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  chips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  chip: { flex: 1, height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.encre, borderColor: colors.encre },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 52, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  phoneInput: { flex: 1, height: '100%', ...text.bodyMd, color: colors.encre, letterSpacing: 1 } as any,
  error: { color: colors.terreDark, fontSize: 14, marginTop: spacing.md },
  center: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  round: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  waitRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
