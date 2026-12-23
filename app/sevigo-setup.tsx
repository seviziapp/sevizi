// Sèvi Go — first step after signing up. Name, business name and phone are
// required before the app opens (app/sevigo/_layout.tsx sends incomplete accounts
// here); they go on every invoice. Lives outside app/sevigo so it has no tab bar.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Image, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Camera, LogOut } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../src/theme/tokens';
import { useLayout } from '../src/theme/responsive';
import { Button } from '../src/components/Button';
import { Card, Field, TextField, s, type } from '../src/components/sevigo/kit';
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

  const errorOf = (key: FieldKey) => (badField === key ? error : undefined);
  const typing = (set: (v: string) => void) => (v: string) => { set(v); setBadField(null); setError(''); };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={[s.scroll, inset]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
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
              <Card style={{ gap: spacing.lg }}>
                <TextField label={tr('Votre nom')} placeholder={tr('Prénom et nom')} value={fullName} error={errorOf('name')} onChangeText={typing(setFullName)} autoComplete="name" />
                <TextField label={tr("Nom de l'entreprise")} placeholder={tr('Ex : Kossi Plomberie')} value={businessName} error={errorOf('business')} onChangeText={typing(setBusinessName)} />
                <TextField label={tr('Téléphone')} placeholder="+228 90 00 00 00" value={phone} error={errorOf('phone')} onChangeText={typing(setPhone)} keyboardType="phone-pad" />
              </Card>
              <Card style={{ gap: spacing.lg }}>
                <Text style={type.meta}>{tr('Facultatif, vous pourrez l’ajouter plus tard')}</Text>
                <TextField label={tr('E-mail')} placeholder="contact@entreprise.tg" value={contactEmail} error={errorOf('email')} onChangeText={typing(setContactEmail)} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
                <TextField label={tr('Adresse')} placeholder={tr('Quartier, ville')} value={address} onChangeText={setAddress} />
                <Field label={tr('Logo')}>
                  <Pressable accessibilityRole="button" accessibilityLabel={logoUrl ? tr('Changer le logo') : tr('Ajouter un logo')} style={styles.logoPicker} onPress={pickLogo} disabled={uploading}>
                    {uploading ? <ActivityIndicator color={colors.vert} />
                      : logoUrl ? <Image source={{ uri: logoUrl }} style={styles.logoImg} resizeMode="contain" />
                      : <><Camera size={20} color={colors.vertDark} /><Text style={type.meta}>{tr('Ajouter')}</Text></>}
                  </Pressable>
                </Field>
              </Card>

              {!!error && <Text accessibilityLiveRegion="polite" style={s.fieldError}>{error}</Text>}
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

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing.md },
  logoPicker: { width: 88, height: 88, borderRadius: radii.lg, backgroundColor: colors.white, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#CFC9BA', alignItems: 'center', justifyContent: 'center', gap: 4, overflow: 'hidden' },
  logoImg: { width: '100%', height: '100%' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
});
