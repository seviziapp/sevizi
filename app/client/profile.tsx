import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  MapPin, Bell, ShieldCheck, HelpCircle, LogOut, ChevronRight,
  Heart, Briefcase, Star, Settings, ClipboardList, CalendarDays, Gift,
} from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { supabase } from '../../src/lib/supabase';
import { fetchMyProfile, fetchMyProviderProfile } from '../../src/lib/api';
import { SevigoMark } from '../../src/components/SevigoLogo';
import { reportError } from '../../src/lib/reportError';

import { tr } from '../../src/i18n';
export default function Profile() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [profile, setProfile] = useState<{ fullName: string; firstName: string; phone: string; role: string; verified: boolean; isAdmin: boolean } | null>(null);
  // Whether this account also has a provider listing — decides if "Devenir
  // prestataire" (signup flow) or "Espace professionnel" (switch straight
  // into the existing provider dashboard) shows in Paramètres.
  const [hasProvider, setHasProvider] = useState(false);

  useEffect(() => {
    fetchMyProfile().then(p => { if (p) setProfile(p); }).catch(reportError);
    fetchMyProviderProfile().then(p => setHasProvider(!!p)).catch(reportError);
  }, []);

  const displayName = profile?.firstName || profile?.fullName?.split(' ')[0] || 'Utilisateur';
  const displayPhone = profile?.phone ?? '';
  const initial = displayName[0]?.toUpperCase() ?? 'U';

  async function logout() {
    await supabase.auth.signOut();
    router.replace('/onboarding/auth');
  }

  const sections = [
    {
      title: tr('Mon compte'),
      items: [
        { icon: <MapPin size={20} color={colors.encre} />, label: tr('Mon adresse'), onPress: () => router.push('/onboarding/location') },
        { icon: <Bell size={20} color={colors.encre} />, label: tr('Notifications'), onPress: () => router.push('/client/notifications') },
        { icon: <Heart size={20} color={colors.encre} />, label: tr('Mes favoris'), onPress: () => router.push('/client/favorites') },
      ],
    },
    {
      title: tr('Mes missions'),
      items: [
        { icon: <ClipboardList size={20} color={colors.encre} />, label: tr('Mes demandes'), onPress: () => router.push('/client/requests') },
        { icon: <CalendarDays size={20} color={colors.encre} />, label: tr('Mes rendez-vous'), onPress: () => router.push('/client/appointments') },
        { icon: <Briefcase size={20} color={colors.encre} />, label: tr('Mission en cours'), onPress: () => router.push('/client/job-status') },
        { icon: <Star size={20} color={colors.encre} />, label: tr('Mes avis laissés'), onPress: () => router.push('/client/my-reviews') },
      ],
    },
    {
      title: tr('Paramètres'),
      items: [
        { icon: <ShieldCheck size={20} color={colors.encre} />, label: tr('Sécurité & confiance'), onPress: () => router.push('/client/security') },
        hasProvider
          ? { icon: <Briefcase size={20} color={colors.vert} />, label: tr('Espace professionnel'), onPress: () => router.push('/provider/dashboard') }
          : { icon: <Settings size={20} color={colors.encre} />, label: tr('Devenir prestataire'), onPress: () => router.push('/onboarding/provider-details') },
        { icon: <SevigoMark size={20} />, label: tr('Sèvi Go — Factures & paiements'), onPress: () => router.push('/sevigo/dashboard') },
        { icon: <Gift size={20} color={colors.encre} />, label: tr('Programme de parrainage'), onPress: () => router.push('/referral' as any) },
        { icon: <HelpCircle size={20} color={colors.encre} />, label: tr('Aide'), onPress: () => router.push('/client/help') },
      ],
    },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <View style={styles.avatar}>
            <Text style={[text.h2, { color: colors.creme }]}>{initial}</Text>
          </View>
          <Text style={[text.h2, { color: colors.encre }]}>{displayName}</Text>
          {!!displayPhone && <Text style={[text.small, { color: colors.textMuted }]}>{displayPhone}</Text>}
          <View style={styles.badgeRow}>
            <View style={styles.roleBadge}>
              <Text style={[text.label, { color: colors.vertDark }]}>{(profile?.role ?? 'client').toUpperCase()}</Text>
            </View>
            {profile?.verified && (
              <View style={styles.verifiedBadge}>
                <ShieldCheck size={12} color={colors.vert} />
                <Text style={[text.label, { color: colors.vertDark }]}>{tr('VÉRIFIÉ')}</Text>
              </View>
            )}
          </View>
        </View>

        {sections.map(section => (
          <View key={section.title}>
            <Text style={[text.label, { color: colors.textMuted, marginBottom: spacing.sm }]}>{section.title.toUpperCase()}</Text>
            <View style={styles.list}>
              {section.items.map((it, i) => (
                <Pressable accessibilityRole="button"
                  key={i}
                  style={[styles.item, i < section.items.length - 1 && styles.itemBorder]}
                  onPress={it.onPress}
                >
                  {it.icon}
                  <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{it.label}</Text>
                  {(it as any).value && <Text style={[text.small, { color: colors.textMuted }]}>{(it as any).value}</Text>}
                  <ChevronRight size={18} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}

        {profile?.isAdmin && (
          <Pressable accessibilityRole="button" style={styles.adminBtn} onPress={() => router.push('/admin/dashboard')}>
            <Text style={[text.bodyMd, { color: colors.encre }]}>{tr('Espace admin')}</Text>
          </Pressable>
        )}

        <View style={{ alignItems: 'center', marginBottom: spacing.md }}><LanguageSwitch /></View>
        <Pressable accessibilityRole="button" style={styles.logout} onPress={logout}>
          <LogOut size={20} color={colors.terre} />
          <Text style={[text.bodyMd, { color: colors.terreDark }]}>{tr('Se déconnecter')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing.xxxl },
  head: { alignItems: 'center', gap: spacing.xs, marginTop: spacing.lg },
  avatar: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.vert, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm, ...shadow.glow },
  badgeRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  roleBadge: { backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radii.pill },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F2FBF6', borderWidth: 1, borderColor: colors.vert, paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radii.pill },
  list: { backgroundColor: colors.white, borderRadius: radii.xl, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', overflow: 'hidden', ...shadow.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  itemBorder: { borderBottomWidth: 1, borderBottomColor: 'rgba(6,41,31,0.05)' },
  adminBtn: { alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 52, borderRadius: radii.md, borderWidth: 1, borderColor: colors.terre },
});
