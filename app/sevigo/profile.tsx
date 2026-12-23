// Sèvi Go — on a phone, the "Menu" tab: everything that isn't in the tab bar.
// On wider screens those pages are in the side navigation, so this is only the
// account: business details, language, help, legal, sign out.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Image, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ArrowLeftRight, BarChart3, ChevronRight, CreditCard, FileText, Globe, LifeBuoy, Lock, LogOut, Package, Pencil, Receipt, Shield, Store, Trash2, Wallet } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { LanguageSwitch } from '../../src/components/LanguageSwitch';
import { Initial, LoadError, ScreenHeader, s, type } from '../../src/components/sevigo/kit';
import { supabase } from '../../src/lib/supabase';
import { fetchSevigoAccount, fetchSevigoBusinessProfile, fetchSevigoUsage, SevigoAccount } from '../../src/lib/sevigo/api';
import { planById } from '../../src/lib/sevigo/types';
import type { SevigoBusinessProfile, SevigoUsage } from '../../src/lib/sevigo/types';
import { SUPPORT_EMAIL, isSevigoBrand } from '../../src/lib/brand';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

export default function SevigoProfile() {
  const { inset, isPhone } = useLayout('form');
  const router = useRouter();
  const [account, setAccount] = useState<SevigoAccount | null>(null);
  const [biz, setBiz] = useState<SevigoBusinessProfile | null>(null);
  const [usage, setUsage] = useState<SevigoUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const load = useCallback(() => {
    Promise.all([fetchSevigoAccount(), fetchSevigoBusinessProfile(), fetchSevigoUsage()])
      .then(([a, b, u]) => { setAccount(a); setBiz(b); setUsage(u); setFailed(false); })
      .catch(e => { reportError(e); setFailed(true); })
      .finally(() => setLoading(false));
  }, []);
  useFocusEffect(load);

  async function logout() {
    setSigningOut(true);
    // Without a connection the server call fails: still end the session on this device.
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: 'local' });
    router.replace('/');
  }

  const plan = usage ? planById(usage.planId) : null;
  const go = (route: string) => () => router.push(route as any);
  const who = [account?.name, account?.email].filter(Boolean).join(' · ');

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={isPhone ? tr('Menu') : tr('Profil')} kind="form" />
      <ScrollView contentContainerStyle={[s.scroll, inset]}>
        {failed && <LoadError onRetry={load} />}
        {loading ? <ActivityIndicator color={colors.vert} style={{ marginVertical: spacing.lg }} /> : !failed && (
          <Pressable accessibilityRole="button" style={({ pressed }) => [s.card, styles.business, pressed && { backgroundColor: colors.surface }]} onPress={go('/sevigo/business-profile')}>
            {biz?.logoUrl
              ? <Image source={{ uri: biz.logoUrl }} style={styles.logo} resizeMode="contain" />
              : <Initial name={biz?.businessName ?? account?.name ?? '?'} size={52} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={type.section} numberOfLines={1}>{biz?.businessName ?? tr('Mon entreprise')}</Text>
              {!isPhone && !!(biz?.contactPhone || biz?.address) && <Text style={type.meta} numberOfLines={1}>{[biz?.contactPhone, biz?.address].filter(Boolean).join(' · ')}</Text>}
              {!!who && <Text style={type.meta} numberOfLines={1}>{who}</Text>}
            </View>
            <Pencil size={16} color={colors.vertDark} />
            <Text style={[type.field, { color: colors.vertDark }]}>{tr('Modifier')}</Text>
          </Pressable>
        )}

        {isPhone && (
          <>
            <Group>
              {plan && !plan.hasPos && <Row icon={Store} label={tr('Caisse')} locked onPress={go('/sevigo/pos')} />}
              <Row icon={Package} label={tr('Produits & stock')} locked={plan ? !plan.hasPos : false} onPress={go('/sevigo/products')} />
              <Row icon={Receipt} label={tr('Ventes')} locked={plan ? !plan.hasPos : false} onPress={go('/sevigo/sales')} />
            </Group>
            <Group>
              <Row icon={BarChart3} label={tr('Rapports')} locked={plan ? !plan.hasReports : false} onPress={go('/sevigo/reports')} />
              <Row icon={Wallet} label={tr('Portefeuille')} onPress={go('/sevigo/wallet')} />
              <Row icon={CreditCard} label={tr('Formule')} value={plan?.label} onPress={go('/sevigo/plan')} />
            </Group>
          </>
        )}

        {/* Always reachable, even when the profile could not load */}
        <Group>
          <View style={styles.row}>
            <Globe size={20} color={colors.vertDark} />
            <Text style={[text.body, { color: colors.encre, flex: 1 }]}>{tr('Langue')}</Text>
            <View><LanguageSwitch compact /></View>
          </View>
          <Row icon={LifeBuoy} label={tr('Aide')} value={SUPPORT_EMAIL} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(reportError)} />
          {!isSevigoBrand() && <Row icon={ArrowLeftRight} label={tr('Retour à Sèvizi')} onPress={() => router.navigate('/' as any)} />}
        </Group>
        <Group>
          <Row icon={Shield} label={tr('Confidentialité')} onPress={go('/legal/privacy')} />
          <Row icon={FileText} label={tr('Conditions')} onPress={go('/legal/terms')} />
          <Row icon={Trash2} label={tr('Supprimer mon compte')} danger onPress={go('/legal/delete-account')} />
        </Group>

        <Pressable accessibilityRole="button" style={({ pressed }) => [styles.logout, pressed && { backgroundColor: colors.surface }]} onPress={logout} disabled={signingOut}>
          {signingOut ? <ActivityIndicator color={colors.encre} /> : <LogOut size={18} color={colors.encre} />}
          <Text style={[text.bodyMd, { color: colors.encre }]}>{tr('Se déconnecter')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const Group = ({ children }: { children: React.ReactNode }) => (
  <View style={styles.group}>
    {React.Children.toArray(children).map((child, i) => <View key={i} style={i > 0 && styles.divider}>{child}</View>)}
  </View>
);

function Row({ icon: Icon, label, value, onPress, danger, locked }: {
  icon: LucideIcon; label: string; value?: string; onPress: () => void; danger?: boolean;
  /** Not in the current plan: the page itself says which one includes it. */
  locked?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]} onPress={onPress}>
      <Icon size={20} color={danger ? colors.terreDark : colors.vertDark} />
      <Text style={[text.body, { color: danger ? colors.terreDark : colors.encre, flex: 1 }]}>{label}</Text>
      {!!value && <Text style={[type.meta, { flexShrink: 1 }]} numberOfLines={1}>{value}</Text>}
      {locked && <Lock size={16} color={colors.textMuted} aria-label={tr('Non inclus dans votre formule')} />}
      <ChevronRight size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  business: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logo: { width: 52, height: 52, borderRadius: radii.md, marginRight: spacing.xs },
  group: { backgroundColor: colors.white, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, minHeight: 54 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 52, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
});
