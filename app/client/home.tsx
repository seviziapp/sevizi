import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Search, Bell, MapPin, ChevronDown, Plus, ChevronRight, MoreHorizontal, ArrowLeftRight } from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { colors, text, radii, spacing, shadow, gradients, tapArea } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Logo } from '../../src/components/Logo';
import { ProviderCard } from '../../src/components/ProviderCard';
import { CATEGORIES } from '../../src/lib/types';
import { fetchNearbyProviders, fetchCurrentJob, fetchMyProfile, fetchMyProviderProfile, fetchNotifications, fetchMyRequestsWithOffers, resolveMyLocation } from '../../src/lib/api';
import type { Provider, Job, ServiceRequest } from '../../src/lib/types';
import { reportError } from '../../src/lib/reportError';

import { tr } from '../../src/i18n';
type OpenReq = ServiceRequest & { offersCount: number };

export default function Home() {
  const { inset, isPhone, isDesktop } = useLayout('list');
  const cats = CATEGORIES.slice(0, isDesktop ? 11 : 7);
  const router = useRouter();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [activeJob, setActiveJob] = useState<Job | null>(null);
  const [userName, setUserName] = useState('');
  const [address, setAddress] = useState('');
  const [unread, setUnread] = useState(0);
  const [openRequests, setOpenRequests] = useState<OpenReq[]>([]);
  // Only providers-also-browsing-as-clients get the quick switch back —
  // a plain client has no provider dashboard to switch to.
  const [hasProvider, setHasProvider] = useState(false);

  const refreshLive = useCallback(() => {
    fetchCurrentJob().then(setActiveJob).catch(reportError);
    fetchNotifications().then(ns => setUnread(ns.filter(n => !n.read).length)).catch(reportError);
    fetchMyRequestsWithOffers().then(rs => setOpenRequests(rs.filter(r => r.status === 'ouverte'))).catch(reportError);
  }, []);

  useEffect(() => {
    // Center "prestataires proches" on the user's real location (GPS -> saved
    // address -> Lomé) instead of a fixed point.
    resolveMyLocation().then(pt => fetchNearbyProviders(undefined, pt)).then(setProviders).catch(reportError).finally(() => setLoadingProviders(false));
    fetchMyProfile().then(p => { if (p) { setUserName(p.firstName || p.fullName.split(' ')[0]); setAddress(p.locationLabel); } }).catch(reportError);
    fetchMyProviderProfile().then(p => setHasProvider(!!p)).catch(reportError);
    refreshLive();
    // poll so new offers / notifications surface without a manual refresh
    const t = setInterval(refreshLive, 20000);
    return () => clearInterval(t);
  }, [refreshLive]);

  // also refresh when returning to the tab (e.g. right after posting a request)
  useFocusEffect(useCallback(() => { refreshLive(); }, [refreshLive]));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {isPhone && !hasProvider && <Logo size={32} />}
            <View style={{ flexShrink: 1 }}>
              <Text style={[text.small, { color: colors.textMuted }]}>{tr('Bonjour')}{userName ? `, ${userName}` : ''}</Text>
              <Pressable accessibilityRole="button" style={styles.location} onPress={() => router.push('/onboarding/location')}>
                <MapPin size={14} color={colors.vert} />
                <Text style={[text.bodyMd, { color: address ? colors.encre : colors.textMuted, flexShrink: 1 }]} numberOfLines={1}>
                  {address || tr('Définir mon adresse')}
                </Text>
                <ChevronDown size={14} color={colors.encre} />
              </Pressable>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            {hasProvider && (
              <Pressable accessibilityRole="button" style={[styles.switchPill, shadow.sm]} onPress={() => router.push('/provider/dashboard')}>
                <ArrowLeftRight size={14} color={colors.vert} />
                <Text style={[text.small, { color: colors.vertDark }]}>{tr('Espace pro')}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={unread > 0 ? tr('Notifications : {n} non lues', { n: unread }) : tr('Notifications')} style={[styles.bell, shadow.sm]} onPress={() => router.push('/client/notifications')}>
              <Bell size={20} color={colors.encre} />
              {unread > 0 && <View style={styles.bellBadge}><Text style={[text.label, { color: colors.white, fontSize: 11, lineHeight: 15 }]}>{unread}</Text></View>}
            </Pressable>
          </View>
        </View>

        {/* Search */}
        <Pressable accessibilityRole="button" style={[styles.search, shadow.sm]} onPress={() => router.push('/client/categories')}>
          <Search size={18} color={colors.textMuted} />
          <Text style={[text.body, { color: colors.textMuted }]}>{tr('Rechercher un service…')}</Text>
        </Pressable>

        {/* Active job banner — only shown when there's an active job */}
        {activeJob && (
          <Pressable accessibilityRole="button" style={[styles.jobBannerWrap, shadow.card]} onPress={() => router.push('/client/job-status')}>
            <LinearGradient colors={gradients.forest} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.jobBanner}>
              <View style={styles.jobDot} />
              <View style={{ flex: 1 }}>
                <Text style={[text.bodyMd, { color: colors.creme }]}>{tr('Mission en cours')}</Text>
                <Text style={[text.small, { color: colors.textMutedDark }]}>
                  {activeJob.provider?.name ?? tr('Prestataire')} · {activeJob.status === 'en_route' ? tr('En route') : activeJob.status === 'arrive' ? tr('Arrivé') : activeJob.status === 'en_cours' ? tr('En cours') : tr('Accepté')}
                </Text>
              </View>
              <Text style={[text.small, { color: colors.vert }]}>{tr('Suivre →')}</Text>
            </LinearGradient>
          </Pressable>
        )}

        {/* My open requests — offers currently coming in */}
        {openRequests.length > 0 && (
          <View style={{ gap: spacing.sm }}>
            <View style={styles.sectionHead}>
              <Text style={[text.h3, { color: colors.encre }]}>{tr('Mes demandes')}</Text>
              <Pressable accessibilityRole="button" style={tapArea} onPress={() => router.push('/client/requests')}>
                <Text style={[text.small, { color: colors.vertDark }]}>{tr('Tout voir')}</Text>
              </Pressable>
            </View>
            <Grid gap={spacing.sm}>{openRequests.slice(0, 3).map(r => {
              const cat = CATEGORIES.find(c => c.key === r.category);
              return (
                <Pressable accessibilityRole="button"
                  key={r.id}
                  style={[styles.reqRow, shadow.card]}
                  onPress={() => router.push({ pathname: '/client/offers', params: { requestId: r.id } })}
                >
                  <View style={styles.reqIcon}><CategoryIcon category={r.category} size={18} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{r.description}</Text>
                    <Text style={[text.caption, { color: colors.textMuted }]} numberOfLines={1}>{cat?.label} {tr('· Ouverte')}</Text>
                  </View>
                  <View style={[styles.offersPill, r.offersCount > 0 && styles.offersPillActive]}>
                    <Text style={[text.label, { color: r.offersCount > 0 ? colors.white : colors.textMuted }]}>
                      {r.offersCount} {tr('offre')}{r.offersCount > 1 ? 's' : ''}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.textMuted} />
                </Pressable>
              );
            })}</Grid>
          </View>
        )}

        {/* Categories grid */}
        <View style={styles.sectionHead}>
          <Text style={[text.h3, { color: colors.encre }]}>{tr('Catégories')}</Text>
          <Pressable accessibilityRole="button" style={tapArea} onPress={() => router.push('/client/categories')}><Text style={[text.small, { color: colors.vertDark }]}>{tr('Tout voir')}</Text></Pressable>
        </View>
        <View style={styles.catGrid}>
          {cats.map((c) => (
            <Pressable accessibilityRole="button"
              key={c.key}
              style={[styles.cat, !isPhone && styles.catWide]}
              onPress={() => router.push({ pathname: '/client/new-request', params: { category: c.key } })}
            >
              <View style={[styles.catIcon, shadow.sm]}>
                <CategoryIcon category={c.key} size={22} />
              </View>
              <Text style={[text.caption, { color: colors.encre, textAlign: 'center', fontSize: 12, lineHeight: 16 }]} numberOfLines={1}>{c.label}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" style={[styles.cat, !isPhone && styles.catWide]} onPress={() => router.push('/client/categories')}>
            <View style={[styles.catIcon, shadow.sm]}>
              <MoreHorizontal size={22} color={colors.vert} />
            </View>
            <Text style={[text.caption, { color: colors.encre, fontSize: 12, lineHeight: 16 }]}>{tr('Plus')}</Text>
          </Pressable>
        </View>

        {/* CTA banner */}
        <Pressable accessibilityRole="button" style={[styles.bannerWrap, shadow.glow]} onPress={() => router.push('/client/new-request')}>
          <LinearGradient colors={gradients.mint} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
            <View style={{ flex: 1 }}>
              <Text style={[text.h3, { color: colors.white }]}>{tr('Un besoin précis ?')}</Text>
              <Text style={[text.small, { color: 'rgba(255,255,255,0.85)', marginTop: 2 }]}>
                {tr('Publiez-le, recevez des offres en minutes.')}</Text>
            </View>
            <View style={styles.bannerBtn}>
              <Plus size={16} color={colors.vert} />
              <Text style={[text.small, { color: colors.vertDark, fontWeight: '600' }]}>{tr('Demander')}</Text>
            </View>
          </LinearGradient>
        </Pressable>

        {/* Nearby providers */}
        <View style={styles.sectionHead}>
          <Text style={[text.h3, { color: colors.encre }]}>{tr('Prestataires proches')}</Text>
          <Pressable accessibilityRole="button" style={tapArea} onPress={() => router.push('/client/map')}>
            <Text style={[text.small, { color: colors.vertDark }]}>{tr('Carte →')}</Text>
          </Pressable>
        </View>
        <Grid>
          {providers.filter(p => p.online).map((p) => (
            <ProviderCard
              key={p.id}
              provider={p}
              subtitle={CATEGORIES.find(c => c.key === p.category)?.label}
              onPress={() => router.push({ pathname: '/shared/provider-profile', params: { id: p.id } })}
            />
          ))}
        </Grid>
        {loadingProviders ? <ActivityIndicator color={colors.vert} style={{ marginVertical: spacing.xl }} /> : providers.filter(p => p.online).length === 0 && (
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.xl }]}>
            {tr('Aucun prestataire disponible en ce moment.')}</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.lg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  headerLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  location: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 },
  bell: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  switchPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    height: 44, borderRadius: radii.pill, backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
  },
  bellBadge: { position: 'absolute', top: 8, right: 8, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.terre, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.white, borderRadius: radii.xl, paddingHorizontal: spacing.lg, height: 52 },
  jobBannerWrap: { borderRadius: radii.lg, overflow: 'hidden' },
  jobBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
  jobDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.vert },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.md, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  reqIcon: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  offersPill: { backgroundColor: colors.surface, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  offersPillActive: { backgroundColor: colors.vertDark },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cat: { alignItems: 'center', gap: spacing.xs, width: '22%' },
  catWide: { width: undefined, flex: 1 },
  catIcon: { width: 56, height: 56, borderRadius: radii.xl, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  bannerWrap: { borderRadius: radii.xl, overflow: 'hidden' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  bannerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.white, paddingHorizontal: spacing.lg, height: 40, borderRadius: radii.pill, justifyContent: 'center' },
});
