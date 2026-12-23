// Sèvi Go — one invoice: read it, send it, get it paid. Side by side on a wide
// screen; on a phone the invoice comes first, then what to do with it.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Platform, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ban, CalendarClock, Check, CheckCircle, FileText, Lock, Smartphone } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../../src/theme/tokens';
import { useLayout } from '../../../src/theme/responsive';
import { Button } from '../../../src/components/Button';
import { MobileMoneySheet } from '../../../src/components/MobileMoneySheet';
import { DocumentActions } from '../../../src/components/DocumentActions';
import { Card, Empty, LoadError, MiniButton, ScreenHeader, StatusPill, s, type } from '../../../src/components/sevigo/kit';
import {
  fetchSevigoInvoice, updateSevigoInvoiceStatus, fetchSevigoBusinessProfile, cancelSevigoInvoice,
} from '../../../src/lib/sevigo/api';
import { paySevigoFee, requestSevigoInvoicePayment } from '../../../src/lib/payments';
import { computeLineTotal } from '../../../src/lib/sevigo/types';
import type { SevigoInvoice, SevigoBusinessProfile } from '../../../src/lib/sevigo/types';
import { invoiceToDocument } from '../../../src/lib/sevigo/document';
import { longDate, money } from '../../../src/lib/sevigo/format';
import { reportError } from '../../../src/lib/reportError';
import { sevigoBack } from '../../../src/lib/sevigo/nav';
import { alert } from '../../../src/lib/alert';
import { tr } from '../../../src/i18n';

