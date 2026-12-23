import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import { Toggle } from '../../src/components/Toggle';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Star, ShieldCheck, Briefcase, Clock, TrendingUp,
  ChevronRight, Bell, LogOut, Settings, Check, LayoutDashboard, Crown, Trash2, CalendarDays, ListChecks, CalendarClock, UserCircle,
  ArrowLeftRight, Gift,
} from 'lucide-react-native';
import { colors, text, radii, spacing, shadow, tapArea } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { SevigoMark } from '../../src/components/SevigoLogo';
import { fetchMyProviderProfile, fetchProviderReviews, fetchMyProfile, deleteMyAccount, toggleBookable } from '../../src/lib/api';
import { supabase } from '../../src/lib/supabase';
import { alert } from '../../src/lib/alert';
import { CATEGORIES } from '../../src/lib/types';
import type { Provider, Review } from '../../src/lib/types';
import { reportError } from '../../src/lib/reportError';

import { tr } from '../../src/i18n';
export default function ProviderProfile() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [provider, setProvider] = useState<Provider | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [bookable, setBookable] = useState(false);
  const [savingBookable, setSavingBookable] = useState(false);

  useEffect(() => {
    fetchMyProviderProfile()
      .then(p => {
        if (p) {
          setProvider(p);
          setBookable(!!p.bookable);
          fetchProviderReviews(p.id).then(setReviews).catch(reportError);
        }
      })
      .catch(reportError)
      .finally(() => setLoading(false));
    fetchMyProfile().then(p => { if (p) setIsAdmin(p.isAdmin); }).catch(reportError);
  }, []);

  async function logout() {
    await supabase.auth.signOut();
    router.replace('/onboarding/auth');
  }

  function confirmDeleteAccount() {
    alert(
      tr('Supprimer le compte'),
      tr('Cette action est irréversible. Votre profil, votre galerie, vos messages et vos documents de vérification seront définitivement supprimés. Votre historique de missions terminées reste visible pour vos clients (anonymisé).'),
      [
        { text: tr('Annuler'), style: 'cancel' },
        { text: tr('Supprimer'), style: 'destructive', onPress: doDeleteAccount },
      ],
    );
  }

  async function doDeleteAccount() {
    setDeleting(true);
    try {
      await deleteMyAccount();
      await supabase.auth.signOut();
      router.replace('/onboarding/auth');
    } catch (e: any) {
      setDeleting(false);
      alert(tr('Erreur'), e.message ?? tr('Échec de la suppression du compte.'));
    }
  }

  async function onToggleBookable(next: boolean) {
    setBookable(next);
    setSavingBookable(true);
    try {
      await toggleBookable(next);
    } catch (e: any) {
      setBookable(!next);
      alert(tr('Erreur'), e.message ?? tr("Échec de l'enregistrement."));
    } finally {
      setSavingBookable(false);
    }
  }

  const cat = provider ? CATEGORIES.find(c => c.key === provider.category) : null;
  const initial = provider?.name?.[0]?.toUpperCase() ?? '?';

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ActivityIndicator color={colors.vert} style={{ marginTop: 80 }} />
      </SafeAreaView>
    );
  }

  if (!provider) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={[styles.emptyWrap, inset]}>
          <View style={styles.emptyIcon}>
            <UserCircle size={40} color={colors.vert} />
          </View>
          <Text style={[text.h2, { color: colors.encre, textAlign: 'center' }]}>{tr('Complétez votre profil')}</Text>
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
            {tr('Renseignez le nom de votre entreprise et votre catégorie pour commencer à recevoir des demandes.')}</Text>
          <Pressable accessibilityRole="button" style={styles.emptyCta} onPress={() => router.push('/onboarding/provider-details')}>
            <Text style={[text.bodyMd, { color: colors.white }]}>{tr('Compléter mon profil')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.emptyLogout} onPress={logout}>
            <LogOut size={18} color={colors.terre} />
            <Text style={[text.bodyMd, { color: colors.terreDark }]}>{tr('Se déconnecter')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.avatarWrap}>
            <View style={styles.avatar}>
              <Text style={[text.display, { color: colors.creme }]}>{initial}</Text>
            </View>
          </View>
          <View style={styles.nameRow}>
            <Text style={[text.h2, { color: colors.encre }]}>{provider?.name ?? '—'}</Text>
            {provider?.verified && <ShieldCheck size={20} color={colors.vert} fill={colors.surface} />}
            {provider?.tier === 'pro' && <Crown size={18} color={colors.soleil} fill={colors.soleil} />}
          </View>
          <Text style={[text.body, { color: colors.textMuted }]}>
            {[cat?.label, ...(provider?.categories ?? []).map(c => CATEGORIES.find(x => x.key === c)?.label)].filter(Boolean).join(' · ')} {tr('· Lomé')}</Text>
          <View style={styles.badgeRow}>
            {provider?.verified && (
              <View style={styles.verifiedBadge}>
                <ShieldCheck size={14} color={colors.vert} />
                <Text style={[text.label, { color: colors.vertDark }]}>{tr('PROFIL VÉRIFIÉ')}</Text>
              </View>
            )}
            {provider?.tier === 'pro' && (
              <View style={styles.proBadge}>
                <Crown size={14} color={colors.encre} fill={colors.soleil} />
                <Text style={[text.label, { color: colors.encre }]}>{tr('SÈVIZI PRO')}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Stats row */}
        <View style={styles.statsRow}>
          <Stat value={provider ? provider.rating.toFixed(1) : '—'} label={tr('Note')} icon={<Star size={16} color={colors.soleil} fill={colors.soleil} />} />
          <View style={styles.statDiv} />
          <Stat value={provider ? String(provider.missions ?? 0) : '—'} label={tr('Missions')} icon={<Briefcase size={16} color={colors.vert} />} />
          <View style={styles.statDiv} />
          <Stat value={provider ? tr('{v0} ans', { v0: provider.yearsActive ?? 0 }) : '—'} label={tr('Expérience')} icon={<Clock size={16} color={colors.vert} />} />
          <View style={styles.statDiv} />
          <Stat value={provider ? `${provider.responseRate ?? 0}%` : '—'} label={tr('Réponse')} icon={<TrendingUp size={16} color={colors.vert} />} />
        </View>

        {/* Bio */}
        {provider?.bio ? (
          <View style={styles.section}>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('À PROPOS')}</Text>
            <Text style={[text.body, { color: colors.encre, marginTop: spacing.sm }]}>{provider.bio}</Text>
          </View>
        ) : null}

        {/* Gallery placeholder */}
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('GALERIE DE TRAVAUX')}</Text>
            <Pressable accessibilityRole="button" style={tapArea} onPress={() => router.push('/provider/edit-profile')}>
              <Text style={[text.small, { color: colors.vertDark }]}>{tr('Ajouter')}</Text>
            </Pressable>
          </View>
          <View style={styles.gallery}>
            {(provider?.gallery ?? []).slice(0, 5).map((url, i) => (
              <Image key={i} source={{ uri: url }} style={styles.galleryItem} resizeMode="cover" />
            ))}
            <Pressable accessibilityRole="button" style={[styles.galleryItem, styles.galleryAdd]} onPress={() => router.push('/provider/edit-profile')}>
              <Text style={[text.display, { color: colors.textMuted, fontSize: 28 }]}>+</Text>
            </Pressable>
          </View>
        </View>

        {/* Reviews */}
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('AVIS (')}{provider?.reviews ?? 0})</Text>
          </View>
          {reviews.length === 0 ? (
            <Text style={[text.small, { color: colors.textMuted, marginTop: spacing.sm }]}>
              {tr("Aucun avis pour l'instant.")}</Text>
          ) : (
            <View style={{ gap: spacing.md, marginTop: spacing.sm }}>
              {reviews.slice(0, 3).map(rv => (
                <View key={rv.id} style={[styles.reviewCard, shadow.card]}>
                  <View style={styles.reviewHead}>
                    <Text style={[text.bodyMd, { color: colors.encre }]}>{rv.authorName}</Text>
                    <View style={styles.stars}>
                      {Array.from({ length: rv.rating }).map((_, i) => (
                        <Star key={i} size={12} color={colors.soleil} fill={colors.soleil} />
                      ))}
                    </View>
                  </View>
                  <Text style={[text.small, { color: colors.textMuted }]}>{rv.comment}</Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Settings */}
        <View style={styles.settingsList}>
          <Pressable accessibilityRole="button" style={styles.settingRow} onPress={() => router.push('/provider/notifications' as any)}>
            <Bell size={20} color={colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Notifications')}</Text>
            <ChevronRight size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/client/home')}>
            <ArrowLeftRight size={20} color={colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Utiliser Sèvizi comme client')}</Text>
            <ChevronRight size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/provider/upgrade')}>
            <Crown size={20} color={provider?.tier === 'pro' ? colors.soleil : colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>
              {provider?.tier === 'pro' ? tr('Abonnement Sèvizi Pro actif') : tr('Passer à Sèvizi Pro')}
            </Text>
            {provider?.tier === 'pro'
              ? <Check size={18} color={colors.vert} />
              : <ChevronRight size={18} color={colors.textMuted} />}
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/sevigo/dashboard')}>
            <SevigoMark size={20} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Sèvi Go — Factures & paiements')}</Text>
            <ChevronRight size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/referral' as any)}>
            <Gift size={20} color={colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Programme de parrainage')}</Text>
            <ChevronRight size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable style={[styles.settingRow, styles.settingBorder]} disabled={savingBookable} onPress={() => onToggleBookable(!bookable)}>
            <CalendarDays size={20} color={colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Rendez-vous en ligne')}</Text>
            <Toggle label={tr('Rendez-vous en ligne')} value={bookable} onChange={onToggleBookable} disabled={savingBookable} />
          </Pressable>
          {bookable && (
            <>
              <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/provider/services')}>
                <ListChecks size={20} color={colors.encre} />
                <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Mes services & tarifs')}</Text>
                <ChevronRight size={18} color={colors.textMuted} />
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/provider/hours')}>
                <Clock size={20} color={colors.encre} />
                <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Mes horaires')}</Text>
                <ChevronRight size={18} color={colors.textMuted} />
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/provider/agenda')}>
                <CalendarClock size={20} color={colors.encre} />
                <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Mon agenda')}</Text>
                <ChevronRight size={18} color={colors.textMuted} />
              </Pressable>
            </>
          )}
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/provider/verification')}>
            <ShieldCheck size={20} color={provider?.verified ? colors.vert : colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>
              {provider?.verified ? tr('Entreprise vérifiée') : tr('Vérifier mon entreprise')}
            </Text>
            {provider?.verified
              ? <Check size={18} color={colors.vert} />
              : <ChevronRight size={18} color={colors.textMuted} />}
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/provider/edit-profile')}>
            <Settings size={20} color={colors.encre} />
            <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Modifier mon profil')}</Text>
            <ChevronRight size={18} color={colors.textMuted} />
          </Pressable>
          {isAdmin && (
            <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={() => router.push('/admin/dashboard')}>
              <LayoutDashboard size={20} color={colors.encre} />
              <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{tr('Espace admin')}</Text>
              <ChevronRight size={18} color={colors.textMuted} />
            </Pressable>
          )}
          <View style={[styles.settingRow, styles.settingBorder]}><LanguageSwitch /></View>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={logout}>
            <LogOut size={20} color={colors.terre} />
            <Text style={[text.bodyMd, { color: colors.terreDark, flex: 1 }]}>{tr('Se déconnecter')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.settingRow, styles.settingBorder]} onPress={confirmDeleteAccount} disabled={deleting}>
            {deleting ? <ActivityIndicator size="small" color={colors.terre} /> : <Trash2 size={20} color={colors.terre} />}
            <Text style={[text.bodyMd, { color: colors.terreDark, flex: 1 }]}>
              {deleting ? tr('Suppression en cours…') : tr('Supprimer mon compte')}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ value, label, icon }: { value: string; label: string; icon: React.ReactNode }) {
  return (
    <View style={styles.stat}>
      {icon}
      <Text style={[text.data, { color: colors.encre, fontSize: 18, lineHeight: 24 }]}>{value}</Text>
      <Text style={[text.caption, { color: colors.textMuted }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.xl },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xxl },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  emptyCta: { backgroundColor: colors.vertDark, borderRadius: radii.md, height: 52, paddingHorizontal: spacing.xxl, alignItems: 'center', justifyContent: 'center', marginTop: spacing.md, ...shadow.glow },
  emptyLogout: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  hero: { alignItems: 'center', gap: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatarWrap: { position: 'relative' },
  avatar: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.vert, alignItems: 'center', justifyContent: 'center' },
  badgeRow: { flexDirection: 'row', gap: spacing.sm },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radii.pill },
  proBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FCEFC7', paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radii.pill },
  statsRow: { flexDirection: 'row', backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  stat: { flex: 1, alignItems: 'center', gap: 4 },
  statDiv: { width: 1, backgroundColor: colors.border },
  stars: { flexDirection: 'row', gap: 2 },
  section: { gap: spacing.sm },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  galleryItem: { width: 96, height: 96, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  galleryAdd: { borderWidth: 1.5, borderColor: colors.border, borderStyle: 'dashed', backgroundColor: colors.white },
  reviewCard: { backgroundColor: colors.white, borderRadius: radii.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, gap: spacing.xs },
  reviewHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  settingsList: { backgroundColor: colors.white, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  settingBorder: { borderTopWidth: 1, borderTopColor: colors.border },
});
