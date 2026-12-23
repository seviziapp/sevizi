// Sèvi Go — pick a saved client (or add one on the spot) for a till sale or an
// invoice.
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronRight, User, UserPlus, X } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../theme/tokens';
import { useLayout } from '../theme/responsive';
import { Button } from './Button';
import { Card, Initial, ListRow, LoadError, SearchField, TextField, useSearch } from './sevigo/kit';
import { fetchClients, saveClient, SevigoClient } from '../lib/sevigo/clients';
import { reportError } from '../lib/reportError';
import { tr } from '../i18n';

export function ClientPicker({ visible, onClose, onSelect, walkIn }: {
  visible: boolean; onClose: () => void; onSelect: (c: SevigoClient | null) => void;
  /** Offers "no client": a till sale doesn't need one, an invoice does. */
  walkIn?: boolean;
}) {
  const { isPhone } = useLayout();
  const [clients, setClients] = useState<SevigoClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    fetchClients().then(c => { setClients(c); setFailed(false); }).catch(e => { reportError(e); setFailed(true); }).finally(() => setLoading(false));
  }, []);
  useEffect(() => { if (visible) { load(); setSearch(''); setAdding(false); setError(''); } }, [visible, load]);

  const shown = useSearch(clients, search, c => `${c.name} ${c.phone ?? ''}`);

  async function addClient() {
    if (!name.trim()) { setError(tr('Indiquez le nom du client.')); return; }
    setSaving(true); setError('');
    try {
      const c = await saveClient({ name, phone });
      setName(''); setPhone('');
      onSelect(c);
    } catch (e: any) { setError(e.message ?? tr("Impossible d'enregistrer le client.")); }
    finally { setSaving(false); }
  }

  return (
    <Modal visible={visible} transparent animationType={isPhone ? 'slide' : 'fade'} onRequestClose={onClose}>
      <View style={[{ flex: 1 }, !isPhone && styles.backdrop]}>
        {!isPhone && <Pressable tabIndex={-1} accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />}
        <SafeAreaView role="dialog" aria-label={tr('Choisir un client')} style={[styles.safe, !isPhone && styles.dialog]} edges={isPhone ? ['top', 'bottom'] : []}>
          <View style={styles.header}>
            <Text role="heading" style={[text.h3, { color: colors.encre, flex: 1 }]}>{tr('Choisir un client')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={tr('Fermer')} onPress={onClose} style={styles.close}><X size={22} color={colors.encre} /></Pressable>
          </View>
          <SearchField value={search} onChange={setSearch} placeholder={tr('Nom ou téléphone…')} style={{ marginHorizontal: spacing.xl, marginBottom: spacing.md }} />
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            {walkIn && (
              <Pressable accessibilityRole="button" style={styles.row} onPress={() => onSelect(null)}>
                <ListRow lead={<View style={styles.mark}><User size={19} color={colors.textMuted} /></View>} title={tr('Client de passage')} detail={tr('Sans l’enregistrer')} />
              </Pressable>
            )}
            {adding ? (
              <Card style={{ gap: spacing.lg }}>
                <TextField label={tr('Nom')} placeholder={tr('Nom du client')} value={name} error={error || undefined} onChangeText={t => { setName(t); setError(''); }} autoFocus />
                <TextField label={tr('Téléphone')} placeholder={tr('Facultatif')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
                <Button label={tr('Enregistrer et choisir')} onPress={addClient} loading={saving} />
              </Card>
            ) : (
              <Pressable accessibilityRole="button" style={styles.row} onPress={() => { setName(search.trim()); setAdding(true); }}>
                <ListRow lead={<View style={[styles.mark, { backgroundColor: colors.surface }]}><UserPlus size={19} color={colors.vertDark} /></View>} title={tr('Nouveau client')} />
              </Pressable>
            )}
            {loading ? <ActivityIndicator color={colors.vert} style={{ marginTop: 24 }} /> : shown.map(c => (
              <Pressable accessibilityRole="button" key={c.id} style={styles.row} onPress={() => onSelect(c)}>
                <ListRow lead={<Initial name={c.name} />} title={c.name} detail={c.phone} end={<ChevronRight size={18} color={colors.textMuted} />} />
              </Pressable>
            ))}
            {!loading && failed && <LoadError onRetry={load} />}
            {!loading && !failed && shown.length === 0 && !adding && (
              <Text style={[text.small, { color: colors.textMuted, textAlign: 'center', marginTop: spacing.lg }]}>{clients.length ? tr('Aucun résultat.') : tr("Aucun client enregistré pour l'instant.")}</Text>
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  backdrop: { alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(6,41,31,0.45)' },
  // Not `flex: 0`: on the web that sets a zero height, which wins over `height`.
  dialog: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto', width: '100%', maxWidth: 520, height: '80%', maxHeight: 640, borderRadius: radii.xl, overflow: 'hidden', paddingTop: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: spacing.xl, paddingRight: spacing.lg, paddingVertical: spacing.md },
  close: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, backgroundColor: colors.white, borderRadius: radii.lg, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border },
  mark: { width: 40, height: 40, borderRadius: radii.pill, backgroundColor: '#F6F1E5', alignItems: 'center', justifyContent: 'center' },
});
