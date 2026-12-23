import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, Platform, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Plus, Trash2, Pencil, X, ImagePlus } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow, tapArea } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { pickFile } from '../../src/lib/pickFile';
import { fetchMyServices, saveService, deleteService, uploadDocument } from '../../src/lib/api';
import type { ProviderService } from '../../src/lib/types';

import { tr } from '../../src/i18n';
export default function ProviderServices() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [services, setServices] = useState<ProviderService[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ProviderService | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('30');
  const [price, setPrice] = useState('');
  const [deposit, setDeposit] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [listError, setListError] = useState('');

  function load() {
    setLoading(true);
    fetchMyServices().then(s => setServices(s.filter(x => x.active))).finally(() => setLoading(false));
  }

  useEffect(load, []);

  function openNew() {
    setEditing(null);
    setName(''); setDuration('30'); setPrice(''); setDeposit(''); setPhotoUrl(undefined);
    setFormError('');
    setShowForm(true);
  }

  function openEdit(s: ProviderService) {
    setEditing(s);
    setName(s.name); setDuration(String(s.durationMinutes)); setPrice(String(s.price)); setDeposit(String(s.depositAmount));
    setPhotoUrl(s.photoUrl);
    setFormError('');
    setShowForm(true);
  }

  async function addPhoto() {
    setFormError('');
    const file = await pickFile();
    if (!file) { setFormError(tr('Sélection de photo indisponible sur cet appareil.')); return; }
    setUploadingPhoto(true);
    try {
      const url = await uploadDocument(file.blob, 'services', file.name);
      setPhotoUrl(url);
    } catch (e: any) {
      setFormError(e.message ?? tr('Échec du téléversement.'));
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function onSave() {
    if (!name.trim() || !duration || !price) {
      setFormError(tr('Renseignez le nom, la durée et le prix.'));
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveService({
        id: editing?.id,
        name: name.trim(),
        durationMinutes: parseInt(duration, 10) || 30,
        price: parseInt(price, 10) || 0,
        depositAmount: parseInt(deposit || '0', 10) || 0,
        photoUrl,
      });
      setShowForm(false);
      load();
    } catch (e: any) {
      setFormError(e.message ?? tr("Échec de l'enregistrement."));
    } finally {
      setSaving(false);
    }
  }

  // Alert.alert is a no-op on web (react-native-web ships an empty stub), so
  // a confirm dialog built on it never appears there — window.confirm is the
  // web-native equivalent; native keeps the platform Alert.
  function onDelete(s: ProviderService) {
    async function doDelete() {
      setListError('');
      try {
        await deleteService(s.id);
        load();
      } catch (e: any) {
        setListError(e.message ?? tr('Échec de la suppression.'));
      }
    }
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Supprimer "${s.name}" ?`)) doDelete();
      return;
    }
    const { Alert } = require('react-native');
    Alert.alert(tr('Supprimer ce service ?'), s.name, [
      { text: tr('Annuler'), style: 'cancel' },
      { text: tr('Supprimer'), style: 'destructive', onPress: doDelete },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={styles.back} onPress={() => router.back()}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Mes services & tarifs')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Ajouter')} style={styles.back} onPress={openNew}>
          <Plus size={22} color={colors.vert} />
        </Pressable>
      </View>

      {!!listError && <Text style={[styles.error, { marginHorizontal: spacing.xl }]}>{listError}</Text>}

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          {services.length === 0 && (
            <Text style={[text.body, { color: colors.textMuted, textAlign: 'center', marginTop: 40 }]}>
              {tr('Aucun service pour l\'instant. Ajoutez votre premier service (ex : "Coupe homme", 30 min, 2500 F).')}</Text>
          )}
          <Grid>{services.map(s => (
            <View key={s.id} style={[styles.card, shadow.card]}>
              {s.photoUrl ? (
                <Image source={{ uri: s.photoUrl }} style={styles.thumb} resizeMode="cover" />
              ) : (
                <View style={[styles.thumb, styles.thumbEmpty]}>
                  <ImagePlus size={18} color={colors.textMuted} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={[text.bodyMd, { color: colors.encre }]}>{s.name}</Text>
                <Text style={[text.small, { color: colors.textMuted }]}>
                  {s.durationMinutes} {tr('min ·')} {s.price.toLocaleString()} {tr('F')}{s.depositAmount > 0 ? tr(' · Acompte {v0} F', { v0: s.depositAmount.toLocaleString() }) : ''}
                </Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={tr('Modifier')} style={styles.iconBtn} onPress={() => openEdit(s)}>
                <Pencil size={18} color={colors.encre} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={tr('Supprimer')} style={styles.iconBtn} onPress={() => onDelete(s)}>
                <Trash2 size={18} color={colors.terre} />
              </Pressable>
            </View>
          ))}</Grid>
        </ScrollView>
      )}

      {showForm && (
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, shadow.card]}>
            <View style={styles.modalHead}>
              <Text style={[text.h3, { color: colors.encre }]}>{editing ? tr('Modifier le service') : tr('Nouveau service')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={tr('Fermer')} onPress={() => setShowForm(false)}><X size={22} color={colors.encre} /></Pressable>
            </View>
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('PHOTO (OPTIONNELLE)')}</Text>
            <Pressable accessibilityRole="button" style={styles.photoPicker} onPress={addPhoto} disabled={uploadingPhoto}>
              {uploadingPhoto ? (
                <ActivityIndicator color={colors.vert} />
              ) : photoUrl ? (
                <Image source={{ uri: photoUrl }} style={styles.photoPreview} resizeMode="cover" />
              ) : (
                <>
                  <ImagePlus size={22} color={colors.textMuted} />
                  <Text style={[text.small, { color: colors.textMuted }]}>{tr('Ajouter une photo')}</Text>
                </>
              )}
            </Pressable>
            {!!photoUrl && !uploadingPhoto && (
              <Pressable accessibilityRole="button" style={tapArea} onPress={() => setPhotoUrl(undefined)}>
                <Text style={[text.small, { color: colors.terreDark, marginBottom: spacing.md }]}>{tr('Retirer la photo')}</Text>
              </Pressable>
            )}

            <Text style={[text.label, { color: colors.textMuted }]}>{tr('NOM DU SERVICE')}</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={tr('Coupe homme')} placeholderTextColor={colors.textMuted} />
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('DURÉE (MINUTES)')}</Text>
            <TextInput style={styles.input} value={duration} onChangeText={setDuration} keyboardType="number-pad" placeholder="30" placeholderTextColor={colors.textMuted} />
            <Text style={[text.label, { color: colors.textMuted }]}>{tr('PRIX (FCFA)')}</Text>
            <TextInput style={styles.input} value={price} onChangeText={setPrice} keyboardType="number-pad" placeholder="2500" placeholderTextColor={colors.textMuted} />
            <Text style={[text.caption, { color: colors.textMuted }]}>{tr('ACOMPTE À LA RÉSERVATION (FCFA, OPTIONNEL)')}</Text>
            <TextInput style={styles.input} value={deposit} onChangeText={setDeposit} keyboardType="number-pad" placeholder="0" placeholderTextColor={colors.textMuted} />
            <Text style={[text.small, { color: colors.textMuted, marginBottom: spacing.md }]}>
              {tr('Un acompte réduit les rendez-vous manqués — le client le paie en ligne pour confirmer, et il est déduit du prix final.')}</Text>
            {!!formError && <Text style={styles.error}>{formError}</Text>}
            <Button label={saving ? tr('Enregistrement…') : tr('Enregistrer')} onPress={onSave} loading={saving} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxxl },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  iconBtn: { width: 44, height: 44, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 48, height: 48, borderRadius: radii.md, backgroundColor: colors.surface, overflow: 'hidden' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  photoPicker: { height: 120, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, marginTop: spacing.xs, marginBottom: spacing.sm, overflow: 'hidden', backgroundColor: colors.creme },
  photoPreview: { width: '100%', height: '100%' },
  modalOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(6,41,31,0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  modal: { width: '100%', maxWidth: 420, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.xl },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  error: { color: colors.terreDark, fontSize: 14, marginBottom: spacing.md },
  input: { height: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.lg, ...text.body, color: colors.encre, marginTop: spacing.xs, marginBottom: spacing.md, backgroundColor: colors.creme },
});
