// Sèvi Go — what appears at the top of every invoice and receipt.
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { colors, text, spacing } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { BrandPicker } from '../../src/components/sevigo/BrandPicker';
import { Card, LoadError, ScreenHeader, TextField, s } from '../../src/components/sevigo/kit';
import { fetchSevigoBusinessProfile, saveSevigoBusinessProfile } from '../../src/lib/sevigo/api';
import { uploadDocument } from '../../src/lib/api';
import { pickFile } from '../../src/lib/pickFile';
import { reportError } from '../../src/lib/reportError';
import { sevigoBack } from '../../src/lib/sevigo/nav';
import { tr } from '../../src/i18n';

export default function SevigoBusinessProfile() {
  const { inset } = useLayout('form');
  const router = useRouter();
  const [form, setForm] = useState({ businessName: '', contactEmail: '', contactPhone: '', address: '' });
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [brandColor, setBrandColor] = useState(colors.vert);
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field: 'name' | 'save'; message: string } | null>(null);

  function load() {
    setState('loading');
    fetchSevigoBusinessProfile()
      .then(p => {
        if (p) {
          setForm({ businessName: p.businessName, contactEmail: p.contactEmail ?? '', contactPhone: p.contactPhone ?? '', address: p.address ?? '' });
          setLogoUrl(p.logoUrl ?? null);
          if (p.brandColor) setBrandColor(p.brandColor);
        }
        setState('ok');
      })
      .catch(e => { reportError(e); setState('failed'); });
  }
  useEffect(load, []);
  const set = (key: keyof typeof form) => (v: string) => { setForm(f => ({ ...f, [key]: v })); setError(null); };

  async function pickLogo() {
    const file = await pickFile();
    if (!file) return;
    setUploading(true);
    try { setLogoUrl(await uploadDocument(file.blob, 'sevigo-logos', file.name)); }
    catch (e: any) { setError({ field: 'save', message: e.message ?? tr('Échec du téléversement.') }); }
    finally { setUploading(false); }
  }

  async function save() {
    if (!form.businessName.trim()) { setError({ field: 'name', message: tr("Indiquez le nom de l'entreprise.") }); return; }
    setError(null);
    setSaving(true);
    try {
      await saveSevigoBusinessProfile({
        businessName: form.businessName.trim(), logoUrl, brandColor,
        contactEmail: form.contactEmail.trim(), contactPhone: form.contactPhone.trim(), address: form.address.trim(),
      });
      sevigoBack(router);
    } catch (e: any) {
      setError({ field: 'save', message: e.message ?? tr("Échec de l'enregistrement.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Mon entreprise')} back="always" kind="form" />
      {state === 'loading' ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
        // Never show an empty form here: saving it would look like erasing the profile.
        : state === 'failed' ? <View style={[{ paddingHorizontal: spacing.lg }, inset]}><LoadError onRetry={load} /></View>
        : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <ScrollView contentContainerStyle={[s.scroll, inset]} keyboardShouldPersistTaps="handled">
              <Text style={[text.body, { color: colors.textMuted }]}>{tr('Ces informations apparaissent sur vos factures et vos reçus.')}</Text>
              <Card style={{ gap: spacing.lg }}>
                <BrandPicker logoUrl={logoUrl} onLogo={pickLogo} uploading={uploading} color={brandColor} onColor={setBrandColor} />
                <TextField label={tr("Nom de l'entreprise")} placeholder={tr('Ex : Kossi Plomberie')} value={form.businessName} error={error?.field === 'name' ? error.message : undefined} onChangeText={set('businessName')} />
                <TextField label={tr('Téléphone')} placeholder="+228 90 00 00 00" value={form.contactPhone} onChangeText={set('contactPhone')} keyboardType="phone-pad" />
                <TextField label={tr('E-mail')} placeholder="contact@entreprise.tg" value={form.contactEmail} onChangeText={set('contactEmail')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
                <TextField label={tr('Adresse')} placeholder={tr('Quartier, ville')} value={form.address} onChangeText={set('address')} />
              </Card>
              {error?.field === 'save' && <Text style={s.fieldError}>{error.message}</Text>}
              <Button label={tr('Enregistrer')} onPress={save} loading={saving} disabled={uploading} />
            </ScrollView>
          </KeyboardAvoidingView>
        )}
    </SafeAreaView>
  );
}
