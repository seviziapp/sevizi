// Sèvi Go — first step after signing up. Name, business name and phone are
// required before the app opens (app/sevigo/_layout.tsx sends incomplete accounts
// here); they go on every invoice. Lives outside app/sevigo so it has no tab bar.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, Image, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Camera, LogOut } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../src/theme/tokens';
import { useLayout } from '../src/theme/responsive';
import { Button } from '../src/components/Button';
import { LanguageSwitch } from '../src/components/LanguageSwitch';
import { SevigoLogoFull } from '../src/components/SevigoLogo';
import { supabase } from '../src/lib/supabase';
import { uploadDocument } from '../src/lib/api';
import { pickFile } from '../src/lib/pickFile';
import { fetchSevigoAccount, fetchSevigoBusinessProfile, saveSevigoSetup, isPlaceholderBusinessName } from '../src/lib/sevigo/api';
import { reportError } from '../src/lib/reportError';

import { tr } from '../src/i18n';
type FieldKey = 'name' | 'business' | 'phone' | 'email';

export default function SevigoSetup() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [address, setAddress] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [badField, setBadField] = useState<FieldKey | null>(null);

  // Keep whatever is already known (Google name, account e-mail, an older profile).
  useEffect(() => {
    Promise.all([fetchSevigoAccount(), fetchSevigoBusinessProfile()])
      .then(([account, biz]) => {
        setFullName(account?.name ?? '');
        setPhone(biz?.contactPhone || account?.phone || '');
        setContactEmail(biz?.contactEmail || account?.email || '');
        if (biz) {
          if (!isPlaceholderBusinessName(biz.businessName)) setBusinessName(biz.businessName);
          setAddress(biz.address ?? '');
          setLogoUrl(biz.logoUrl ?? null);
        }
      })
      .catch(reportError)
      .finally(() => setLoading(false));
  }, []);

  async function pickLogo() {
    const file = await pickFile();
    if (!file) return;
    setUploading(true);
    try {
      setLogoUrl(await uploadDocument(file.blob, 'sevigo-logos', file.name));
    } catch (e: any) {
      setError(e.message ?? tr('Échec du téléversement du logo.'));
    } finally {
      setUploading(false);
    }
  }

  function validate(): [FieldKey, string] | null {
    if (!fullName.trim()) return ['name', tr('Indiquez votre nom.')];
    if (!businessName.trim()) return ['business', tr("Indiquez le nom de votre entreprise : il apparaîtra sur vos factures.")];
    if (phone.replace(/\D/g, '').length < 8) return ['phone', tr('Indiquez un numéro de téléphone valide (au moins 8 chiffres).')];
    if (contactEmail.trim() && !contactEmail.includes('@')) return ['email', tr("Cette adresse e-mail n'est pas valide.")];
    return null;
  }

  async function submit() {
    const problem = validate();
    setBadField(problem?.[0] ?? null);
    setError(problem?.[1] ?? '');
    if (problem) return;
    setSaving(true);
    try {
      await saveSevigoSetup({
        fullName: fullName.trim(), businessName: businessName.trim(), phone: phone.trim(),
        contactEmail: contactEmail.trim(), address: address.trim(), logoUrl,
      });
      router.replace('/sevigo/dashboard');
    } catch (e: any) {
      setError(e.message ?? tr("Échec de l'enregistrement."));
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    const { error: e } = await supabase.auth.signOut();
    if (e) await supabase.auth.signOut({ scope: 'local' });
    router.replace('/');
  }

  const inputStyle = (key: FieldKey) => [styles.input, badField === key && { borderColor: colors.terre }];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={[styles.scroll, inset]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.top}>
            <SevigoLogoFull height={30} />
            <View><LanguageSwitch compact /></View>
          </View>

          <View style={{ gap: spacing.xs }}>
            <Text style={[text.h2, { color: colors.encre }]}>{tr('Présentez votre entreprise')}</Text>
            <Text style={[text.body, { color: colors.textMuted }]}>
              {tr('Ces informations apparaissent sur vos factures et vos reçus. Vous pourrez les modifier plus tard.')}</Text>
          </View>

          {loading ? <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} /> : (
            <>
              <Field label={tr('Votre nom *')}>
                <TextInput style={inputStyle('name')} placeholder={tr('Prénom et nom')} placeholderTextColor={colors.textMuted} value={fullName} onChangeText={setFullName} autoComplete="name" />
              </Field>
              <Field label={tr("Nom de l'entreprise *")}>
                <TextInput style={inputStyle('business')} placeholder={tr('Ex : Kossi Plomberie')} placeholderTextColor={colors.textMuted} value={businessName} onChangeText={setBusinessName} />
              </Field>
              <Field label={tr('Téléphone *')}>
                <TextInput style={inputStyle('phone')} placeholder="+228 90 00 00 00" placeholderTextColor={colors.textMuted} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
              </Field>
              <Field label={tr('Email de contact')}>
                <TextInput style={inputStyle('email')} placeholder="contact@entreprise.tg" placeholderTextColor={colors.textMuted} value={contactEmail} onChangeText={setContactEmail} keyboardType="email-address" autoCapitalize="none" />
              </Field>
              <Field label={tr('Adresse')}>
                <TextInput style={styles.input} placeholder={tr('Quartier, ville')} placeholderTextColor={colors.textMuted} value={address} onChangeText={setAddress} />
              </Field>
              <Field label={tr('Logo (facultatif)')}>
                <Pressable accessibilityRole="button" accessibilityLabel={tr('Ajouter une photo')} style={styles.logoPicker} onPress={pickLogo} disabled={uploading}>
                  {uploading ? <ActivityIndicator color={colors.vert} />
                    : logoUrl ? <Image source={{ uri: logoUrl }} style={styles.logoImg} resizeMode="contain" />
                    : <Camera size={22} color={colors.textMuted} />}
                </Pressable>
              </Field>

              {!!error && <Text style={styles.error}>{error}</Text>}
              <Button label={tr('Continuer')} onPress={submit} loading={saving} />
            </>
          )}

          <Pressable accessibilityRole="button" style={styles.logout} onPress={logout}>
            <LogOut size={16} color={colors.textMuted} />
            <Text style={[text.small, { color: colors.textMuted }]}>{tr('Se déconnecter')}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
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
  scroll: { padding: spacing.xl, gap: spacing.lg, paddingBottom: spacing.xxxl },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, paddingHorizontal: spacing.lg, height: 48, ...text.body, color: colors.encre, ...shadow.sm },
  logoPicker: { width: 88, height: 88, borderRadius: radii.xl, backgroundColor: colors.white, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoImg: { width: '100%', height: '100%' },
  error: { color: colors.terreDark, fontSize: 14, textAlign: 'center' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: spacing.sm },
});
