import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, Platform, Linking, KeyboardAvoidingView, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as ExpoLinking from 'expo-linking';
import { ArrowLeft, Plus, Trash2, Check, Camera, Users } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { Button } from '../../src/components/Button';
import {
  fetchSevigoBusinessProfile, saveSevigoBusinessProfile, fetchSevigoUsage,
  createSevigoInvoicePayment, createSevigoInvoice, createSevigoGenerationFeePayment,
} from '../../src/lib/sevigo/api';
import { uploadDocument } from '../../src/lib/api';
import { pickFile } from '../../src/lib/pickFile';
import { computeInvoiceTotals } from '../../src/lib/sevigo/types';
import type { SevigoInvoiceTemplate, SevigoLineItem } from '../../src/lib/sevigo/types';
import { reportError } from '../../src/lib/reportError';
import { sevigoBack } from '../../src/lib/sevigo/nav';
import { ClientPicker } from '../../src/components/ClientPicker';
import { fetchClients, findOrCreateClient, SevigoClient } from '../../src/lib/sevigo/clients';

import { tr, locale } from '../../src/i18n';
type DraftLine = { id: string; description: string; quantity: string; unitPrice: string };

const BRAND_COLORS = ['#0FA76A', '#06291F', '#CE5A37', '#FCC419', '#2D7FF9', '#7C4DFF'];

const TEMPLATES: { key: SevigoInvoiceTemplate; label: string }[] = [
  { key: 'classic', get label() { return tr('Classique'); } },
  { key: 'modern', get label() { return tr('Moderne'); } },
  { key: 'minimal', get label() { return tr('Minimal'); } },
];

// Amounts typed as "15 000" or "15.000" must not be read as 15.
const toInt = (s: string) => parseInt(s.replace(/\D/g, ''), 10) || 0;
const toDecimal = (s: string) => parseFloat(s.replace(',', '.')) || 0;

const DUE_DAYS = [7, 15, 30];

