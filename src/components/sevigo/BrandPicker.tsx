// Logo and colour printed on every invoice and receipt.
import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, Check } from 'lucide-react-native';
import { colors, radii, spacing } from '../../theme/tokens';
import { Field, type } from './kit';
import { tr } from '../../i18n';

const BRAND_COLORS: { hex: string; name: string }[] = [
  { hex: '#0FA76A', get name() { return tr('Vert'); } },
  { hex: '#06291F', get name() { return tr('Vert foncé'); } },
  { hex: '#CE5A37', get name() { return tr('Terre cuite'); } },
  { hex: '#FCC419', get name() { return tr('Jaune'); } },
  { hex: '#2D7FF9', get name() { return tr('Bleu'); } },
  { hex: '#7C4DFF', get name() { return tr('Violet'); } },
];

export function BrandPicker({ logoUrl, onLogo, uploading, color, onColor }: {
  logoUrl: string | null; onLogo: () => void; uploading: boolean; color: string; onColor: (hex: string) => void;
}) {
  return (
    <View style={styles.wrap}>
      <Field label={tr('Logo')}>
        <Pressable accessibilityRole="button" accessibilityLabel={logoUrl ? tr('Changer le logo') : tr('Ajouter un logo')} style={styles.logo} onPress={onLogo} disabled={uploading}>
          {uploading ? <ActivityIndicator color={colors.vert} />
            : logoUrl ? <Image source={{ uri: logoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
            : <><Camera size={20} color={colors.vertDark} /><Text style={[type.meta, { fontSize: 13 }]}>{tr('Ajouter')}</Text></>}
        </Pressable>
      </Field>
      <Field label={tr('Couleur')} style={{ flex: 1, minWidth: 180 }}>
        <View role="radiogroup" aria-label={tr('Couleur')} style={styles.swatches}>
          {BRAND_COLORS.map(c => (
            <Pressable key={c.hex} role="radio" aria-checked={color === c.hex} aria-label={c.name} style={[styles.ring, color === c.hex && { borderColor: colors.encre }]} onPress={() => onColor(c.hex)}>
              <View style={[styles.swatch, { backgroundColor: c.hex }]}>
                {color === c.hex && <Check size={16} color={c.hex === '#FCC419' ? colors.encre : colors.white} strokeWidth={3} />}
              </View>
            </Pressable>
          ))}
        </View>
      </Field>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xl },
  logo: { width: 88, height: 88, borderRadius: radii.lg, backgroundColor: colors.white, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#CFC9BA', alignItems: 'center', justifyContent: 'center', gap: 4, overflow: 'hidden' },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  ring: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
