import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Heart, RotateCcw } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { fetchFavorites } from '../../src/lib/api';
import { ProviderCard } from '../../src/components/ProviderCard';
import { CATEGORIES, type Provider } from '../../src/lib/types';
import { reportError } from '../../src/lib/reportError';

import { tr } from '../../src/i18n';
export default function Favorites() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [favorites, setFavorites] = useState<Provider[]>([]);

  useEffect(() => {
    fetchFavorites().then(setFavorites).catch(reportError);
  }, []);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.back, shadow.sm]} onPress={() => router.back()}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Mes favoris')}</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        {favorites.length === 0 && (
          <View style={styles.empty}>
            <Heart size={48} color={colors.border} />
            <Text style={[text.body, { color: colors.textMuted, textAlign: 'center' }]}>
              {tr("Vous n'avez pas encore de prestataires favoris.")}</Text>
          </View>
        )}
        <Grid>{favorites.map(p => (
          <View key={p.id} style={styles.cardWrap}>
            <ProviderCard
              provider={p}
              subtitle={CATEGORIES.find(c => c.key === p.category)?.label}
              onPress={() => router.push({ pathname: '/shared/provider-profile', params: { id: p.id } })}
              onFavoriteChange={(faved) => { if (!faved) setFavorites(fs => fs.filter(x => x.id !== p.id)); }}
            />
            {/* Rebook button */}
            <Pressable accessibilityRole="button"
              style={styles.rebookBtn}
              onPress={() => router.push({
                pathname: '/client/new-request',
                params: {
                  providerId: p.id,
                  providerName: p.name,
                  category: p.category,
                  categories: (p.categories ?? []).join(','),
                },
              })}
            >
              <RotateCcw size={16} color={colors.vert} />
              <Text style={[text.small, { color: colors.vertDark }]}>{tr('Recontacter')}</Text>
            </Pressable>
          </View>
        ))}</Grid>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingTop: spacing.xxxl },
  cardWrap: { gap: spacing.sm },
  rebookBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 40, borderRadius: radii.md, borderWidth: 1, borderColor: colors.vert },
});
