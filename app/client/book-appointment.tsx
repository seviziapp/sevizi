import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowLeft, Clock, Check } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow, gradients } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { MobileMoneySheet } from '../../src/components/MobileMoneySheet';
import { fetchProviderServices, fetchAvailableSlots } from '../../src/lib/api';
import { bookAppointment } from '../../src/lib/payments';
import type { ProviderService } from '../../src/lib/types';

import { tr, locale } from '../../src/i18n';
function nextDays(n: number): Date[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    d.setHours(0, 0, 0, 0);
    return d;
  });
}
function toDateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function BookAppointment() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const { providerId, providerName } = useLocalSearchParams<{ providerId?: string; providerName?: string }>();

  const [services, setServices] = useState<ProviderService[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedService, setSelectedService] = useState<ProviderService | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(nextDays(1)[0]);
  const [slots, setSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  // The deposit to pay; opens the sheet. The slot is only booked once the
  // payment request goes out, and freed again if it isn't approved.
  const [deposit, setDeposit] = useState<number | null>(null);

  const days = useMemo(() => nextDays(14), []);

  useEffect(() => {
    if (!providerId) return;
    fetchProviderServices(providerId).then(setServices).finally(() => setLoading(false));
  }, [providerId]);

  useEffect(() => {
    if (!providerId || !selectedService) { setSlots([]); return; }
    setLoadingSlots(true);
    setSelectedSlot(null);
    fetchAvailableSlots(providerId, selectedService, toDateKey(selectedDate))
      .then(setSlots)
      .finally(() => setLoadingSlots(false));
  }, [providerId, selectedService, selectedDate]);

  async function onConfirm() {
    if (!selectedService || !selectedSlot) return;
    setError('');
    setBooking(true);
    try {
      // No deposit: booked right away. Otherwise the sheet takes the payment.
      const result = await bookAppointment(selectedService.id, selectedSlot);
      if ('confirmed' in result) { setConfirmed(true); return; }
      setDeposit(result.amount);
    } catch (e: any) {
      setError(e.message ?? tr('Échec de la réservation.'));
    } finally {
      setBooking(false);
    }
  }

  if (confirmed) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={[styles.confirmedWrap, inset]}>
          <View style={[styles.confirmedIconWrap, shadow.glow]}>
            <LinearGradient colors={gradients.mint} style={styles.confirmedIcon}>
              <Check size={36} color={colors.white} />
            </LinearGradient>
          </View>
          <Text style={[text.h2, { color: colors.encre, textAlign: 'center' }]}>{tr('Rendez-vous confirmé !')}</Text>
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
            {tr('Vous recevrez une notification de rappel avant votre rendez-vous.')}</Text>
          <Button label={tr('Voir mes rendez-vous')} onPress={() => router.replace('/client/appointments')} style={{ marginTop: spacing.lg }} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.back, shadow.sm]} onPress={() => router.back()}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]} numberOfLines={1}>{providerName ?? tr('Rendez-vous')}</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          <Text style={[text.label, { color: colors.textMuted }]}>{tr('1. CHOISISSEZ UN SERVICE')}</Text>
          <View style={{ gap: spacing.sm }}>
            {services.map(s => (
              <Pressable accessibilityRole="button"
                key={s.id}
                style={[styles.serviceCard, selectedService?.id === s.id && styles.serviceCardActive]}
                onPress={() => setSelectedService(s)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[text.bodyMd, { color: colors.encre }]}>{s.name}</Text>
                  <Text style={[text.small, { color: colors.textMuted }]}>{s.durationMinutes} {tr('min ·')} {s.price.toLocaleString()} {tr('F')}{s.depositAmount > 0 ? tr(' · Acompte {v0} F', { v0: s.depositAmount.toLocaleString() }) : ''}</Text>
                </View>
                {selectedService?.id === s.id && <Check size={18} color={colors.vert} />}
              </Pressable>
            ))}
            {services.length === 0 && (
              <Text style={[text.body, { color: colors.textMuted }]}>{tr("Ce prestataire n'a pas encore de services en ligne.")}</Text>
            )}
          </View>

          {selectedService && (
            <>
              <Text style={[text.label, { color: colors.textMuted, marginTop: spacing.lg }]}>{tr('2. CHOISISSEZ UNE DATE')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
                {days.map(d => {
                  const active = toDateKey(d) === toDateKey(selectedDate);
                  return (
                    <Pressable accessibilityRole="button" key={toDateKey(d)} style={[styles.dayChip, active && styles.dayChipActive]} onPress={() => setSelectedDate(d)}>
                      <Text style={[text.small, { color: active ? colors.white : colors.textMuted }]}>{d.toLocaleDateString(locale(), { weekday: 'short' })}</Text>
                      <Text style={[text.bodyMd, { color: active ? colors.white : colors.encre }]}>{d.getDate()}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text style={[text.label, { color: colors.textMuted, marginTop: spacing.lg }]}>{tr('3. CHOISISSEZ UN CRÉNEAU')}</Text>
              {loadingSlots ? (
                <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.md }} />
              ) : slots.length === 0 ? (
                <Text style={[text.body, { color: colors.textMuted }]}>{tr('Aucun créneau disponible ce jour-là.')}</Text>
              ) : (
                <View style={styles.slotGrid}>
                  {slots.map(iso => {
                    const active = selectedSlot === iso;
                    return (
                      <Pressable accessibilityRole="button" key={iso} style={[styles.slot, active && styles.slotActive]} onPress={() => setSelectedSlot(iso)}>
                        <Clock size={13} color={active ? colors.white : colors.vert} />
                        <Text style={[text.small, { color: active ? colors.white : colors.encre }]}>
                          {new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </>
          )}

          {!!error && <Text style={[text.small, { color: colors.terreDark, marginTop: spacing.md }]}>{error}</Text>}

          {selectedService && selectedSlot && (
            <Button
              label={booking ? tr('Réservation…') : selectedService.depositAmount > 0 ? tr("Confirmer et payer l'acompte ({v0} F)", { v0: selectedService.depositAmount.toLocaleString() }) : tr('Confirmer le rendez-vous')}
              onPress={onConfirm}
              loading={booking}
              style={{ marginTop: spacing.xl }}
            />
          )}
        </ScrollView>
      )}
      <MobileMoneySheet
        visible={deposit !== null}
        title={tr("Acompte du rendez-vous")}
        amount={deposit ?? 0}
        start={payer => bookAppointment(selectedService!.id, selectedSlot!, payer)}
        onPaid={() => { setDeposit(null); setConfirmed(true); }}
        onClose={() => setDeposit(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.sm },
  serviceCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  serviceCardActive: { borderColor: colors.vert, backgroundColor: colors.surface },
  dayChip: { width: 56, height: 64, borderRadius: radii.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', gap: 2 },
  dayChipActive: { backgroundColor: colors.vertDark, borderColor: colors.vert },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.pill, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', backgroundColor: colors.white },
  slotActive: { backgroundColor: colors.vertDark, borderColor: colors.vert },
  confirmedWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  confirmedIconWrap: { borderRadius: 36, marginBottom: spacing.md },
  confirmedIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
});
