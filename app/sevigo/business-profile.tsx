import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, Image, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Camera } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { fetchSevigoBusinessProfile, saveSevigoBusinessProfile } from '../../src/lib/sevigo/api';
import { uploadDocument } from '../../src/lib/api';
import { pickFile } from '../../src/lib/pickFile';
import { reportError } from '../../src/lib/reportError';
import { sevigoBack } from '../../src/lib/sevigo/nav';

import { tr } from '../../src/i18n';
export default function SevigoBusinessProfile() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [businessName, setBusinessName] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    setLoading(true);
    fetchSevigoBusinessProfile()
      .then(p => {
        if (p) {
          setBusinessName(p.businessName);
          setLogoUrl(p.logoUrl ?? null);
          setContactEmail(p.contactEmail ?? '');
          setContactPhone(p.contactPhone ?? '');
          setAddress(p.address ?? '');
        }
      })
      .catch(e => { reportError(e); setFailed(true); })
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  async function pickLogo() {
    const file = await pickFile();
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadDocument(file.blob, 'sevigo-logos', file.name);
      setLogoUrl(url);
    } catch (e: any) {
      setError(e.message ?? tr('Échec du téléversement.'));
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    if (!businessName.trim()) { setError(tr("Indiquez le nom de l'entreprise.")); return; }
    setError('');
    setSaving(true);
    try {
      await saveSevigoBusinessProfile({
        businessName: businessName.trim(), logoUrl,
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        address: address.trim(),
      });
      sevigoBack(router);
    } catch (e: any) {
      setError(e.message ?? tr("Échec de l'enregistrement."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.back, shadow.sm]} onPress={() => sevigoBack(router)}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Profil entreprise')}</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
      ) : failed ? (
        // Never show an empty form here: saving it would look like erasing the profile.
        <Pressable accessibilityRole="button" style={[{ padding: spacing.xl }, inset]} onPress={load}>
          <Text style={[text.body, { color: colors.terreDark, textAlign: 'center' }]}>{tr('Impossible de charger votre profil. Touchez pour réessayer.')}</Text>
        </Pressable>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={[styles.scroll, inset]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={[text.small, { color: colors.textMuted }]}>
            {tr('Ces informations préremplissent vos factures Sèvi Go.')}</Text>

          <Pressable accessibilityRole="button" style={styles.logoPicker} onPress={pickLogo} disabled={uploading}>
            {uploading ? (
              <ActivityIndicator color={colors.vert} />
            ) : logoUrl ? (
              <Image source={{ uri: logoUrl }} style={styles.logoImg} resizeMode="contain" />
            ) : (
              <>
                <Camera size={22} color={colors.textMuted} />
                <Text style={[text.small, { color: colors.textMuted }]}>{tr('Logo')}</Text>
              </>
            )}
          </Pressable>

          <Field label={tr("Nom de l'entreprise")}>
            <TextInput style={styles.input} placeholder={tr('Ex : Kossi Plomberie')} placeholderTextColor={colors.textMuted} value={businessName} onChangeText={setBusinessName} />
          </Field>
          <Field label={tr('Email de contact')}>
            <TextInput style={styles.input} placeholder="contact@entreprise.tg" placeholderTextColor={colors.textMuted} value={contactEmail} onChangeText={setContactEmail} keyboardType="email-address" autoCapitalize="none" />
          </Field>
          <Field label={tr('Téléphone')}>
            <TextInput style={styles.input} placeholder="+228 90 00 00 00" placeholderTextColor={colors.textMuted} value={contactPhone} onChangeText={setContactPhone} keyboardType="phone-pad" />
          </Field>
          <Field label={tr('Adresse')}>
            <TextInput style={styles.input} placeholder={tr('Quartier, ville')} placeholderTextColor={colors.textMuted} value={address} onChangeText={setAddress} />
          </Field>

          {!!error && <Text style={styles.error}>{error}</Text>}

          <Button label={tr('Enregistrer')} onPress={save} loading={saving} style={{ marginTop: spacing.md }} />
        </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[text.label, { color: colors.textMuted }]}>{label.toUpperCase()}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.lg, paddingBottom: spacing.xxxl },
  logoPicker: { width: 88, height: 88, borderRadius: radii.xl, backgroundColor: colors.white, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', gap: 4 },
  logoImg: { width: '100%', height: '100%', borderRadius: radii.xl },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', borderRadius: radii.lg, paddingHorizontal: spacing.lg, height: 48, ...text.body, color: colors.encre, ...shadow.sm },
  error: { color: colors.terreDark, fontSize: 14, textAlign: 'center' },
});
