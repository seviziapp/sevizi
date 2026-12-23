// Sèvi Go — the signed-in user's profile: account, business details, plan,
// language, legal links, account deletion and sign out.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Image, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ArrowLeftRight, Building2, ChevronRight, CreditCard, FileText, Globe, LifeBuoy, LogOut, Mail, MapPin, Pencil, Phone, Shield, Trash2, Wallet } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import { supabase } from '../../src/lib/supabase';
import { fetchSevigoAccount, fetchSevigoBusinessProfile, fetchSevigoUsage, SevigoAccount } from '../../src/lib/sevigo/api';
import { planById } from '../../src/lib/sevigo/types';
import type { SevigoBusinessProfile, SevigoUsage } from '../../src/lib/sevigo/types';
import { SUPPORT_EMAIL, isSevigoBrand } from '../../src/lib/brand';
import { reportError } from '../../src/lib/reportError';

import { tr } from '../../src/i18n';
export default function SevigoProfile() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [account, setAccount] = useState<SevigoAccount | null>(null);
  const [biz, setBiz] = useState<SevigoBusinessProfile | null>(null);
  const [usage, setUsage] = useState<SevigoUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    Promise.all([fetchSevigoAccount(), fetchSevigoBusinessProfile(), fetchSevigoUsage()])
      .then(([a, b, u]) => { setAccount(a); setBiz(b); setUsage(u); })
      .catch(e => { reportError(e); setFailed(true); })
      .finally(() => setLoading(false));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function logout() {
    setSigningOut(true);
    // Without a connection the server call fails: still end the session on this device.
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: 'local' });
    router.replace('/');
  }

  const plan = planById(usage?.planId ?? 'payg');
  const displayName = account?.name || account?.email || tr('Mon compte');

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Mon profil')}</Text>

        {loading ? (
          <ActivityIndicator color={colors.vert} style={{ marginVertical: spacing.xl }} />
        ) : failed ? (
          <Pressable accessibilityRole="button" style={styles.errorBox} onPress={load}>
            <Text style={[text.small, { color: colors.terreDark, flex: 1 }]}>{tr('Impossible de charger votre profil. Touchez pour réessayer.')}</Text>
          </Pressable>
        ) : (
          <>
            {/* Account */}
            <View style={[styles.card, shadow.card, styles.accountRow]}>
              <View style={styles.avatar}>
                <Text style={[text.h3, { color: colors.white }]}>{displayName[0]?.toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{displayName}</Text>
                {!!account?.email && account.email !== displayName && (
                  <Text style={[text.small, { color: colors.textMuted }]} numberOfLines={1}>{account.email}</Text>
                )}
                {!!account?.phone && <Text style={[text.small, { color: colors.textMuted }]}>{account.phone}</Text>}
              </View>
            </View>

            {/* Business */}
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('MON ENTREPRISE')}</Text>
            <View style={[styles.card, shadow.card, { gap: spacing.sm }]}>
              {biz ? (
                <>
                  <View style={styles.bizHead}>
                    {biz.logoUrl
                      ? <Image source={{ uri: biz.logoUrl }} style={styles.logo} resizeMode="contain" />
                      : <View style={[styles.logo, styles.logoEmpty]}><Building2 size={20} color={colors.textMuted} /></View>}
                    <Text style={[text.bodyMd, { color: colors.encre, flex: 1 }]}>{biz.businessName}</Text>
                  </View>
                  {!!biz.contactEmail && <InfoLine icon={<Mail size={14} color={colors.textMuted} />} value={biz.contactEmail} />}
                  {!!biz.contactPhone && <InfoLine icon={<Phone size={14} color={colors.textMuted} />} value={biz.contactPhone} />}
                  {!!biz.address && <InfoLine icon={<MapPin size={14} color={colors.textMuted} />} value={biz.address} />}
                </>
              ) : (
                <Text style={[text.small, { color: colors.textMuted }]}>
                  {tr('Ajoutez le nom et le logo de votre entreprise : ils apparaîtront sur vos factures.')}</Text>
              )}
              <Pressable accessibilityRole="button" style={styles.editBtn} onPress={() => router.push('/sevigo/business-profile')}>
                <Pencil size={14} color={colors.vert} />
                <Text style={[text.small, { color: colors.vertDark }]}>{biz ? tr('Modifier') : tr('Compléter mon profil')}</Text>
              </Pressable>
            </View>

            {/* Plan & wallet */}
            <View style={[styles.list, shadow.card]}>
              <Row icon={<CreditCard size={18} color={colors.encre} />} label={tr('Formule')} value={plan.label} onPress={() => router.push('/sevigo/plan')} />
              <Row icon={<Wallet size={18} color={colors.encre} />} label={tr('Portefeuille')} onPress={() => router.push('/sevigo/wallet')} divider />
            </View>
          </>
        )}

        {!isSevigoBrand() && (
          <View style={[styles.list, shadow.card]}>
            <Row icon={<ArrowLeftRight size={18} color={colors.encre} />} label={tr('Retour à Sèvizi')} onPress={() => router.navigate('/' as any)} />
          </View>
        )}

        {/* Always reachable, even when the profile could not load */}
        <View style={[styles.list, shadow.card]}>
          <View style={styles.row}>
            <Globe size={18} color={colors.encre} />
            <Text style={[text.body, { color: colors.encre, flex: 1 }]}>{tr('Langue')}</Text>
            <View><LanguageSwitch compact /></View>
          </View>
          <Row icon={<LifeBuoy size={18} color={colors.encre} />} label={tr('Aide')} value={SUPPORT_EMAIL} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(reportError)} divider />
          <Row icon={<Shield size={18} color={colors.encre} />} label={tr('Confidentialité')} onPress={() => router.push('/legal/privacy' as any)} divider />
          <Row icon={<FileText size={18} color={colors.encre} />} label={tr('Conditions')} onPress={() => router.push('/legal/terms' as any)} divider />
          <Row icon={<Trash2 size={18} color={colors.terre} />} label={tr('Supprimer mon compte')} danger onPress={() => router.push('/legal/delete-account' as any)} divider />
        </View>

        <Pressable accessibilityRole="button" style={styles.logout} onPress={logout} disabled={signingOut}>
          {signingOut ? <ActivityIndicator color={colors.terre} /> : <LogOut size={18} color={colors.terre} />}
          <Text style={[text.bodyMd, { color: colors.terreDark }]}>{tr('Se déconnecter')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoLine({ icon, value }: { icon: React.ReactNode; value: string }) {
  return (
    <View style={styles.infoLine}>
      {icon}
      <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{value}</Text>
    </View>
  );
}

function Row({ icon, label, value, onPress, divider, danger }: { icon: React.ReactNode; label: string; value?: string; onPress: () => void; divider?: boolean; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" style={[styles.row, divider && styles.rowDivider]} onPress={onPress}>
      {icon}
      <Text style={[text.body, { color: danger ? colors.terreDark : colors.encre, flex: 1 }]}>{label}</Text>
      {!!value && <Text style={[text.small, { color: colors.textMuted, flexShrink: 1 }]} numberOfLines={1}>{value}</Text>}
      <ChevronRight size={16} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl },
  card: { backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 48, height: 48, borderRadius: radii.md, backgroundColor: colors.vert, alignItems: 'center', justifyContent: 'center' },
  bizHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: { width: 44, height: 44, borderRadius: radii.md },
  logoEmpty: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  infoLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 40 },
  list: { backgroundColor: colors.white, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, minHeight: 52 },
  rowDivider: { borderTopWidth: 1, borderTopColor: 'rgba(6,41,31,0.05)' },
  errorBox: { flexDirection: 'row', backgroundColor: '#FBE9E3', borderRadius: radii.md, padding: spacing.md },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 52, borderRadius: radii.md, borderWidth: 1, borderColor: colors.terre, marginTop: spacing.sm },
});
