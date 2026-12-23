import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Toggle } from '../../src/components/Toggle';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Bell, TrendingUp, Star, Briefcase, Zap, ChevronRight, Crown, ArrowLeftRight } from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { colors, text, radii, spacing, shadow, tapArea } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Logo } from '../../src/components/Logo';
import { fetchProviderStats, fetchNearbyRequests, toggleOnline, fetchMyProviderProfile, fetchCurrentJob, fetchNotifications, resolveMyLocation, LOME, fetchClientAccessStatus, formatOpeningDate } from '../../src/lib/api';
import type { ProviderStats, ServiceRequest, GeoPoint } from '../../src/lib/types';
import { CATEGORIES } from '../../src/lib/types';
import { COMMISSION_RATE, COMMISSION_RATE_PRO, isCommissionFreePeriod } from '../../src/lib/pricing';
import { timeAgo } from '../../src/lib/format';
import { reportError } from '../../src/lib/reportError';

import { tr, locale } from '../../src/i18n';
export default function ProviderDashboard() {
  const { inset, isPhone } = useLayout('list');
  const router = useRouter();
  const [stats, setStats] = useState<ProviderStats | null>(null);
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [online, setOnline] = useState(true);
  const [providerName, setProviderName] = useState('');
  const [isPro, setIsPro] = useState(false);
  const [activeJob, setActiveJob] = useState<any>(null);
  const [unread, setUnread] = useState(0);
  // Resolved once (GPS -> saved address -> Lomé) and reused by the polling
  // refresh below, so we don't re-request location permission every 20s.
  const centerRef = useRef<GeoPoint>(LOME);

  const refreshLive = useCallback(() => {
    fetchNearbyRequests(undefined, centerRef.current).then(r => setRequests(r.slice(0, 3))).catch(reportError);
    fetchCurrentJob().then(setActiveJob).catch(reportError);
    fetchNotifications().then(ns => setUnread(ns.filter(n => !n.read).length)).catch(reportError);
  }, []);

  useEffect(() => {
    fetchProviderStats().then(setStats).catch(reportError);
    fetchMyProviderProfile().then(p => { if (p) { setProviderName(p.name); setOnline(p.online); setIsPro(p.tier === 'pro'); } }).catch(reportError);
    resolveMyLocation().then(pt => { centerRef.current = pt; }).catch(reportError).finally(refreshLive);
    const t = setInterval(refreshLive, 20000);
    return () => clearInterval(t);
  }, [refreshLive]);

  // Concrete, current-numbers tease: what Pro's lower commission would have
  // saved on this month's earnings so far. Zero during the no-commission
  // promo — there's nothing to save when nobody's being charged.
  // Providers-first launch: while clients are closed, tell providers when they arrive.
  // Accounts without client access also lose the "Mode client" shortcut (nothing to do there yet).
  const [clientsOpen, setClientsOpen] = useState(true);
  const [hasClientAccess, setHasClientAccess] = useState(true);
  const [opensAt, setOpensAt] = useState<string | null>(null);
  useEffect(() => {
    fetchClientAccessStatus().then(s => { setClientsOpen(s.open); setHasClientAccess(s.hasAccess); setOpensAt(s.opensAt); }).catch(reportError);
  }, []);
  const clientsClosed = !clientsOpen && !hasClientAccess;

  const monthlySavings = stats && !isCommissionFreePeriod()
    ? Math.round(stats.earnings * (COMMISSION_RATE - COMMISSION_RATE_PRO)) : 0;

  useFocusEffect(useCallback(() => { refreshLive(); }, [refreshLive]));

  async function handleToggle(v: boolean) {
    setOnline(v);
    await toggleOnline(v).catch(reportError);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.logoRow}>
            {isPhone && clientsClosed && <Logo size={36} />}
            <View style={{ flexShrink: 1 }}>
              <Text style={[text.small, { color: colors.textMuted }]}>{tr('Bienvenue,')}</Text>
              <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{providerName || tr('Mon tableau de bord')}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            {!clientsClosed && (
              <Pressable accessibilityRole="button" style={styles.switchPill} onPress={() => router.push('/client/home' as any)}>
                <ArrowLeftRight size={14} color={colors.vert} />
                <Text style={[text.small, { color: colors.vertDark }]}>{tr('Mode client')}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={unread > 0 ? tr('Notifications : {n} non lues', { n: unread }) : tr('Notifications')} style={styles.bell} onPress={() => router.push('/provider/notifications' as any)}>
              <Bell size={20} color={colors.encre} />
              {unread > 0 && (
                <View style={styles.badge}>
                  <Text style={[text.label, { color: colors.white, fontSize: 11, lineHeight: 15 }]}>{unread}</Text>
                </View>
              )}
            </Pressable>
          </View>
        </View>

        {!clientsOpen && (
          <View style={styles.launchBanner}>
            <Text style={[text.bodyMd, { color: colors.vertDark }]}>{tr('Les clients arrivent le')} {formatOpeningDate(opensAt)}</Text>
            <Text style={[text.small, { color: colors.vertDark }]}>
              {tr("Complétez votre profil, ajoutez vos services et vos photos : vous serez prêt à recevoir vos premières demandes dès l'ouverture.")}</Text>
          </View>
        )}

        {/* Online toggle */}
        <View style={[styles.toggleCard, online ? styles.toggleOnline : styles.toggleOffline]}>
          <View style={{ flex: 1 }}>
            <Text style={[text.h3, { color: online ? colors.encre : colors.textMuted }]}>
              {online ? tr('Disponible') : tr('Hors ligne')}
            </Text>
            <Text style={[text.small, { color: online ? colors.vertDark : colors.textMuted }]}>
              {online ? tr('Vous recevez des demandes à proximité') : tr('Activez pour recevoir des demandes')}
            </Text>
          </View>
          <Toggle label={tr('Disponible')} value={online} onChange={handleToggle} />
        </View>

        {/* Stats grid */}
        {stats && (
          <View style={styles.statsGrid}>
            <StatCard icon={<Briefcase size={20} color={colors.vert} />} value={String(stats.openRequests)} label={tr('Demandes ouvertes')} />
            <StatCard icon={<Zap size={20} color={colors.soleil} />} value={String(stats.sentOffers)} label={tr('Offres envoyées')} />
            <StatCard icon={<Star size={20} color={colors.soleil} />} value={stats.rating.toFixed(1)} label={tr('Note moyenne')} />
            <StatCard icon={<TrendingUp size={20} color={colors.vert} />} value={`${stats.responseRate}%`} label={tr('Taux de réponse')} />
          </View>
        )}

        {/* Earnings banner */}
        {stats && (
          <View style={styles.earningsBanner}>
            <View>
              <Text style={[text.small, { color: colors.textMutedDark }]}>{tr('Revenus ce mois')}</Text>
              <Text style={[text.data, { color: colors.creme, fontSize: 24, lineHeight: 29, marginTop: 2 }]}>
                {stats.earnings.toLocaleString(locale())} {tr('F')}</Text>
            </View>
            <Pressable accessibilityRole="button" style={[styles.walletBtn, tapArea]} onPress={() => router.push('/provider/earnings')}>
              <Text style={[text.small, { color: colors.vert }]}>{tr('Voir le détail')}</Text>
              <ChevronRight size={16} color={colors.vert} />
            </Pressable>
          </View>
        )}

        {/* Upgrade tease — only for free-tier providers, with a concrete
            savings number so it's not just a generic ad. */}
        {!isPro && stats && (
          <Pressable accessibilityRole="button" style={styles.upsellBanner} onPress={() => router.push('/provider/upgrade')}>
            <View style={styles.upsellIcon}>
              <Crown size={20} color={colors.encre} fill={colors.soleil} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[text.bodyMd, { color: colors.encre }]}>{tr('Passez à Sèvizi Pro')}</Text>
              <Text style={[text.small, { color: colors.textMuted }]}>
                {monthlySavings > 0 ? tr('Vous auriez gardé {v0} F de plus ce mois-ci avec la commission réduite.', { v0: monthlySavings.toLocaleString(locale()) }) : tr('Commission réduite, placement prioritaire et badge vérifié.')}
              </Text>
            </View>
            <ChevronRight size={18} color={colors.textMuted} />
          </Pressable>
        )}

        {/* Active job banner — only shown when there's an active job */}
        {activeJob && (
          <Pressable accessibilityRole="button" style={styles.activeJobBanner} onPress={() => router.push('/provider/active-job')}>
            <View style={styles.activeJobDot} />
            <View style={{ flex: 1 }}>
              <Text style={[text.bodyMd, { color: colors.creme }]}>{tr('Mission en cours')}</Text>
              <Text style={[text.small, { color: colors.textMutedDark }]}>
                {activeJob.clientName || tr('Client')} · {activeJob.status === 'en_route' ? tr('En route') : activeJob.status === 'arrive' ? tr('Arrivé') : tr('En cours')}
              </Text>
            </View>
            <Text style={[text.small, { color: colors.vert }]}>{tr('Gérer →')}</Text>
          </Pressable>
        )}

        {/* Nearby requests */}
        <View style={styles.sectionHead}>
          <Text style={[text.h3, { color: colors.encre }]}>{tr('Demandes proches')}</Text>
          <Pressable accessibilityRole="button" style={tapArea} onPress={() => router.push('/provider/requests')}>
            <Text style={[text.small, { color: colors.vertDark }]}>{tr('Tout voir')}</Text>
          </Pressable>
        </View>
        <Grid>
          {requests.map(r => (
            <RequestRow key={r.id} req={r} onPress={() => router.push({ pathname: '/provider/send-offer', params: { requestId: r.id } })} />
          ))}
        </Grid>
        {requests.length === 0 && (
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.xl }]}>{tr("Aucune demande dans votre zone pour l'instant.")}</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <View style={[styles.statCard, shadow.card]}>
      <View style={styles.statIcon}>{icon}</View>
      <Text style={[text.data, { color: colors.encre, fontSize: 22, lineHeight: 26, marginTop: spacing.sm }]}>{value}</Text>
      <Text style={[text.label, { color: colors.textMuted, marginTop: 2 }]}>{label.toUpperCase()}</Text>
    </View>
  );
}

