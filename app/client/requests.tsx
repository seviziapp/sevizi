import { agoText } from '../../src/lib/format';
import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ArrowLeft, ChevronRight, Inbox, Plus } from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { fetchMyRequestsWithOffers } from '../../src/lib/api';
import { CATEGORIES, type ServiceRequest } from '../../src/lib/types';

import { tr } from '../../src/i18n';
type Req = ServiceRequest & { offersCount: number };

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ouverte:  { get label() { return tr('Ouverte'); },     color: colors.vertDark },
  en_cours: { get label() { return tr('En cours'); },    color: colors.soleilDark },
  terminee: { get label() { return tr('Terminée'); },    color: colors.textMuted },
  annulee:  { get label() { return tr('Annulée'); },     color: colors.terreDark },
};


export default function MyRequests() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [requests, setRequests] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { setRequests(await fetchMyRequestsWithOffers()); } catch {} finally { setLoading(false); }
  }, []);

  // refresh every time the screen comes into focus (e.g. after posting a request)
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.back, shadow.sm]} onPress={() => router.replace('/client/home')}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Mes demandes')}</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
      ) : requests.length === 0 ? (
        <View style={[styles.empty, inset]}>
          <Inbox size={48} color={colors.border} />
          <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
            {tr("Vous n'avez pas encore publié de demande.")}</Text>
          <Pressable accessibilityRole="button" style={styles.cta} onPress={() => router.push('/client/new-request')}>
            <Plus size={18} color={colors.white} />
            <Text style={[text.bodyMd, { color: colors.white }]}>{tr('Nouvelle demande')}</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.scroll, inset]}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.vert} />}
        >
          <Grid>{requests.map(r => {
            const cat = CATEGORIES.find(c => c.key === r.category);
            const st = STATUS_LABEL[r.status] ?? STATUS_LABEL.ouverte;
            return (
              <Pressable accessibilityRole="button"
                key={r.id}
                style={styles.card}
                onPress={() => r.status === 'ouverte'
                  ? router.push({ pathname: '/client/offers', params: { requestId: r.id } })
                  : router.push('/client/job-status')}
              >
                <View style={styles.catIcon}><CategoryIcon category={r.category} size={20} /></View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{r.description}</Text>
                  <Text style={[text.label, { color: colors.textMuted }]}>
                    {cat?.label} · {agoText(r.createdAt)}
                  </Text>
                  <View style={styles.badges}>
                    <View style={[styles.statusBadge, { borderColor: st.color }]}>
                      <Text style={[text.label, { color: st.color }]}>{st.label.toUpperCase()}</Text>
                    </View>
                    {r.status === 'ouverte' && (
                      <View style={[styles.offersBadge, r.offersCount > 0 && styles.offersBadgeActive]}>
                        <Text style={[text.label, { color: r.offersCount > 0 ? colors.white : colors.textMuted }]}>
                          {r.offersCount} {tr('offre')}{r.offersCount > 1 ? 's' : ''}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
                <ChevronRight size={18} color={colors.textMuted} />
              </Pressable>
            );
          })}</Grid>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxl },
  cta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.vertDark, paddingHorizontal: spacing.xl, height: 48, borderRadius: radii.md },
  scroll: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', ...shadow.sm },
  catIcon: { width: 48, height: 48, borderRadius: radii.lg, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  badges: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
  statusBadge: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  offersBadge: { backgroundColor: colors.surface, borderRadius: radii.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  offersBadgeActive: { backgroundColor: colors.vertDark },
});
