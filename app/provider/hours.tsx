import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { Toggle } from '../../src/components/Toggle';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { fetchMyAvailability, saveMyAvailability } from '../../src/lib/api';

import { tr } from '../../src/i18n';
const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

type DayRow = { enabled: boolean; startTime: string; endTime: string };

export default function ProviderHours() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [rows, setRows] = useState<DayRow[]>(
    DAYS.map(() => ({ enabled: false, startTime: '09:00', endTime: '18:00' }))
  );

  useEffect(() => {
    fetchMyAvailability().then(slots => {
      const next = DAYS.map(() => ({ enabled: false, startTime: '09:00', endTime: '18:00' }));
      for (const s of slots) {
        next[s.dayOfWeek] = { enabled: true, startTime: s.startTime, endTime: s.endTime };
      }
      setRows(next);
    }).finally(() => setLoading(false));
  }, []);

  function updateRow(i: number, patch: Partial<DayRow>) {
    setRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  }

  async function onSave() {
    setSaving(true);
    setMessage(null);
    try {
      const slots = rows
        .map((r, i) => ({ dayOfWeek: i, startTime: r.startTime, endTime: r.endTime, enabled: r.enabled }))
        .filter(r => r.enabled && r.startTime < r.endTime);
      await saveMyAvailability(slots);
      setMessage({ text: tr('Vos horaires ont été mis à jour.') });
    } catch (e: any) {
      setMessage({ text: e.message ?? tr("Échec de l'enregistrement."), error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={styles.back} onPress={() => router.back()}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Mes horaires')}</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          <Text style={[text.small, { color: colors.textMuted }]}>
            {tr("Activez les jours où vous acceptez des rendez-vous et indiquez vos heures d'ouverture.")}</Text>
          {DAYS.map((day, i) => (
            <View key={day} style={styles.dayCard}>
              <View style={styles.dayHead}>
                <Text style={[text.bodyMd, { color: colors.encre }]}>{day}</Text>
                <Toggle label={day} value={rows[i].enabled} onChange={v => updateRow(i, { enabled: v })} />
              </View>
              {rows[i].enabled && (
                <View style={styles.timeRow}>
                  <TextInput
                    style={styles.timeInput}
                    accessibilityLabel={tr('{day} : ouverture', { day })}
                    value={rows[i].startTime}
                    onChangeText={v => updateRow(i, { startTime: v })}
                    placeholder="09:00"
                  />
                  <Text style={[text.body, { color: colors.textMuted }]}>{tr('à')}</Text>
                  <TextInput
                    style={styles.timeInput}
                    accessibilityLabel={tr('{day} : fermeture', { day })}
                    value={rows[i].endTime}
                    onChangeText={v => updateRow(i, { endTime: v })}
                    placeholder="18:00"
                  />
                </View>
              )}
            </View>
          ))}
          {message && (
            <Text style={[text.small, { color: message.error ? colors.terreDark : colors.vertDark, textAlign: 'center' }]}>
              {message.text}
            </Text>
          )}
          <Button label={saving ? tr('Enregistrement…') : tr('Enregistrer les horaires')} onPress={onSave} loading={saving} style={{ marginTop: spacing.lg }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl },
  dayCard: { backgroundColor: colors.white, borderRadius: radii.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, gap: spacing.md },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  // minWidth: 0 is required on web — without it, a flex:1 child won't shrink
  // below its content's implicit width, so this row silently overflowed the
  // card and got clipped by the screen edge instead of the inputs shrinking.
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  timeInput: { flex: 1, minWidth: 0, height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, paddingHorizontal: spacing.sm, ...text.body, color: colors.encre, backgroundColor: colors.creme, textAlign: 'center' },
});
