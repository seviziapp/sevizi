import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { X, Search, ChevronRight } from 'lucide-react-native';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { CATEGORIES } from '../../src/lib/types';

import { tr } from '../../src/i18n';
export default function Categories() {
  const { inset, margins } = useLayout('list');
  const router = useRouter();
  const [search, setSearch] = useState('');

  const filtered = CATEGORIES.filter(c => c.label.toLowerCase().includes(search.toLowerCase()));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.header, inset]}>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Toutes les catégories')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Fermer')} style={[styles.close, shadow.sm]} onPress={() => router.back()}>
          <X size={20} color={colors.encre} />
        </Pressable>
      </View>

      <View style={[styles.searchBox, margins]}>
        <Search size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder={tr('Rechercher une catégorie…')}
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
          autoFocus
        />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
        <Grid min={92} max={8}>
          {filtered.map(c => (
            <Pressable accessibilityRole="button"
              key={c.key}
              style={[styles.card, shadow.card]}
              onPress={() => router.push({ pathname: '/client/new-request', params: { category: c.key } })}
            >
              <CategoryIcon category={c.key} size={26} strokeWidth={1.75} />
              <Text style={[text.small, { color: colors.encre, textAlign: 'center' }]}>{c.label}</Text>
            </Pressable>
          ))}
        </Grid>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.md },
  close: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.xl, marginBottom: spacing.md, backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', borderRadius: radii.lg, paddingHorizontal: spacing.lg, height: 48, ...shadow.sm },
  searchInput: { flex: 1, ...text.body, color: colors.encre },
  scroll: { padding: spacing.xl, paddingTop: 0, paddingBottom: spacing.xxxl },
  card: { minHeight: 120, backgroundColor: colors.white, borderRadius: radii.xl, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.sm },
});