export default function InvoiceDetail() {
  const { inset, content } = useLayout('list');
  const beside = content >= 760;
  const router = useRouter();
  // pay: just created and locked, so open straight on paying its fee.
  const { id, created, pay } = useLocalSearchParams<{ id: string; created?: string; pay?: string }>();
  const [invoice, setInvoice] = useState<SevigoInvoice | null>(null);
  const [biz, setBiz] = useState<SevigoBusinessProfile | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [requestingPayment, setRequestingPayment] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  // What the mobile money sheet is collecting: the fee (from the business) or
  // the invoice total (from its client).
  const [sheet, setSheet] = useState<{ kind: 'fee' | 'invoice'; amount: number } | null>(null);
  const autoPayDone = useRef(false);

  function load() {
    if (!id) return;
    Promise.all([fetchSevigoInvoice(id), fetchSevigoBusinessProfile()])
      .then(([inv, b]) => { setInvoice(inv); setBiz(b); setState('ok'); })
      .catch(e => { reportError(e); setState(v => (v === 'ok' ? v : 'failed')); });
  }
  useEffect(load, [id]);

  // Just created: going back to the now-empty form makes no sense, so go to the list.
  const goBack = () => (created ? router.replace('/sevigo/invoices') : sevigoBack(router));

  // A client may approve their payment while the app is in the background.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', st => { if (st === 'active') load(); });
    return () => sub.remove();
  }, [id]);

  // Works out the fee (referral credit may cover it all, which unlocks at once).
  async function unlockWithFee() {
    if (!invoice) return;
    setUnlocking(true);
    try {
      const result = await paySevigoFee(invoice.id);
      if ('confirmed' in result) { load(); return; }
      setSheet({ kind: 'fee', amount: result.amount });
    } catch (e: any) {
      alert(tr('Erreur'), e.message ?? tr("Le paiement n'a pas pu être lancé. Réessayez."));
    } finally {
      setUnlocking(false);
    }
  }

  useEffect(() => {
    if (pay && invoice?.status === 'pending_fee' && !autoPayDone.current) {
      autoPayDone.current = true;
      unlockWithFee();
    }
  }, [pay, invoice?.status]);

  // The client pays by mobile money: the request goes to their phone.
  async function requestClientPayment() {
    if (!invoice) return;
    setRequestingPayment(true);
    try {
      const result = await requestSevigoInvoicePayment(invoice.id);
      if ('confirmed' in result) { load(); return; }
      setSheet({ kind: 'invoice', amount: result.amount });
    } catch (e: any) {
      alert(tr('Erreur'), e.message ?? tr("Le paiement n'a pas pu être lancé. Réessayez."));
    } finally {
      setRequestingPayment(false);
    }
  }

  function markPaidManually() {
    if (!invoice) return;
    alert(tr('Marquer comme payée'), tr('Confirmez-vous avoir reçu {total} en espèces ? Cette action ne peut pas être annulée.', { total: money(invoice.total) }), [
      { text: tr('Annuler'), style: 'cancel' },
      { text: tr('Confirmer'), onPress: async () => {
        try { await updateSevigoInvoiceStatus(invoice.id, 'paid'); load(); }
        catch (e: any) { alert(tr('Erreur'), e.message ?? tr("Échec de l'enregistrement.")); }
      } },
    ]);
  }

  function cancelInvoice() {
    if (!invoice) return;
    alert(tr('Annuler cette facture ?'), tr('{number} sera annulée définitivement. Les frais de génération déjà payés ne sont pas remboursés et la facture reste comptée dans votre formule.', { number: invoice.number }), [
      { text: tr('Garder'), style: 'cancel' },
      { text: tr('Annuler la facture'), style: 'destructive', onPress: async () => {
        try { await cancelSevigoInvoice(invoice.id); }
        catch (e: any) { alert(tr('Erreur'), e.message ?? tr("Échec de l'enregistrement.")); }
        load();
      } },
    ]);
  }

  async function markSent() {
    if (invoice?.status === 'draft') { await updateSevigoInvoiceStatus(invoice.id, 'sent').catch(reportError); load(); }
  }

  if (!invoice) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <ScreenHeader title={tr('Facture')} back="always" onBack={goBack} />
        {state === 'loading' ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
          : state === 'failed' ? <View style={[{ paddingHorizontal: spacing.lg }, inset]}><LoadError onRetry={load} /></View>
          : <Empty icon={FileText} title={tr('Facture introuvable.')} action={{ label: tr('Voir mes factures'), onPress: () => router.replace('/sevigo/invoices') }} />}
      </SafeAreaView>
    );
  }

  const locked = invoice.status === 'pending_fee';
  const cancelled = invoice.status === 'cancelled';
  const paid = invoice.status === 'paid';
  const late = invoice.status === 'overdue';
  const due = invoice.dueDate ? longDate(invoice.dueDate) : '';
  const fee = money(invoice.generationFee ?? 0);
  const cancelButton = <Button label={tr('Annuler cette facture')} variant="danger" icon={<Ban size={18} color={colors.terreDark} />} onPress={cancelInvoice} />;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={invoice.number} back="always" onBack={goBack} right={<StatusPill status={invoice.status} />} />

      {locked ? (
        <ScrollView contentContainerStyle={styles.lockedWrap}>
          <View style={styles.lockIcon}><Lock size={28} color={colors.terreDark} /></View>
          <Text role="heading" style={[text.h2, { color: colors.encre, textAlign: 'center' }]}>{tr('Facture à débloquer')}</Text>
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
            {tr('Les factures incluses dans votre formule sont utilisées pour ce mois-ci. Payez {fee} pour envoyer celle-ci, l’imprimer et la faire payer.', { fee })}
          </Text>
          <View style={styles.lockedActions}>
            <Button label={tr('Payer {fee} et débloquer', { fee })} onPress={unlockWithFee} loading={unlocking} />
            <Button label={tr('Voir les formules')} variant="ghost" onPress={() => router.push('/sevigo/plan')} />
            {cancelButton}
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={[s.scroll, inset]}>
          {/* Same tree at every width: only the direction changes */}
          <View style={[{ gap: spacing.lg }, beside && { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xl }]}>
            <View style={beside && { flex: 1, minWidth: 0 }}>
              <Card style={{ gap: spacing.lg, ...(beside ? { padding: spacing.xl } : null) }}>
                <View>
                  <Text style={[text.h3, { color: colors.encre }]}>{invoice.clientName}</Text>
                  {!!invoice.clientContact && <Text style={type.meta}>{invoice.clientContact}</Text>}
                  {!!invoice.clientEmail && <Text style={type.meta}>{invoice.clientEmail}</Text>}
                </View>
                <View style={{ gap: spacing.xs }}>
                  <Text style={type.meta}>{tr('Créée le {date}', { date: longDate(invoice.createdAt) })}</Text>
                  {!!due && !paid && !cancelled && (
                    <View style={styles.due}>
                      <CalendarClock size={16} color={late ? colors.terreDark : colors.textMuted} />
                      <Text style={[type.meta, late && { color: colors.terreDark, fontFamily: type.field.fontFamily }]}>{late ? tr('Devait être payée le {date}', { date: due }) : tr('À payer au plus tard le {date}', { date: due })}</Text>
                    </View>
                  )}
                </View>

                <View style={styles.items}>
                  {invoice.items.map(it => (
                    <View key={it.id} style={styles.item}>
                      <View style={{ flex: 1 }}>
                        <Text style={[text.body, { color: colors.encre }]}>{it.description}</Text>
                        <Text style={type.meta}>{it.quantity} × {money(it.unitPrice)}{it.discountPct ? ` · −${it.discountPct} %` : ''}</Text>
                      </View>
                      <Text style={type.amount}>{money(computeLineTotal(it))}</Text>
                    </View>
                  ))}
                </View>

                <View style={{ gap: spacing.xs }}>
                  {invoice.subtotal !== invoice.total && <Row label={tr('Sous-total')} value={money(invoice.subtotal)} />}
                  {!!invoice.discountPct && <Row label={tr('Réduction ({pct}%)', { pct: invoice.discountPct })} value={`−${money(Math.round(invoice.subtotal * invoice.discountPct / 100))}`} />}
                  {!!invoice.discountFlat && <Row label={tr('Réduction')} value={`−${money(invoice.discountFlat)}`} />}
                  <View style={styles.row}>
                    <Text style={type.section}>{tr('Total')}</Text>
                    <Text style={[type.figure, { fontSize: 28, lineHeight: 34 }]}>{money(invoice.total)}</Text>
                  </View>
                </View>
              </Card>
            </View>

            <View style={[{ gap: spacing.lg }, beside && { width: 360 }]}>
              {cancelled && (
                <View style={[styles.notice, { backgroundColor: '#F8E2DA' }]}>
                  <Ban size={19} color={colors.terreDark} />
                  <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{tr('Facture annulée : elle ne peut plus être envoyée, imprimée ou payée. Les frais de génération ne sont pas remboursés.')}</Text>
                </View>
              )}
              {paid && (
                <View style={[styles.notice, { backgroundColor: colors.surface }]}>
                  <CheckCircle size={19} color={colors.vertDark} />
                  <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{invoice.paidAt ? tr('Payée le {date}.', { date: longDate(invoice.paidAt) }) : tr('Cette facture est payée.')}</Text>
                </View>
              )}
              {!cancelled && (
                <Card style={{ gap: spacing.md }}>
                  <Text role="heading" style={type.section}>{late ? tr('Relancer le client') : paid ? tr('Envoyer ou imprimer') : tr('Envoyer au client')}</Text>
                  <DocumentActions
                    doc={invoiceToDocument(invoice, biz)} onSent={markSent}
                    reminder={late ? tr('Bonjour {name}, petit rappel : la facture {number} de {total} devait être payée le {date}.', { name: invoice.clientName, number: invoice.number, total: money(invoice.total), date: due }) : undefined}
                  />
                  {invoice.status === 'draft' && <MiniButton icon={Check} label={tr('Déjà remise au client')} onPress={markSent} />}
                </Card>
              )}
              {!paid && !cancelled && (
                <Card style={{ gap: spacing.md }}>
                  <Text role="heading" style={type.section}>{tr('Encaisser')}</Text>
                  <Button label={tr('Demander par mobile money')} icon={<Smartphone size={18} color={colors.white} />} onPress={requestClientPayment} loading={requestingPayment} />
                  <Button label={tr('Reçu en espèces')} variant="ghost" icon={<Check size={18} color={colors.encre} />} onPress={markPaidManually} />
                </Card>
              )}
              {!paid && !cancelled && cancelButton}
            </View>
          </View>
        </ScrollView>
      )}
      <MobileMoneySheet
        visible={sheet !== null}
        title={sheet?.kind === 'fee' ? tr('Débloquer {number}', { number: invoice.number }) : tr('Paiement de {number}', { number: invoice.number })}
        amount={sheet?.amount ?? 0}
        forClient={sheet?.kind === 'invoice'}
        defaultPhone={sheet?.kind === 'invoice' ? invoice.clientContact : biz?.contactPhone}
        start={payer => (sheet?.kind === 'fee' ? paySevigoFee(invoice.id, payer) : requestSevigoInvoicePayment(invoice.id, payer))}
        onPaid={() => { setSheet(null); load(); }}
        onClose={() => { setSheet(null); load(); }}
      />
    </SafeAreaView>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.row}><Text style={type.meta}>{label}</Text><Text style={[type.meta, { color: colors.encre }]}>{value}</Text></View>
);

const styles = StyleSheet.create({
  due: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  items: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: spacing.lg, gap: spacing.md },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  notice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radii.lg, padding: spacing.lg },
  lockedWrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md, width: '100%', maxWidth: 520, alignSelf: 'center' },
  lockedActions: { alignSelf: 'stretch', gap: spacing.md, marginTop: spacing.lg },
  lockIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#F8E2DA', alignItems: 'center', justifyContent: 'center' },
});
