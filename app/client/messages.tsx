import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MessageCircle } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { fetchThreads } from '../../src/lib/api';
import { ThreadView } from '../../src/components/ThreadView';
import { reportError } from '../../src/lib/reportError';

import { tr, locale } from '../../src/i18n';
type Thread = {
  id: string;
  name: string;
  lastMsg: string;
  time: string;
  unread: number;
  online: boolean;
  status: string | null;
};

export default function Messages() {
  const { isPhone } = useLayout();
  const router = useRouter();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    fetchThreads()
      .then((data: any[]) => {
        setThreads(data.map(t => ({
          id: t.id,
          name: t.providerName ?? 'Prestataire',
          lastMsg: t.lastMessage ?? '',
          time: t.lastMessageAt ? new Date(t.lastMessageAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '',
          unread: t.unreadCount ?? 0,
          online: false,
          status: null,
        })));
      })
      .catch(reportError)
      .finally(() => setLoading(false));
  }, []);

  // With room for both, the latest conversation is already open.
  const open = isPhone ? undefined : threads.find(t => t.id === openId) ?? threads[0];
  const totalUnread = threads.reduce((s, t) => s + t.unread, 0);

  return (
    <View style={styles.panes}>
    <SafeAreaView style={open ? styles.listPane : styles.safe} edges={['top']}>
      <View style={[styles.header, !isPhone && styles.paneInset]}>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Messages')}</Text>
        {totalUnread > 0 && (
          <View style={styles.totalBadge}>
            <Text style={[text.label, { color: colors.white }]}>{totalUnread}</Text>
          </View>
        )}
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, !isPhone && styles.paneInset]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <ActivityIndicator color={colors.vert} style={{ marginTop: 40 }} />
        ) : threads.length === 0 ? (
          <View style={styles.empty}>
            <MessageCircle size={48} color={colors.border} />
            <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
              {tr("Aucune conversation pour l'instant.")}{'\n'}{tr('Acceptez une offre pour commencer à échanger.')}</Text>
          </View>
        ) : (
          threads.map(t => (
            <Pressable accessibilityRole="button"
              key={t.id}
              style={[styles.row, isPhone ? shadow.card : styles.rowFlat, open?.id === t.id && styles.rowOpen]}
              aria-current={open?.id === t.id || undefined}
              onPress={() => (isPhone ? router.push({ pathname: '/shared/thread', params: { requestId: t.id, otherName: t.name } }) : setOpenId(t.id))}
            >
              <View style={styles.avatarWrap}>
                <View style={styles.avatar}>
                  <Text style={[text.h3, { color: colors.vertDark }]}>{t.name?.[0]?.toUpperCase() ?? '?'}</Text>
                </View>
                {t.online && <View style={styles.onlineDot} />}
              </View>

              <View style={{ flex: 1, gap: 3 }}>
                <View style={styles.topRow}>
                  <Text style={[text.bodyMd, { color: colors.encre, flexShrink: 1 }]} numberOfLines={1}>{t.name}</Text>
                  <Text style={[text.label, { color: colors.textMuted }]}>{t.time}</Text>
                </View>
                <Text
                  style={[text.small, { color: t.unread > 0 ? colors.encre : colors.textMuted }]}
                  numberOfLines={1}
                >
                  {t.lastMsg || tr('Aucun message pour le moment')}
                </Text>
              </View>

              {t.unread > 0 && (
                <View style={styles.unreadBadge}>
                  <Text style={[text.label, { color: colors.white, fontSize: 11, lineHeight: 15 }]}>{t.unread}</Text>
                </View>
              )}
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
    {open && (
      <View style={styles.threadPane}><ThreadView key={open.id} requestId={open.id} otherName={open.name} /></View>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  panes: { flex: 1, flexDirection: 'row', backgroundColor: colors.creme },
  safe: { flex: 1, backgroundColor: colors.creme },
  listPane: { width: '36%', minWidth: 260, maxWidth: 380, flexGrow: 1, backgroundColor: colors.white, borderRightWidth: 1, borderRightColor: colors.border },
  threadPane: { flex: 1, minWidth: 0 },
  paneInset: { paddingHorizontal: spacing.md },
  rowFlat: { borderColor: 'transparent' },
  rowOpen: { backgroundColor: colors.surface, borderColor: colors.vertSoft },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.md },
  totalBadge: { backgroundColor: colors.terre, borderRadius: radii.pill, minWidth: 22, height: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  scroll: { padding: spacing.xl, paddingTop: 0, gap: spacing.sm, paddingBottom: spacing.xxxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  avatarWrap: { position: 'relative' },
  avatar: { width: 52, height: 52, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.vertSoft, alignItems: 'center', justifyContent: 'center' },
  onlineDot: { position: 'absolute', bottom: 2, right: 2, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.vert, borderWidth: 2, borderColor: colors.white },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  unreadBadge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.vertDark, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  empty: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxxl * 2 },
});
