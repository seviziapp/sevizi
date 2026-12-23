import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Search, Wrench, Check, ArrowRight, CalendarClock } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Logo } from '../../src/components/Logo';
import { Button } from '../../src/components/Button';
import { supabase } from '../../src/lib/supabase';
import { fetchClientAccessStatus, formatOpeningDate, ClientAccessStatus } from '../../src/lib/api';

import { tr } from '../../src/i18n';
type Role = 'client' | 'prestataire';

export default function RoleScreen() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [role, setRole] = useState<Role>('client');
  const [loading, setLoading] = useState(false);
  const [access, setAccess] = useState<ClientAccessStatus | null>(null);
  // Providers-first launch: until clients open, a new person can only join as a provider.
  const clientsClosed = !!access && !access.open && !access.hasAccess;

  useEffect(() => {
    fetchClientAccessStatus().then(s => {
      setAccess(s);
      if (!s.open && !s.hasAccess) setRole('prestataire');
    });
  }, []);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.container, inset]}>
        <Logo size={56} />

        <View style={{ marginTop: spacing.xxl }}>
          <Text style={[text.h1, { color: colors.encre }]}>{tr('Bienvenue sur')}{'\n'}{tr('Sèvizi')}</Text>
          <Text style={[text.body, { color: colors.textMuted, marginTop: spacing.sm }]}>
            {tr('Pour commencer, dites-nous ce que vous venez faire.')}</Text>
        </View>

        {clientsClosed && (
          <View style={styles.notice}>
            <CalendarClock size={18} color={colors.vert} />
            <Text style={[text.small, { color: colors.vertDark, flex: 1 }]}>
              {tr('Sèvizi ouvre aux clients le')} {formatOpeningDate(access?.opensAt ?? null)}{tr(". Les prestataires peuvent s'inscrire dès maintenant.")}</Text>
          </View>
        )}

        <View style={{ gap: spacing.md, marginTop: spacing.xl }}>
          <RoleCard
            active={role === 'client'}
            onPress={() => setRole('client')}
            icon={<Search size={22} color={colors.vert} />}
            title={tr('Je cherche un service')}
            subtitle={clientsClosed ? tr('Ouverture le {null}', { null: formatOpeningDate(access?.opensAt ?? null) }) : tr('Trouver un prestataire près de moi')}
          />
          <RoleCard
            active={role === 'prestataire'}
            onPress={() => setRole('prestataire')}
            icon={<Wrench size={22} color={colors.vert} />}
            title={tr('Je propose mes services')}
            subtitle={tr('Recevoir des demandes & répondre')}
          />
        </View>

        <View style={{ flex: 1 }} />

        <Button
          label={tr('Continuer')}
          loading={loading}
          icon={<ArrowRight size={20} color={colors.white} />}
          onPress={async () => {
            // Re-check right before committing the role (the date may have passed, or not).
            if (role === 'client') {
              const s = await fetchClientAccessStatus();
              if (!s.open && !s.hasAccess) { router.replace('/onboarding/client-closed' as any); return; }
            }
            setLoading(true);
            try {
              const { data: { user } } = await supabase.auth.getUser();
              if (user) {
                await supabase.from('profiles').upsert({
                  id: user.id,
                  role,
                  email: user.email ?? null,
                  onboarded: false,
                });
              }
            } catch {}
            setLoading(false);
            router.replace(role === 'client' ? '/onboarding/client-details' : '/onboarding/provider-details');
          }}
        />
      </View>
    </SafeAreaView>
  );
}

function RoleCard({ active, onPress, icon, title, subtitle }: {
  active: boolean; onPress: () => void; icon: React.ReactNode; title: string; subtitle: string;
}) {
  return (
    <Pressable accessibilityRole="button"
      onPress={onPress}
      style={[styles.roleCard, active && styles.roleCardActive]}
    >
      <View style={[styles.roleIcon, active && { backgroundColor: colors.surface }]}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={[text.h3, { color: colors.encre }]}>{title}</Text>
        <Text style={[text.small, { color: colors.textMuted, marginTop: 2 }]}>{subtitle}</Text>
      </View>
      <View style={[styles.check, active && styles.checkActive]}>
        {active && <Check size={14} color={colors.white} strokeWidth={3} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  container: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.lg },
  notice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, marginTop: spacing.lg },
  roleCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    padding: spacing.lg, borderRadius: radii.lg,
    borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white,
  },
  roleCardActive: { borderColor: colors.vert, backgroundColor: '#F2FBF6' },
  roleIcon: {
    width: 44, height: 44, borderRadius: radii.md,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center',
  },
  check: {
    width: 24, height: 24, borderRadius: 12,
    borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  checkActive: { backgroundColor: colors.vertDark, borderColor: colors.vert },
});