function RequestRow({ req, onPress }: { req: ServiceRequest; onPress: () => void }) {
  const cat = CATEGORIES.find(c => c.key === req.category);
  const ago = timeAgo(req.createdAt);
  return (
    <Pressable accessibilityRole="button" style={[styles.reqRow, shadow.card]} onPress={onPress}>
      <View style={styles.catEmoji}>
        <CategoryIcon category={req.category} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.reqTop}>
          <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{req.description}</Text>
          {req.urgent && (
            <View style={styles.urgentTag}><Text style={[text.label, { color: colors.terreDark }]}>{tr('URGENT')}</Text></View>
          )}
        </View>
        <Text style={[text.small, { color: colors.textMuted }]}>{req.locationLabel} · {ago}</Text>
      </View>
      <ChevronRight size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  launchBanner: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, gap: 2, marginBottom: spacing.md },
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.lg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  logoRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bell: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  switchPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    height: 44, borderRadius: radii.pill, backgroundColor: colors.white,
    borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md,
  },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, backgroundColor: colors.terre, alignItems: 'center', justifyContent: 'center' },
  toggleCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderRadius: radii.lg, borderWidth: 1 },
  toggleOnline: { borderColor: colors.vert, backgroundColor: '#F2FBF6' },
  toggleOffline: { borderColor: colors.border, backgroundColor: colors.white },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  statCard: { flex: 1, minWidth: 140, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  statIcon: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  earningsBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.encre, borderRadius: radii.lg, padding: spacing.lg },
  walletBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  upsellBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: '#FCEFC7', borderRadius: radii.lg, padding: spacing.lg },
  upsellIcon: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  activeJobBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.encre, borderRadius: radii.lg, padding: spacing.md },
  activeJobDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.vert },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  catEmoji: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  reqTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  urgentTag: { backgroundColor: '#F8E2DA', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.sm },
});
