// Sèvi Go — write an invoice: who, what, when. The total and the button stay
// in view: beside the form on a wide screen, under it otherwise.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Check, ChevronDown, ChevronUp, Palette, Plus, Tag, Trash2, Users } from 'lucide-react-native';
import { colors, text, radii, spacing, tapArea } from '../../src/theme/tokens';
import { useLayout } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { ClientPicker } from '../../src/components/ClientPicker';
import { BrandPicker } from '../../src/components/sevigo/BrandPicker';
import { Card, Choice, Field, MiniButton, ScreenHeader, TextField, plain, s, type } from '../../src/components/sevigo/kit';
import {
  fetchSevigoBusinessProfile, saveSevigoBusinessProfile, createSevigoInvoice, fetchSevigoUsage,
} from '../../src/lib/sevigo/api';
import { uploadDocument } from '../../src/lib/api';
import { pickFile } from '../../src/lib/pickFile';
import { computeInvoiceTotals, nextInvoiceFee, planById } from '../../src/lib/sevigo/types';
import type { SevigoInvoiceTemplate, SevigoLineItem, SevigoUsage } from '../../src/lib/sevigo/types';
import { DraftLine, clearInvoiceDraft, getInvoiceDraft, keepInvoiceDraft } from '../../src/lib/sevigo/draft';
import { longDate, money, toDecimal, toInt, typedAmount } from '../../src/lib/sevigo/format';
import { fetchClients, findOrCreateClient, SevigoClient } from '../../src/lib/sevigo/clients';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

const TEMPLATES: { key: SevigoInvoiceTemplate; label: string }[] = [
  { key: 'classic', get label() { return tr('Classique'); } },
  { key: 'modern', get label() { return tr('Moderne'); } },
  { key: 'minimal', get label() { return tr('Minimal'); } },
];

const DUE_DAYS = [7, 15, 30];