// Digits become JJ/MM/AAAA as they are typed: the Android number pad has no slash.
function formatDateInput(s: string): string {
  const d = s.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

// A due date lasts until the end of that day. Rejects dates that don't exist
// (31/02) and dates already over.
function parseDueDate(s: string): Date | null {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const date = new Date(+m[3], +m[2] - 1, +m[1], 23, 59, 59, 999);
  if (date.getMonth() !== +m[2] - 1 || date.getTime() < Date.now()) return null;
  return date;
}

function dueInDays(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(23, 59, 59, 999);
  return date;
}

function newLine(): DraftLine {
  return { id: `l${Date.now()}${Math.random()}`, description: '', quantity: '1', unitPrice: '' };
}

function buildRedirectUrl(status: 'return' | 'cancel', invoiceId: string): string {
  const query = `feepayment=${status}`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}/sevigo/invoice/${invoiceId}?${query}`;
  }
  return ExpoLinking.createURL(`/sevigo/invoice/${invoiceId}`, { queryParams: { feepayment: status } });
}

export default function NewInvoice() {
  const router = useRouter();
  const { clientId: clientIdParam } = useLocalSearchParams<{ clientId?: string }>();
  const [savedClientId, setSavedClientId] = useState<string | undefined>();
  const [saveNewClient, setSaveNewClient] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [discountPct, setDiscountPct] = useState('');
  const [discountFlat, setDiscountFlat] = useState('');
  const [dueChoice, setDueChoice] = useState<'none' | 'custom' | number>('none');
  const [dueText, setDueText] = useState('');
  const [template, setTemplate] = useState<SevigoInvoiceTemplate>('classic');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [brandColor, setBrandColor] = useState(colors.vert);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [badLine, setBadLine] = useState<string | null>(null);

  useEffect(() => {
    if (!clientIdParam) return;
    fetchClients().then(cs => { const c = cs.find(x => x.id === clientIdParam); if (c) applyClient(c); }).catch(reportError);
  }, [clientIdParam]);
  function applyClient(c: SevigoClient | null) {
    setPickerOpen(false);
    setSavedClientId(c?.id);
    if (c) { setClientName(c.name); setClientEmail(c.email ?? ''); setClientContact(c.phone ?? ''); }
  }

  useEffect(() => {
    fetchSevigoBusinessProfile().then(p => {
      if (p) {
        setLogoUrl(p.logoUrl ?? null);
        if (p.brandColor) setBrandColor(p.brandColor);
      }
    }).catch(reportError);
  }, []);

  const items: SevigoLineItem[] = useMemo(() => lines
    .filter(l => l.description.trim())
    .map(l => ({
      id: l.id,
      description: l.description.trim(),
      quantity: toDecimal(l.quantity),
      unitPrice: toInt(l.unitPrice),
    })), [lines]);

  const totals = computeInvoiceTotals(items, toDecimal(discountPct) || undefined, toInt(discountFlat) || undefined);
  const dueDate = dueChoice === 'none' ? null : dueChoice === 'custom' ? parseDueDate(dueText) : dueInDays(dueChoice);

  function updateLine(id: string, patch: Partial<DraftLine>) {
    setLines(ls => ls.map(l => l.id === id ? { ...l, ...patch } : l));
    setError('');
  }
  function removeLine(id: string) {
    setLines(ls => ls.length > 1 ? ls.filter(l => l.id !== id) : ls);
  }

  // Logo/color are saved to the business profile immediately (single brand
  // identity reused across every future invoice), so picking them here is
  // just editing that profile inline instead of a separate screen.
  async function pickLogo() {
    const file = await pickFile();
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadDocument(file.blob, 'sevigo-logos', file.name);
      setLogoUrl(url);
      await saveSevigoBusinessProfile({ logoUrl: url });
    } catch (e: any) {
      setError(e.message ?? tr('Échec du téléversement du logo.'));
    } finally {
      setUploadingLogo(false);
    }
  }

  async function pickColor(c: string) {
    setBrandColor(c);
    saveSevigoBusinessProfile({ brandColor: c }).catch(reportError);
  }

  function validate(): string {
    if (!clientName.trim()) return tr('Indiquez le nom du client.');
    const priced = lines.map((l, i) => ({ l, n: i + 1, price: toInt(l.unitPrice) > 0 }));
    const noDesc = priced.find(x => x.price && !x.l.description.trim());
    if (noDesc) {
      setBadLine(noDesc.l.id);
      return tr("Article {n} : il manque la description. Écrivez ce que vous facturez (par exemple « Installation électrique ») dans le champ « Description » en haut de l'article.", { n: noDesc.n });
    }
    const noPrice = priced.find(x => x.l.description.trim() && !x.price);
    if (noPrice) {
      setBadLine(noPrice.l.id);
      return tr('Article {n} : il manque le prix unitaire. Indiquez le prix d\'une unité dans le champ « Prix unitaire ».', { n: noPrice.n });
    }
    if (items.length === 0) {
      setBadLine(lines[0]?.id ?? null);
      return tr("Ajoutez au moins un article : remplissez sa description (ce que vous facturez), sa quantité et son prix unitaire.");
    }
    const noQty = priced.find(x => x.l.description.trim() && toDecimal(x.l.quantity) <= 0);
    if (noQty) {
      setBadLine(noQty.l.id);
      return tr('Article {n} : indiquez une quantité supérieure à 0.', { n: noQty.n });
    }
    setBadLine(null);
    if (toDecimal(discountPct) > 100) return tr('La réduction ne peut pas dépasser 100 %.');
    if (totals.total <= 0) return tr('Le total de la facture doit être supérieur à 0 F.');
    if (dueChoice === 'custom' && !dueDate) return tr("Indiquez une date d'échéance valide au format JJ/MM/AAAA, aujourd'hui ou plus tard.");
    return '';
  }

  async function createInvoice() {
    const v = validate();
    if (v) { setError(v); return; }
    setError('');
    setCreating(true);
    try {
      // Remember a new client for next time (never blocks the invoice).
      let linkedClientId = savedClientId;
      if (!linkedClientId && saveNewClient) {
        try {
          linkedClientId = (await findOrCreateClient({ name: clientName, phone: clientContact, email: clientEmail })).id;
        } catch (e) { reportError(e); }
      }
      const invoice = await createSevigoInvoice({
        clientName: clientName.trim(),
        clientId: linkedClientId,
        clientEmail: clientEmail.trim() || undefined,
        clientContact: clientContact.trim() || undefined,
        items: items.map(({ id, ...rest }) => rest),
        discountPct: toDecimal(discountPct) || undefined,
        discountFlat: toInt(discountFlat) || undefined,
        template,
        dueDate: dueDate?.toISOString() ?? null,
      });

      if (invoice.status === 'pending_fee') {
        // A generation fee applies (pay-as-you-go, or plan quota exceeded) —
        // the invoice stays locked until this is paid, so nothing exists yet
        // to print/email/screenshot.
        let result: Awaited<ReturnType<typeof createSevigoGenerationFeePayment>>;
        try {
          result = await createSevigoGenerationFeePayment(
            invoice.id, buildRedirectUrl('return', invoice.id), buildRedirectUrl('cancel', invoice.id),
          );
        } catch (e) {
          // The invoice exists: open it (locked, with its pay button) so that
          // pressing "Créer" again doesn't make a second one.
          reportError(e);
          router.replace({ pathname: '/sevigo/invoice/[id]', params: { id: invoice.id, created: '1' } });
          return;
        }
        // Referral credit fully covered the fee — already unlocked server-side.
        if ('confirmed' in result) {
          router.replace({ pathname: '/sevigo/invoice/[id]', params: { id: invoice.id, created: '1' } });
          return;
        }
        if (Platform.OS === 'web') {
          window.location.href = result.invoiceUrl;
          return;
        }
        await Linking.openURL(result.invoiceUrl);
        router.replace({ pathname: '/sevigo/invoice/[id]', params: { id: invoice.id, created: '1' } });
        return;
      }

      router.replace({ pathname: '/sevigo/invoice/[id]', params: { id: invoice.id, created: '1' } });
    } catch (e: any) {
      setError(e.message ?? tr('Échec de la création de la facture.'));
    } finally {
      setCreating(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable style={[styles.back, shadow.sm]} onPress={() => sevigoBack(router)}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Nouvelle facture')}</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Field label={tr('Client')}>
            <Pressable style={styles.savedClientBtn} onPress={() => setPickerOpen(true)}>
              <Users size={16} color={colors.vert} />
              <Text style={[text.small, { color: colors.vert }]}>{savedClientId ? tr('Changer de client enregistré') : tr('Choisir un client enregistré')}</Text>
            </Pressable>
            <TextInput style={styles.input} placeholder={tr('Nom du client / entreprise')} placeholderTextColor={colors.textMuted} value={clientName} onChangeText={t => { setClientName(t); setError(''); }} />
            <TextInput style={styles.input} placeholder={tr('Email (facultatif)')} placeholderTextColor={colors.textMuted} value={clientEmail} onChangeText={setClientEmail} keyboardType="email-address" autoCapitalize="none" />
            <TextInput style={styles.input} placeholder={tr('Téléphone (facultatif)')} placeholderTextColor={colors.textMuted} value={clientContact} onChangeText={setClientContact} keyboardType="phone-pad" />
            {!savedClientId && (
              <Pressable style={styles.saveClientRow} onPress={() => setSaveNewClient(v => !v)}>
                <View style={[styles.checkbox, saveNewClient && styles.checkboxOn]}>{saveNewClient && <Check size={13} color={colors.white} strokeWidth={3} />}</View>
                <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{tr('Enregistrer ce client pour la prochaine fois')}</Text>
              </Pressable>
            )}
          </Field>

          <Field label={tr('Articles')}>
            <View style={{ gap: spacing.sm }}>
              {lines.map(l => (
                <View key={l.id} style={[styles.lineCard, shadow.sm]}>
                  <Text style={[text.label, { color: badLine === l.id && !l.description.trim() ? colors.terre : colors.textMuted }]}>{tr('DESCRIPTION (CE QUE VOUS FACTUREZ)')}</Text>
                  <TextInput
                    style={[styles.lineDesc, badLine === l.id && !l.description.trim() && { borderColor: colors.terre }]}
                    placeholder={tr('Ex. : Installation électrique')}
                    placeholderTextColor={colors.textMuted}
                    value={l.description}
                    onChangeText={t => { updateLine(l.id, { description: t }); if (badLine === l.id) setBadLine(null); }}
                  />
                  <View style={styles.lineRow}>
                    <TextInput
                      style={styles.lineQty}
                      placeholder={tr('Qté')}
                      placeholderTextColor={colors.textMuted}
                      value={l.quantity}
                      onChangeText={t => updateLine(l.id, { quantity: t })}
                      keyboardType="numeric"
                    />
                    <Text style={[text.small, { color: colors.textMuted }]}>{tr('×')}</Text>
                    <TextInput
                      style={styles.linePrice}
                      placeholder={tr('Prix unitaire')}
                      placeholderTextColor={colors.textMuted}
                      value={l.unitPrice}
                      onChangeText={t => updateLine(l.id, { unitPrice: t })}
                      keyboardType="numeric"
                    />
                    <Pressable onPress={() => removeLine(l.id)} hitSlop={8} disabled={lines.length === 1}>
                      <Trash2 size={17} color={lines.length === 1 ? colors.border : colors.terre} />
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
            <Pressable style={styles.addLine} onPress={() => setLines(ls => [...ls, newLine()])}>
              <Plus size={16} color={colors.vert} />
              <Text style={[text.small, { color: colors.vert }]}>{tr('Ajouter un article')}</Text>
            </Pressable>
          </Field>

          <Field label={tr('Réduction (facultatif)')}>
            <View style={styles.discountRow}>
              <TextInput style={[styles.input, styles.discountInput]} placeholder={tr('% sur le total')} placeholderTextColor={colors.textMuted} value={discountPct} onChangeText={setDiscountPct} keyboardType="numeric" />
              <TextInput style={[styles.input, styles.discountInput]} placeholder={tr('Montant fixe (F)')} placeholderTextColor={colors.textMuted} value={discountFlat} onChangeText={setDiscountFlat} keyboardType="numeric" />
            </View>
          </Field>

          <Field label={tr('Échéance (facultatif)')}>
            <View style={styles.dueChips}>
              {[
                { key: 'none' as const, label: tr('Aucune') },
                ...DUE_DAYS.map(d => ({ key: d, label: tr('{n} jours', { n: d }) })),
                { key: 'custom' as const, label: tr('Autre date') },
              ].map(c => (
                <Pressable key={c.key} style={[styles.dueChip, dueChoice === c.key && styles.dueChipOn]} onPress={() => { setDueChoice(c.key); setError(''); }}>
                  <Text style={[text.small, { color: dueChoice === c.key ? colors.white : colors.encre }]}>{c.label}</Text>
                </Pressable>
              ))}
            </View>
            {dueChoice === 'custom' && (
              <TextInput
                style={styles.input}
                placeholder={tr('JJ/MM/AAAA')}
                placeholderTextColor={colors.textMuted}
                value={dueText}
                onChangeText={t => { setDueText(formatDateInput(t)); setError(''); }}
                keyboardType="numeric"
                maxLength={10}
              />
            )}
            {!!dueDate && (
              <Text style={[text.small, { color: colors.textMuted }]}>
                {tr('À payer au plus tard le {date}', { date: dueDate.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }) })}
              </Text>
            )}
          </Field>

          <Field label={tr('Personnaliser')}>
            <View style={styles.customizeRow}>
              <Pressable style={styles.logoPicker} onPress={pickLogo} disabled={uploadingLogo}>
                {logoUrl
                  ? <Image source={{ uri: logoUrl }} style={styles.logoImg} resizeMode="contain" />
                  : <Camera size={20} color={colors.textMuted} />}
              </Pressable>
              <View style={styles.colorSwatches}>
                {BRAND_COLORS.map(c => (
                  <Pressable
                    key={c}
                    style={[styles.swatch, { backgroundColor: c }, brandColor === c && styles.swatchActive]}
                    onPress={() => pickColor(c)}
                  >
                    {brandColor === c && <Check size={14} color={colors.white} />}
                  </Pressable>
                ))}
              </View>
            </View>
          </Field>

          <Field label={tr('Modèle')}>
            <View style={styles.templateRow}>
              {TEMPLATES.map(t => (
                <Pressable key={t.key} style={styles.templatePreviewWrap} onPress={() => setTemplate(t.key)}>
                  <TemplatePreview kind={t.key} color={brandColor} logoUrl={logoUrl} selected={template === t.key} />
                  <Text style={[text.small, { color: template === t.key ? colors.encre : colors.textMuted, marginTop: 6, textAlign: 'center' }]}>{t.label}</Text>
                </Pressable>
              ))}
            </View>
          </Field>

          <View style={[styles.totalsCard, shadow.card]}>
            <View style={styles.totalRow}>
              <Text style={[text.small, { color: colors.textMuted }]}>{tr('Sous-total')}</Text>
              <Text style={[text.bodyMd, { color: colors.encre }]}>{totals.subtotal.toLocaleString(locale())} {tr('F')}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={[text.h3, { color: colors.encre }]}>{tr('Total')}</Text>
              <Text style={[text.h3, { color: colors.vert }]}>{totals.total.toLocaleString(locale())} {tr('F')}</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        {/* Next to the button, so it is seen wherever the form is scrolled to */}
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Button label={creating ? tr('Création…') : tr('Créer la facture')} onPress={createInvoice} loading={creating} />
      </View>
      <ClientPicker visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={applyClient} />
    </SafeAreaView>
  );
}

function TemplatePreview({ kind, color, logoUrl, selected }: {
  kind: SevigoInvoiceTemplate; color: string; logoUrl: string | null; selected: boolean;
}) {
  return (
    <View style={[styles.preview, selected && { borderColor: color, borderWidth: 2 }]}>
      {kind === 'classic' && (
        <>
          <View style={[styles.previewHeaderBar, { backgroundColor: colors.encre }]}>
            <PreviewLogo logoUrl={logoUrl} tint={colors.creme} />
          </View>
          <View style={styles.previewLines}>
            <View style={[styles.previewLine, { width: '70%' }]} />
            <View style={[styles.previewLine, { width: '50%' }]} />
            <View style={[styles.previewLine, { width: '60%', backgroundColor: color }]} />
          </View>
        </>
      )}
      {kind === 'modern' && (
        <>
          <View style={[styles.previewHeaderBar, { backgroundColor: color, borderRadius: 8 }]}>
            <PreviewLogo logoUrl={logoUrl} tint={colors.white} />
          </View>
          <View style={styles.previewLines}>
            <View style={[styles.previewLine, { width: '80%' }]} />
            <View style={[styles.previewLine, { width: '55%' }]} />
            <View style={[styles.previewLine, { width: '40%', backgroundColor: color }]} />
          </View>
        </>
      )}
      {kind === 'minimal' && (
        <>
          <View style={styles.previewMinimalHead}>
            <PreviewLogo logoUrl={logoUrl} tint={color} small />
            <View style={[styles.previewMinimalLine, { backgroundColor: color }]} />
          </View>
          <View style={styles.previewLines}>
            <View style={[styles.previewLine, { width: '90%', backgroundColor: '#EEE' }]} />
            <View style={[styles.previewLine, { width: '65%', backgroundColor: '#EEE' }]} />
          </View>
        </>
      )}
    </View>
  );
}

function PreviewLogo({ logoUrl, tint, small }: { logoUrl: string | null; tint: string; small?: boolean }) {
  const size = small ? 14 : 18;
  if (logoUrl) return <Image source={{ uri: logoUrl }} style={{ width: size, height: size, borderRadius: 3 }} resizeMode="cover" />;
  return <View style={{ width: size, height: size, borderRadius: 3, backgroundColor: tint, opacity: 0.85 }} />;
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
  saveClientRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  checkbox: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: colors.vert, borderColor: colors.vert },
  savedClientBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: '#F2FBF6', borderWidth: 1, borderColor: colors.vert, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: 8 },
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  back: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, gap: spacing.xl, paddingBottom: spacing.xl },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', borderRadius: radii.lg, paddingHorizontal: spacing.lg, height: 48, ...text.body, color: colors.encre, ...shadow.sm },
  lineCard: { backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)' },
  lineDesc: { ...text.body, color: colors.encre, height: 44, backgroundColor: colors.surface, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lineQty: { width: 50, height: 36, backgroundColor: colors.surface, borderRadius: radii.sm, textAlign: 'center', color: colors.encre, ...text.small },
  linePrice: { flex: 1, height: 36, backgroundColor: colors.surface, borderRadius: radii.sm, paddingHorizontal: spacing.md, color: colors.encre, ...text.small },
  addLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, justifyContent: 'center', height: 40, marginTop: spacing.sm },
  discountRow: { flexDirection: 'row', gap: spacing.md },
  discountInput: { flex: 1, minWidth: 0 },
  dueChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  dueChip: { paddingHorizontal: spacing.md, height: 34, borderRadius: radii.pill, backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(6,41,31,0.05)', alignItems: 'center', justifyContent: 'center' },
  dueChipOn: { backgroundColor: colors.encre, borderColor: colors.encre },
  customizeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logoPicker: { width: 52, height: 52, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoImg: { width: '100%', height: '100%' },
  colorSwatches: { flexDirection: 'row', gap: spacing.sm, flex: 1, flexWrap: 'wrap' },
  swatch: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  swatchActive: { borderColor: colors.encre },
  templateRow: { flexDirection: 'row', gap: spacing.md },
  templatePreviewWrap: { flex: 1 },
  preview: { height: 100, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(6,41,31,0.08)', padding: spacing.sm, gap: spacing.sm, overflow: 'hidden' },
  previewHeaderBar: { height: 22, borderRadius: 4, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  previewLines: { gap: 5, paddingTop: 2 },
  previewLine: { height: 5, borderRadius: 2, backgroundColor: '#E7E2D6' },
  previewMinimalHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  previewMinimalLine: { flex: 1, height: 2, borderRadius: 1 },
  totalsCard: { backgroundColor: colors.white, borderRadius: radii.xl, padding: spacing.lg, gap: spacing.sm },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  error: { color: colors.terre, fontSize: 14, textAlign: 'center', marginBottom: spacing.sm },
  footer: { padding: spacing.xl, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.creme },
});
