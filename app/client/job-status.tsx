import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, TextInput, ActivityIndicator, Linking, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, MapPin, MessageCircle, Navigation, Star, CheckCircle, AlertTriangle, ShieldAlert, Handshake, Car, Wrench, Flag, Search } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { fetchCurrentJob, updateJobStatus, submitReview } from '../../src/lib/api';
import type { Job, JobStatus } from '../../src/lib/types';
import { reportError } from '../../src/lib/reportError';

import { tr, locale } from '../../src/i18n';
type StepIcon = React.ComponentType<{ size?: number; color?: string }>;
const STEPS: { key: JobStatus; label: string; desc: string; Icon: StepIcon }[] = [
  { key: 'accepte',  get label() { return tr('Accepté'); },     get desc() { return tr('Le prestataire a accepté votre demande'); },    Icon: Handshake },
  { key: 'en_route', get label() { return tr('En route'); },    get desc() { return tr('Le prestataire est en chemin vers vous'); },    Icon: Car },
  { key: 'arrive',   get label() { return tr('Arrivé'); },      get desc() { return tr('Le prestataire est arrivé à votre adresse'); }, Icon: MapPin },
  { key: 'en_cours', get label() { return tr('En cours'); },    get desc() { return tr('La mission est en cours de réalisation'); },    Icon: Wrench },
  { key: 'termine',  get label() { return tr('Terminé'); },     get desc() { return tr('Mission accomplie !'); },                       Icon: Flag },
];