// Digits become JJ/MM/AAAA as they are typed: the Android number pad has no slash.
function formatDateInput(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

// A due date lasts until the end of that day. Rejects dates that don't exist
// (31/02) and dates already over.
function parseDueDate(v: string): Date | null {
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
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

// What is wrong, and where: the message is shown under the field itself.
type Problem = { field: string; message: string };

export default function NewInvoice() {
  const { inset, content } = useLayout('list');
  const beside = content >= 760;
  const router = useRouter();
  const { clientId: clientIdParam } = useLocalSearchParams<{ clientId?: string }>();
  const [kept, setKept] = useState(getInvoiceDraft); // read once, when the form opens
  const [savedClientId, setSavedClientId] = useState(kept?.savedClientId);
  const [saveNewClient, setSaveNewClient] = useState(kept?.saveNewClient ?? true);
  const [clientName, setClientName] = useState(kept?.clientName ?? '');
  const [clientEmail, setClientEmail] = useState(kept?.clientEmail ?? '');
  const [clientContact, setClientContact] = useState(kept?.clientContact ?? '');
  const [lines, setLines] = useState<DraftLine[]>(() => kept?.lines ?? [newLine()]);
  const [discountPct, setDiscountPct] = useState(kept?.discountPct ?? '');
  const [discountFlat, setDiscountFlat] = useState(kept?.discountFlat ?? '');
  const [discountOpen, setDiscountOpen] = useState(!!(kept?.discountPct || kept?.discountFlat));
  const [dueChoice, setDueChoice] = useState<'none' | 'custom' | number>(kept?.dueChoice ?? 'none');
  const [dueText, setDueText] = useState(kept?.dueText ?? '');
  const [template, setTemplate] = useState<SevigoInvoiceTemplate>(kept?.template ?? 'classic');
  const [lookOpen, setLookOpen] = useState(false);

  const [clients, setClients] = useState<SevigoClient[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [brandColor, setBrandColor] = useState(colors.vert);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [usage, setUsage] = useState<SevigoUsage | null>(null);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const scroll = useRef<ScrollView>(null);
  const top = useRef<Record<string, number>>({});

  useEffect(() => {
    keepInvoiceDraft({ savedClientId, saveNewClient, clientName, clientEmail, clientContact, lines, discountPct, discountFlat, dueChoice, dueText, template });
  }, [savedClientId, saveNewClient, clientName, clientEmail, clientContact, lines, discountPct, discountFlat, dueChoice, dueText, template]);

  useEffect(() => {
    fetchClients().then(list => {
      setClients(list);
      // Opened from a client's page. Used once: coming back later must not
      // replace the client chosen since.
      const c = clientIdParam && list.find(x => x.id === clientIdParam);
      if (c) { applyClient(c); router.setParams({ clientId: undefined } as any); }
    }).catch(reportError);
    fetchSevigoUsage().then(setUsage).catch(reportError);
    fetchSevigoBusinessProfile().then(p => {
      if (!p) return;
      setLogoUrl(p.logoUrl ?? null);
      if (p.brandColor) setBrandColor(p.brandColor);
    }).catch(reportError);
  }, []);

  function applyClient(c: SevigoClient | null) {
    setPickerOpen(false);
    setSavedClientId(c?.id);
    if (c) { setClientName(c.name); setClientEmail(c.email ?? ''); setClientContact(c.phone ?? ''); setProblem(null); }
  }

  function startOver() {
    clearInvoiceDraft();
    setKept(null); applyClient(null);
    setClientName(''); setClientEmail(''); setClientContact(''); setSaveNewClient(true);
    setLines([newLine()]); setDiscountPct(''); setDiscountFlat(''); setDiscountOpen(false);
    setDueChoice('none'); setDueText(''); setTemplate('classic'); setProblem(null);
  }

  // Saved clients that match what is being typed, so nobody is entered twice.
  const typed = plain(clientName.trim());
  const suggestions = savedClientId || typed.length < 2 ? [] : clients.filter(c => plain(c.name).includes(typed)).slice(0, 3);

  const items: SevigoLineItem[] = useMemo(() => lines
    .filter(l => l.description.trim())
    .map(l => ({ id: l.id, description: l.description.trim(), quantity: toDecimal(l.quantity), unitPrice: toInt(l.unitPrice) })), [lines]);

  // The total counts a line as soon as it has a price, even before its description.
  const priced = lines.map(l => ({ id: l.id, description: l.description, quantity: toDecimal(l.quantity), unitPrice: toInt(l.unitPrice) }));
  const totals = computeInvoiceTotals(priced, toDecimal(discountPct) || undefined, toInt(discountFlat) || undefined);
  const dueDate = dueChoice === 'none' ? null : dueChoice === 'custom' ? parseDueDate(dueText) : dueInDays(dueChoice);
  const fee = usage ? nextInvoiceFee(usage) : 0;

  function updateLine(id: string, patch: Partial<DraftLine>) {
    setLines(ls => ls.map(l => l.id === id ? { ...l, ...patch } : l));
    setProblem(null);
  }

  // Logo and colour belong to the business, not to this invoice: saved at once.
  async function pickLogo() {
    const file = await pickFile();
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadDocument(file.blob, 'sevigo-logos', file.name);
      setLogoUrl(url);
      await saveSevigoBusinessProfile({ logoUrl: url });
    } catch (e: any) {
      setProblem({ field: 'look', message: e.message ?? tr('Échec du téléversement du logo.') });
    } finally {
      setUploadingLogo(false);
    }
  }
  function pickColor(c: string) {
    setBrandColor(c);
    saveSevigoBusinessProfile({ brandColor: c }).catch(reportError);
  }

  function validate(): Problem | null {
    if (!clientName.trim()) return { field: 'client', message: tr('Indiquez le nom du client.') };
    // Extra lines left empty are ignored.
    const used = lines.filter(l => l.description.trim() || toInt(l.unitPrice) > 0);
    for (const l of used.length ? used : lines.slice(0, 1)) {
      if (!l.description.trim()) return { field: `${l.id}:description`, message: tr('Écrivez ce que vous facturez.') };
      if (toDecimal(l.quantity) <= 0) return { field: `${l.id}:quantity`, message: tr('Plus que 0') };
      if (toInt(l.unitPrice) <= 0) return { field: `${l.id}:unitPrice`, message: tr('Indiquez le prix.') };
    }
    if (toDecimal(discountPct) > 100) return { field: 'discount', message: tr('La réduction ne peut pas dépasser 100 %.') };
    if (totals.total <= 0) return { field: 'discount', message: tr('Le total de la facture doit être supérieur à 0 F.') };
    if (dueChoice === 'custom' && !dueDate) return { field: 'due', message: tr("Indiquez une date d'échéance valide au format JJ/MM/AAAA, aujourd'hui ou plus tard.") };
    return null;
  }

  async function createInvoice() {
    const p = validate();
    setProblem(p);
    if (p) {
      if (p.field === 'discount') setDiscountOpen(true);
      const at = top.current[p.field.split(':')[0]] ?? (p.field.includes(':') ? top.current.lines : undefined);
      if (at !== undefined) scroll.current?.scrollTo({ y: Math.max(0, at - 12), animated: true });
      return;
    }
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
      clearInvoiceDraft();
      // A generation fee locks the invoice until paid: it opens on the payment.
      router.replace({
        pathname: '/sevigo/invoice/[id]',
        params: { id: invoice.id, created: '1', ...(invoice.status === 'pending_fee' ? { pay: '1' } : {}) },
      });
    } catch (e: any) {
      setProblem({ field: 'create', message: e.message ?? tr('Échec de la création de la facture.') });
    } finally {
      setCreating(false);
    }
  }

  const errorOf = (field: string) => (problem?.field === field ? problem.message : undefined);
  const place = (key: string) => (e: { nativeEvent: { layout: { y: number } } }) => { top.current[key] = e.nativeEvent.layout.y; };
  const reduced = totals.subtotal - totals.total;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Nouvelle facture')} back="always" />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={[{ flex: 1 }, beside && [styles.columns, inset]]}>
          <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={[s.scroll, beside ? { paddingHorizontal: 3 } : inset]} keyboardShouldPersistTaps="handled">
            {kept && (
              <View style={styles.kept}>
                <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{tr('Votre facture en cours a été gardée.')}</Text>
                <Pressable accessibilityRole="button" style={tapArea} onPress={startOver}><Text style={[type.field, { color: colors.vertDark }]}>{tr('Recommencer')}</Text></Pressable>
              </View>
            )}

            <View onLayout={place('client')}>
              <Card style={styles.section}>
                <View style={styles.sectionHead}>
                  <Text role="heading" style={type.section}>{tr('Client')}</Text>
                  {clients.length > 0 && (
                    <Pressable accessibilityRole="button" style={styles.link} onPress={() => setPickerOpen(true)}>
                      <Users size={17} color={colors.vertDark} />
                      <Text style={[type.field, { color: colors.vertDark }]}>{tr('Mes clients')}</Text>
                    </Pressable>
                  )}
                </View>
                <TextField
                  label={tr('Nom')} placeholder={tr('Nom du client / entreprise')} value={clientName} error={errorOf('client')}
                  // Another name is another client: the saved one is no longer the one invoiced.
                  onChangeText={t => { setClientName(t); setSavedClientId(undefined); setProblem(null); }}
                />
                {suggestions.length > 0 && (
                  <View style={styles.suggestions}>
                    {suggestions.map((c, i) => (
                      <Pressable key={c.id} accessibilityRole="button" style={({ pressed }) => [styles.suggestion, i > 0 && styles.line, pressed && { backgroundColor: colors.surface }]} onPress={() => applyClient(c)}>
                        <Text style={[text.bodyMd, { color: colors.encre, flexShrink: 1 }]} numberOfLines={1}>{c.name}</Text>
                        <Text style={type.meta} numberOfLines={1}>{c.phone ?? c.email ?? ''}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                <View style={styles.pair}>
                  <TextField fieldStyle={styles.half} label={tr('Téléphone')} placeholder={tr('Pour WhatsApp et mobile money')} value={clientContact} onChangeText={setClientContact} keyboardType="phone-pad" />
                  <TextField fieldStyle={styles.half} label={tr('E-mail')} placeholder={tr('Facultatif')} value={clientEmail} onChangeText={setClientEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
                </View>
                {!savedClientId && (
                  <Pressable role="checkbox" aria-checked={saveNewClient} style={styles.checkRow} onPress={() => setSaveNewClient(v => !v)}>
                    <View style={[styles.checkbox, saveNewClient && styles.checkboxOn]}>{saveNewClient && <Check size={14} color={colors.white} strokeWidth={3} />}</View>
                    <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{tr('Enregistrer ce client pour la prochaine fois')}</Text>
                  </Pressable>
                )}
              </Card>
            </View>

            <View onLayout={place('lines')}>
              <Card style={styles.section}>
                <Text role="heading" style={type.section}>{tr('Ce que vous facturez')}</Text>
                {lines.map((l, i) => (
                  <View key={l.id} style={[styles.item, i > 0 && styles.itemNext]}>
                    <TextField
                      label={lines.length > 1 ? tr('Article {n}', { n: i + 1 }) : tr('Description')} placeholder={tr('Ex. : Installation électrique')}
                      value={l.description} error={errorOf(`${l.id}:description`)} onChangeText={t => updateLine(l.id, { description: t })}
                    />
                    <View style={styles.amounts}>
                      <TextField
                        fieldStyle={{ width: 84 }} style={{ textAlign: 'center' }} label={tr('Quantité')} value={l.quantity} error={errorOf(`${l.id}:quantity`)}
                        onChangeText={t => updateLine(l.id, { quantity: t })} keyboardType="decimal-pad" selectTextOnFocus
                      />
                      <TextField
                        fieldStyle={{ flex: 1, minWidth: 0 }} label={tr('Prix unitaire (F)')} placeholder="0" value={l.unitPrice} error={errorOf(`${l.id}:unitPrice`)}
                        onChangeText={t => updateLine(l.id, { unitPrice: typedAmount(t) })} keyboardType="number-pad"
                      />
                      {lines.length > 1 && (
                        <Pressable accessibilityRole="button" accessibilityLabel={tr('Supprimer l’article {n}', { n: i + 1 })} style={styles.remove} onPress={() => { setLines(ls => ls.filter(x => x.id !== l.id)); setProblem(null); }}>
                          <Trash2 size={19} color={colors.terreDark} />
                        </Pressable>
                      )}
                    </View>
                    {/* With several lines or several units, what this one adds up to */}
                    {(lines.length > 1 || toDecimal(l.quantity) !== 1) && toInt(l.unitPrice) > 0 && (
                      <View style={styles.sumRow}>
                        <Text style={type.meta}>{l.quantity || 0} × {money(toInt(l.unitPrice))}</Text>
                        <Text style={type.amount}>{money(Math.round(toDecimal(l.quantity) * toInt(l.unitPrice)))}</Text>
                      </View>
                    )}
                  </View>
                ))}
                <MiniButton icon={Plus} label={tr('Ajouter un article')} onPress={() => setLines(ls => [...ls, newLine()])} />
              </Card>
            </View>

            <View onLayout={place('due')}>
              <Card style={styles.section}>
                <Text role="heading" style={type.section}>{tr('Date limite de paiement')}</Text>
                <Choice
                  label={tr('Date limite de paiement')} value={dueChoice} onChange={k => { setDueChoice(k); setProblem(null); }}
                  options={[
                    { key: 'none', label: tr('Aucune') },
                    ...DUE_DAYS.map(d => ({ key: d, label: tr('{n} jours', { n: d }) })),
                    { key: 'custom', label: tr('Autre date') },
                  ]}
                />
                {dueChoice === 'custom' && (
                  <TextField label={tr('Date')} placeholder={tr('JJ/MM/AAAA')} value={dueText} error={errorOf('due')} onChangeText={t => { setDueText(formatDateInput(t)); setProblem(null); }} keyboardType="number-pad" maxLength={10} />
                )}
                {!!dueDate && <Text style={type.meta}>{tr('À payer au plus tard le {date}', { date: longDate(dueDate) })}</Text>}
              </Card>
            </View>

            <View onLayout={place('discount')}>
              <Fold icon={Tag} title={tr('Réduction')} value={reduced > 0 ? `−${money(Math.round(reduced))}` : tr('Facultatif')} open={discountOpen} onToggle={() => setDiscountOpen(v => !v)}>
                <View style={styles.pair}>
                  <TextField fieldStyle={styles.half} label={tr('En pourcentage (%)')} placeholder="0" value={discountPct} onChangeText={t => { setDiscountPct(t); setProblem(null); }} keyboardType="decimal-pad" />
                  <TextField fieldStyle={styles.half} label={tr('En montant (F)')} placeholder="0" value={discountFlat} onChangeText={t => { setDiscountFlat(typedAmount(t)); setProblem(null); }} keyboardType="number-pad" />
                </View>
                {!!errorOf('discount') && <Text style={s.fieldError}>{errorOf('discount')}</Text>}
              </Fold>
            </View>

            <Fold icon={Palette} title={tr('Apparence')} value={tr('Logo, couleur, modèle')} open={lookOpen} onToggle={() => setLookOpen(v => !v)}>
              <BrandPicker logoUrl={logoUrl} onLogo={pickLogo} uploading={uploadingLogo} color={brandColor} onColor={pickColor} />
              <Text style={type.meta}>{tr('Le logo et la couleur servent pour toutes vos factures.')}</Text>
              {!!errorOf('look') && <Text style={s.fieldError}>{errorOf('look')}</Text>}
              <Field label={tr('Modèle')}>
                <View role="radiogroup" aria-label={tr('Modèle')} style={{ flexDirection: 'row', gap: spacing.md }}>
                  {TEMPLATES.map(t => (
                    <Pressable key={t.key} role="radio" aria-checked={template === t.key} style={{ flex: 1, gap: 6, maxWidth: 170 }} onPress={() => setTemplate(t.key)}>
                      <TemplatePreview kind={t.key} color={brandColor} selected={template === t.key} />
                      <Text style={[type.field, { textAlign: 'center' }, template !== t.key && { color: colors.textMuted }]}>{t.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </Field>
            </Fold>
          </ScrollView>

          <View style={beside ? styles.aside : [styles.footer, inset]}>
            {beside && <Text role="heading" style={type.section}>{tr('Résumé')}</Text>}
            {beside && (priced.some(p => p.unitPrice > 0) || reduced > 0) && (
              <View style={{ gap: spacing.sm }}>
                {priced.filter(p => p.unitPrice > 0).map(p => (
                  <View key={p.id} style={styles.sumRow}>
                    <Text style={[type.meta, { flex: 1 }]} numberOfLines={1}>{p.quantity} × {p.description || tr('Article')}</Text>
                    <Text style={[type.meta, { color: colors.encre }]}>{money(Math.round(p.quantity * p.unitPrice))}</Text>
                  </View>
                ))}
                {reduced > 0 && (
                  <View style={styles.sumRow}><Text style={[type.meta, { flex: 1 }]}>{tr('Réduction')}</Text><Text style={[type.meta, { color: colors.terreDark }]}>−{money(Math.round(reduced))}</Text></View>
                )}
              </View>
            )}
            <View style={[styles.sumRow, beside && styles.asideTotal]}>
              <Text style={[text.bodyMd, { color: colors.encre }]}>{tr('Total')}</Text>
              <Text style={type.figure}>{money(totals.total)}</Text>
            </View>
            {fee > 0 && usage && (
              <Text style={[type.meta, { color: colors.encre }]}>
                {tr('Vos {n} factures incluses ce mois-ci sont utilisées : celle-ci coûtera {fee}.', { n: planById(usage.planId).includedInvoices ?? 0, fee: money(fee) })}
              </Text>
            )}
            {/* Next to the button, so it is seen wherever the form is scrolled to */}
            {!!problem && <Text accessibilityLiveRegion="polite" style={s.fieldError}>{problem.field === 'create' ? problem.message : tr('Il manque une information : {what}', { what: problem.message })}</Text>}
            <Button label={creating ? tr('Création…') : tr('Créer la facture')} onPress={createInvoice} loading={creating} />
          </View>
        </View>
      </KeyboardAvoidingView>
      <ClientPicker visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={applyClient} />
    </SafeAreaView>
  );
}

/** What most invoices don't need, one line until it is wanted. */
function Fold({ icon: Icon, title, value, open, onToggle, children }: {
  icon: typeof Tag; title: string; value: string; open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return (
    <Card style={{ padding: 0 }}>
      <Pressable accessibilityRole="button" aria-expanded={open} style={styles.foldHead} onPress={onToggle}>
        <Icon size={19} color={colors.vertDark} />
        <Text style={[text.bodyMd, { color: colors.encre }]}>{title}</Text>
        <Text style={[type.meta, { flex: 1, textAlign: 'right' }]} numberOfLines={1}>{value}</Text>
        {open ? <ChevronUp size={18} color={colors.textMuted} /> : <ChevronDown size={18} color={colors.textMuted} />}
      </Pressable>
      {open && <View style={styles.foldBody}>{children}</View>}
    </Card>
  );
}

/** The printed page in small: see documentHtml in src/lib/sevigo/document.ts. */
function TemplatePreview({ kind, color, selected }: { kind: SevigoInvoiceTemplate; color: string; selected: boolean }) {
  const accent = kind === 'minimal' ? colors.encre : color;
  const bar = (width: `${number}%`, backgroundColor = '#E7E2D6', height = 5) => <View style={{ width, height, borderRadius: 2, backgroundColor }} />;
  return (
    <View style={[styles.preview, selected && { borderColor: colors.encre, borderWidth: 2, padding: 9 }]}>
      <View style={styles.sumRow}>{bar('30%', '#CFC9BA', 8)}{bar('26%', accent, 8)}</View>
      {bar('100%', kind === 'minimal' ? '#CFC9BA' : accent, kind === 'minimal' ? 1 : 3)}
      {bar('100%', kind === 'modern' ? accent : '#E7E2D6', kind === 'modern' ? 10 : 5)}
      {bar('80%')}{bar('65%')}
      <View style={{ alignItems: 'flex-end' }}>{bar('44%', accent, kind === 'modern' ? 12 : 7)}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: spacing.xl },
  section: { gap: spacing.lg },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, ...tapArea },
  kept: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.md, paddingHorizontal: spacing.lg, minHeight: 48 },
  suggestions: { marginTop: -spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  suggestion: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 48, paddingHorizontal: spacing.md, backgroundColor: colors.white },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  half: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, marginVertical: -spacing.sm },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: '#CFC9BA', backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: colors.vertDark, borderColor: colors.vertDark },
  item: { gap: spacing.md },
  itemNext: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  amounts: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  remove: { width: 48, height: 48, marginTop: 26, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg },
  foldBody: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.lg },
  preview: { height: 104, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, padding: 10, gap: 7, overflow: 'hidden' },
  aside: { width: 340, alignSelf: 'flex-start', backgroundColor: colors.white, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.xl, gap: spacing.lg },
  asideTotal: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  footer: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white },
});
