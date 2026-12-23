import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { X, Send, Clock, Crown, Lock, MapPin } from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { fieldBox } from '../../src/theme/webStyles';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { sendOffer, fetchMyProviderProfile, fetchOfferStatsForRequest, fetchRequest } from '../../src/lib/api';
import { computeCommission, formatCommissionPct } from '../../src/lib/pricing';
import { CATEGORIES } from '../../src/lib/types';
import { reportError } from '../../src/lib/reportError';

import { tr, locale } from '../../src/i18n';
const ETA_CHIPS = ['Sous 30 min', 'Sous 1h', 'Sous 2h', 'Aujourd\'hui', 'Demain matin'];

export default function SendOffer() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const { requestId, description, category } = useLocalSearchParams<{
    requestId?: string; description?: string; category?: string;
  }>();
  const [price, setPrice] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [visitRequired, setVisitRequired] = useState(false);
  const [eta, setEta] = useState('Sous 2h');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isPro, setIsPro] = useState(false);
  const [bidStats, setBidStats] = useState<{ count: number; min: number; max: number; avg: number } | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | undefined>();

  const cat = CATEGORIES.find(c => c.key === category);

  useEffect(() => {
    fetchMyProviderProfile().then(p => setIsPro(p?.tier === 'pro')).catch(reportError);
    if (requestId) fetchOfferStatsForRequest(requestId).then(setBidStats).catch(reportError);
    if (requestId) fetchRequest(requestId).then(r => setPhotoUrl(r?.photoUrl)).catch(reportError);
  }, [requestId]);

  async function submit() {
    if (!price) return;
    setError('');
    setLoading(true);
    try {
      await sendOffer({
        requestId: requestId ?? 'r1', price: parseInt(price, 10), availability: eta, message: note || undefined,
        visitRequired, priceMax: priceMax ? parseInt(priceMax, 10) : undefined,
      });
      router.back();
    } catch (e: any) {
      const msg = e?.message ?? '';
      if (msg === tr('Non connecté')) { router.replace('/onboarding/auth'); return; }
      setError(msg === 'Profil prestataire introuvable' ? tr("Complétez votre profil prestataire avant d'envoyer une offre.") : (msg || tr("Impossible d'envoyer l'offre. Réessayez.")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Fermer')} style={styles.close} onPress={() => router.back()}>
          <X size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Envoyer une offre')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          {/* Request summary */}
          <View style={[styles.requestBox, shadow.card]}>
            <CategoryIcon category={category} size={24} />
            <View style={{ flex: 1 }}>
              <Text style={[text.bodyMd, { color: colors.encre }]}>{cat?.label}</Text>
              <Text style={[text.small, { color: colors.textMuted }]} numberOfLines={2}>
                {description ?? tr("Fuite sous l'évier de la cuisine.")}
              </Text>
            </View>
          </View>

          {!!photoUrl && <Image source={{ uri: photoUrl }} style={styles.requestPhoto} resizeMode="cover" />}

          {/* Other bids on this request — Pro perk */}
          {isPro ? (
            bidStats && (
              <View style={styles.bidsBox}>
                <Crown size={14} color={colors.soleil} fill={colors.soleil} />
                <Text style={[text.small, { color: colors.encre, flex: 1 }]}>
                  {bidStats.count} {tr('autre')}{bidStats.count > 1 ? 's' : ''} {tr('offre')}{bidStats.count > 1 ? 's' : ''} {tr('déjà envoyée')}{bidStats.count > 1 ? 's' : ''} {tr('· min')} {bidStats.min.toLocaleString(locale())} {tr('F · moy')} {bidStats.avg.toLocaleString(locale())} {tr('F · max')} {bidStats.max.toLocaleString(locale())} {tr('F')}</Text>
              </View>
            )
          ) : (
            <Pressable accessibilityRole="button" style={styles.bidsBoxLocked} onPress={() => router.push('/provider/upgrade')}>
              <Lock size={14} color={colors.textMuted} />
              <Text style={[text.small, { color: colors.textMuted, flex: 1 }]}>
                {tr('Passez à Sèvizi Pro pour voir les offres des autres prestataires sur cette demande.')}</Text>
            </Pressable>
          )}

          {/* Site visit toggle — some trades can't give a firm price sight-unseen */}
          <Pressable accessibilityRole="button" style={styles.visitToggle} onPress={() => setVisitRequired(v => !v)}>
            <View style={[styles.checkbox, visitRequired && styles.checkboxActive]}>
              {visitRequired && <MapPin size={12} color={colors.white} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[text.bodyMd, { color: colors.encre }]}>{tr('Visite sur place nécessaire')}</Text>
              <Text style={[text.small, { color: colors.textMuted }]}>
                {tr("Je ne peux pas donner de prix ferme sans voir le chantier — j'envoie une estimation.")}</Text>
            </View>
          </Pressable>

          {/* Price */}
          <View style={styles.field}>
            <Text style={[text.label, { color: colors.textMuted }]}>
              {visitRequired ? tr('ESTIMATION — À PARTIR DE (FCFA)') : tr('VOTRE PRIX (FCFA)')}
            </Text>
            <View style={styles.priceRow} {...fieldBox}>
              <TextInput
                style={styles.priceInput}
                placeholder="0"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                value={price}
                onChangeText={setPrice}
                autoFocus
              />
              <Text style={[text.h3, { color: colors.textMuted }]}>{tr('F CFA')}</Text>
            </View>
          </View>

          {visitRequired && (
            <View style={styles.field}>
              <Text style={[text.label, { color: colors.textMuted }]}>{tr("JUSQU'À (FCFA, OPTIONNEL)")}</Text>
              <View style={styles.priceRow} {...fieldBox}>
                <TextInput
                  style={styles.priceInput}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="number-pad"
                  value={priceMax}
                  onChangeText={setPriceMax}
                />
                <Text style={[text.h3, { color: colors.textMuted }]}>{tr('F CFA')}</Text>
              </View>
            </View>
          )}

          {/* ETA chips */}
          <View style={styles.field}>
            <View style={styles.fieldLabel}>
              <Clock size={14} color={colors.textMuted} />
              <Text style={[text.label, { color: colors.textMuted }]}>
                {visitRequired ? tr('DISPONIBILITÉ POUR LA VISITE') : tr('DISPONIBILITÉ')}
              </Text>
            </View>
            <View style={styles.chips}>
              {ETA_CHIPS.map(chip => (
                <Pressable accessibilityRole="button"
                  key={chip}
                  style={[styles.chip, eta === chip && styles.chipActive]}
                  onPress={() => setEta(chip)}
                >
                  <Text style={[text.small, { color: eta === chip ? colors.white : colors.encre }]}>{chip}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Optional note */}
          <View style={styles.field}>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('NOTE (OPTIONNEL)')}</Text>
            <TextInput
              style={styles.textarea}
              placeholder={tr('Présentez-vous brièvement ou précisez votre offre…')}
              placeholderTextColor={colors.textMuted}
              multiline
              value={note}
              onChangeText={setNote}
              textAlignVertical="top"
            />
          </View>

          {/* Preview */}
          {price ? (
            <View style={styles.preview}>
              <Text style={[text.label, { color: colors.textMuted }]}>
                {visitRequired ? tr('APERÇU DE VOTRE ESTIMATION') : tr('APERÇU DE VOTRE OFFRE')}
              </Text>
              <View style={styles.previewCard}>
                <Text style={[text.data, { color: colors.encre, fontSize: 20, lineHeight: 27 }]}>
                  {visitRequired ? tr('À partir de {v0} F', { v0: parseInt(price || '0', 10).toLocaleString(locale()) }) + (priceMax ? ` – ${parseInt(priceMax, 10).toLocaleString(locale())} F` : '') : tr('{v0} F', { v0: parseInt(price || '0', 10).toLocaleString(locale()) })}
                </Text>
                <Text style={[text.small, { color: colors.textMuted }]}>{eta}</Text>
                {note ? <Text style={[text.small, { color: colors.textMuted, fontStyle: 'italic' }]}>« {note} »</Text> : null}
                {visitRequired ? (
                  <Text style={[text.small, { color: colors.textMuted, marginTop: spacing.xs }]}>
                    {tr("Le client devra d'abord accepter une visite avant tout paiement — la commission ne s'applique qu'au devis ferme envoyé ensuite.")}</Text>
                ) : (
                  <>
                    <View style={styles.commissionRow}>
                      <Text style={[text.label, { color: colors.textMuted }]}>
                        {tr('Commission Sèvizi (')}{formatCommissionPct(isPro ? 'pro' : 'free')})
                      </Text>
                      <Text style={[text.label, { color: colors.textMuted }]}>
                        − {computeCommission(parseInt(price || '0', 10), isPro ? 'pro' : 'free').commission.toLocaleString(locale())} {tr('F')}</Text>
                    </View>
                    <View style={styles.commissionRow}>
                      <Text style={[text.small, { color: colors.encre, fontFamily: text.bodyMd.fontFamily }]}>{tr('Vous recevrez')}</Text>
                      <Text style={[text.small, { color: colors.vertDark, fontFamily: text.bodyMd.fontFamily }]}>
                        {computeCommission(parseInt(price || '0', 10), isPro ? 'pro' : 'free').net.toLocaleString(locale())} {tr('F')}</Text>
                    </View>
                  </>
                )}
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.footer, inset]}>
          {!!error && <Text style={styles.error}>{error}</Text>}
          <Button
            label={visitRequired ? tr("Envoyer l'estimation") : tr("Envoyer l'offre Express")}
            icon={<Send size={18} color={colors.white} />}
            onPress={submit}
            loading={loading}
            disabled={!price}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  requestPhoto: { width: '100%', height: 180, borderRadius: radii.lg, backgroundColor: colors.surface },
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  close: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing.xxxl },
  requestBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  bidsBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: '#FCEFC7', borderRadius: radii.md, padding: spacing.md },
  bidsBoxLocked: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md },
  visitToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.lg },
  checkbox: { width: 22, height: 22, borderRadius: radii.sm, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkboxActive: { backgroundColor: colors.vertDark, borderColor: colors.vert },
  field: { gap: spacing.sm },
  fieldLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.lg, height: 64 },
  priceInput: { flex: 1, ...text.display, color: colors.encre, fontSize: 32 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, height: 38, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, justifyContent: 'center' },
  chipActive: { backgroundColor: colors.encre, borderColor: colors.encre },
  textarea: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.lg, minHeight: 80, ...text.body, color: colors.encre },
  preview: { gap: spacing.sm },
  previewCard: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.xs },
  commissionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xs, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border },
  footer: { padding: spacing.xl, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.creme, gap: spacing.sm },
  error: { color: colors.terreDark, fontSize: 14, textAlign: 'center' },
});