export default function JobStatus() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [job, setJob] = useState<Job | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');

  useEffect(() => {
    fetchCurrentJob({ includeCompleted: true }).then(setJob).catch(reportError);
  }, []);

  async function sendReview() {
    if (!job || !job.provider || rating === 0) return;
    setReviewError('');
    setSubmitting(true);
    try {
      await submitReview({ jobId: job.id, providerId: job.provider.id, rating, comment });
      router.replace('/client/home');
    } catch (e: any) {
      const msg = e?.message ?? '';
      // duplicate review (unique constraint) — treat as already done
      if (/duplicate|unique/i.test(msg)) { router.replace('/client/home'); return; }
      setReviewError(msg || tr("Impossible d'envoyer l'avis. Réessayez."));
      setSubmitting(false);
    }
  }

  const currentIdx = STEPS.findIndex(s => s.key === (job?.status ?? 'accepte'));

  if (!job) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
          <Search size={44} color={colors.border} />
          <Text style={[text.body, { color: colors.textMuted }]}>{tr('Aucune mission en cours.')}</Text>
          <Pressable accessibilityRole="button" style={styles.backBtn} onPress={() => router.replace('/client/home')}>
            <Text style={[text.bodyMd, { color: colors.vertDark }]}>{tr("Retour à l'accueil")}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const providerName = job.provider?.name ?? 'Prestataire';
  const providerRating = job.provider?.rating ?? 0;

  function navigate() {
    const query = job?.locationLabel?.trim() || `${job?.location.lat},${job?.location.lng}`;
    const encoded = encodeURIComponent(query);
    const url = Platform.OS === 'web'
      ? `https://www.google.com/maps/search/?api=1&query=${encoded}`
      : Platform.OS === 'ios' ? `maps:?q=${encoded}` : `geo:0,0?q=${encoded}`;
    Linking.openURL(url).catch(reportError);
  }

  if (showReview) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={[styles.reviewScreen, inset]}>
          <Star size={52} color={colors.soleil} fill={colors.soleil} />
          <Text style={[text.h1, { color: colors.encre, textAlign: 'center' }]}>{tr('Mission terminée !')}</Text>
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
            {tr('Notez votre expérience avec')} {providerName}
          </Text>
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map(i => (
              <Pressable accessibilityRole="button" accessibilityLabel={tr('{n} étoiles sur 5', { n: i })} key={i} onPress={() => setRating(i)}>
                <Star size={40} color={colors.soleil} fill={i <= rating ? colors.soleil : 'none'} />
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.reviewInput}
            placeholder={tr('Ajoutez un commentaire (facultatif)…')}
            placeholderTextColor={colors.textMuted}
            value={comment}
            onChangeText={setComment}
            multiline
            textAlignVertical="top"
          />
          {!!reviewError && <Text style={styles.reviewError}>{reviewError}</Text>}
          <Pressable accessibilityRole="button"
            style={[styles.submitReview, (rating === 0 || submitting) && { opacity: 0.5 }]}
            onPress={sendReview}
            disabled={rating === 0 || submitting}
          >
            {submitting
              ? <ActivityIndicator color={colors.white} />
              : <Text style={[text.bodyMd, { color: colors.white }]}>{tr('Envoyer mon avis')}</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.replace('/client/home')} disabled={submitting}>
            <Text style={[text.small, { color: colors.textMuted }]}>{tr('Passer')}</Text>
          </Pressable>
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
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Suivi de mission')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        {/* Provider card */}
        <View style={styles.providerCard}>
          <View style={styles.providerAvatar}>
            <Text style={[text.h2, { color: colors.creme }]}>{providerName[0]?.toUpperCase() ?? tr('P')}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[text.bodyMd, { color: colors.encre }]}>{providerName}</Text>
            <View style={styles.metaRow}>
              <Star size={12} color={colors.soleil} fill={colors.soleil} />
              <Text style={[text.label, { color: colors.textMuted }]}>{providerRating.toFixed(1)}</Text>
              {!!job.description && (
                <Text style={[text.label, { color: colors.textMuted }]} numberOfLines={1}>· {job.description}</Text>
              )}
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Envoyer un message')} style={styles.actionBtn} onPress={() => router.push({ pathname: '/shared/thread', params: { requestId: job.requestId, otherName: providerName } })}>
            <MessageCircle size={18} color={colors.vert} />
          </Pressable>
        </View>

        <View style={styles.safetyBanner}>
          <ShieldAlert size={14} color={colors.vertDark} />
          <Text style={[text.caption, { color: colors.vertDark, flex: 1 }]}>
            {tr('Restez sur Sèvizi : ne partagez pas votre numéro ou vos coordonnées personnelles avec le prestataire.')}</Text>
        </View>

        {/* Price & payment */}
        <View style={styles.priceRow}>
          <Text style={[text.body, { color: colors.textMuted }]}>{tr('Montant convenu')}</Text>
          <Text style={[text.data, { color: colors.encre, fontSize: 20, lineHeight: 27 }]}>{job.price.toLocaleString(locale())} {tr('F CFA')}</Text>
        </View>

        {/* Map placeholder */}
        <View style={styles.miniMap}>
          <MapPin size={28} color={colors.white} fill={colors.vert} />
          <View style={styles.mapCoord}>
            <Navigation size={12} color={colors.creme} />
            <Text style={[text.caption, { color: colors.creme, flexShrink: 1 }]} numberOfLines={1}>
              {job.locationLabel?.trim() || tr('Position partagée')}</Text>
          </View>
          <Pressable accessibilityRole="button" style={styles.navBtn} onPress={navigate}>
            <Navigation size={16} color={colors.white} />
            <Text style={[text.small, { color: colors.white }]}>{tr('Ouvrir la carte')}</Text>
          </Pressable>
        </View>

        {/* Steps timeline */}
        <View style={{ gap: 0 }}>
          {STEPS.map((step, i) => {
            const done = i < currentIdx;
            const active = i === currentIdx;
            const future = i > currentIdx;
            return (
              <View key={step.key} style={styles.stepRow}>
                <View style={styles.stepLeft}>
                  <View style={[styles.stepDot, done && styles.stepDone, active && styles.stepActive, future && styles.stepFuture]}>
                    {done
                      ? <CheckCircle size={16} color={colors.white} />
                      : <step.Icon size={15} color={active ? colors.white : colors.textMuted} />}
                  </View>
                  {i < STEPS.length - 1 && <View style={[styles.stepLine, done && styles.stepLineDone]} />}
                </View>
                <View style={[styles.stepContent, active && styles.stepContentActive]}>
                  <Text style={[text.bodyMd, { color: future ? colors.textMuted : colors.encre }]}>{step.label}</Text>
                  {active && <Text style={[text.small, { color: colors.textMuted }]}>{step.desc}</Text>}
                </View>
              </View>
            );
          })}
        </View>

        {/* Action buttons */}
        {job.status === 'termine' ? (
          <Pressable accessibilityRole="button" style={styles.reviewBtn} onPress={() => setShowReview(true)}>
            <Star size={18} color={colors.white} />
            <Text style={[text.bodyMd, { color: colors.white }]}>{tr('Laisser un avis')}</Text>
          </Pressable>
        ) : (
          <View style={styles.bottomNote}>
            <Text style={[text.small, { color: colors.textMuted, textAlign: 'center' }]}>
              {tr('Le prestataire mettra à jour le statut en temps réel.')}</Text>
          </View>
        )}

        {/* Signal a problem → admin */}
        <Pressable accessibilityRole="button" style={styles.reportBtn} onPress={() => router.push({ pathname: '/shared/report-problem', params: { jobId: job.id } })}>
          <AlertTriangle size={16} color={colors.terre} />
          <Text style={[text.bodyMd, { color: colors.terreDark }]}>{tr('Signaler un problème')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing.xxxl },
  providerCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', ...shadow.sm },
  providerAvatar: { width: 48, height: 48, borderRadius: radii.lg, backgroundColor: colors.vert, alignItems: 'center', justifyContent: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  safetyBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: '#F2FBF6', borderRadius: radii.lg, padding: spacing.md },
  miniMap: { height: 160, borderRadius: radii.xl, backgroundColor: '#DDEEE6', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  mapCoord: { maxWidth: '52%', position: 'absolute', bottom: spacing.md, left: spacing.md, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.encre, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radii.sm },
  navBtn: { position: 'absolute', bottom: spacing.md, right: spacing.md, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.vertDark, paddingHorizontal: spacing.md, paddingVertical: 8, borderRadius: radii.md },
  stepRow: { flexDirection: 'row', gap: spacing.md },
  stepLeft: { alignItems: 'center', width: 36 },
  stepDot: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stepDone: { backgroundColor: colors.vertDark, borderColor: colors.vert },
  stepActive: { backgroundColor: colors.encre, borderColor: colors.encre },
  stepFuture: { backgroundColor: colors.white },
  stepLine: { width: 2, flex: 1, backgroundColor: colors.border, marginVertical: 4 },
  stepLineDone: { backgroundColor: colors.vert },
  stepContent: { flex: 1, paddingBottom: spacing.xl, paddingTop: spacing.sm },
  stepContentActive: { backgroundColor: '#F2FBF6', borderRadius: radii.md, padding: spacing.md, marginLeft: -spacing.sm },
  reviewBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.vertDark, borderRadius: radii.md, height: 52 },
  bottomNote: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md },
  reportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: '#F8C6B6' },
  backBtn: { paddingHorizontal: spacing.xl, height: 52, borderRadius: radii.md, borderWidth: 1, borderColor: colors.vert, alignItems: 'center', justifyContent: 'center' },
  reviewScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.xl },
  starsRow: { flexDirection: 'row', gap: spacing.md },
  reviewInput: {
    width: '100%', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border,
    borderRadius: radii.md, padding: spacing.lg, minHeight: 88,
    fontSize: 15, fontFamily: 'HankenGrotesk_400Regular', color: colors.encre, outlineStyle: 'none',
  } as any,
  reviewError: { color: colors.terreDark, fontSize: 14, textAlign: 'center' },
  submitReview: { backgroundColor: colors.vertDark, borderRadius: radii.md, height: 52, paddingHorizontal: spacing.xxxl, alignItems: 'center', justifyContent: 'center', minWidth: 220 },
});
