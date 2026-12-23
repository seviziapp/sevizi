// Sèvi Go — client file (every plan): save clients once, then sell to them
// and invoice them again later, with their full purchase history.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Linking, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ChevronRight, FileText, Mail, MessageCircle, Pencil, Phone, Plus, Store, Trash2, Users } from 'lucide-react-native';
import { colors, text, spacing } from '../../src/theme/tokens';
import { Button } from '../../src/components/Button';
import {
  Column, DataList, Empty, Field, Figure, Figures, Initial, ListRow, LoadError, MiniButton, Panel, ScreenHeader, SearchField, TextField, s, type, useSearch,
} from '../../src/components/sevigo/kit';
import { fetchSevigoUsage } from '../../src/lib/sevigo/api';
import { planById } from '../../src/lib/sevigo/types';
import { alert } from '../../src/lib/alert';
import { fetchClients, saveClient, deleteClient, fetchClientHistory, SevigoClient, ClientPurchase } from '../../src/lib/sevigo/clients';
import { money, shortDate } from '../../src/lib/sevigo/format';
import { openWhatsApp } from '../../src/lib/sevigo/whatsapp';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

type Draft = { id?: string; name: string; phone: string; email: string; address: string; notes: string };
const EMPTY: Draft = { name: '', phone: '', email: '', address: '', notes: '' };

const openLink = (url: string) => { if (Platform.OS === 'web') window.open(url, '_self'); else Linking.openURL(url).catch(reportError); };

const COLUMNS = (): Column<SevigoClient>[] => [
  { key: 'name', label: tr('Nom'), flex: 1.4, render: c => <View style={styles.nameCell}><Initial name={c.name} size={36} /><Text style={[text.bodyMd, { color: colors.encre, flexShrink: 1 }]} numberOfLines={1}>{c.name}</Text></View> },
  { key: 'phone', label: tr('Téléphone'), width: 160, render: c => <Text style={type.meta} numberOfLines={1}>{c.phone ?? '–'}</Text> },
  { key: 'email', label: tr('E-mail'), extra: true, render: c => <Text style={type.meta} numberOfLines={1}>{c.email ?? '–'}</Text> },
  { key: 'open', label: '', width: 20, render: () => <ChevronRight size={18} color={colors.textMuted} /> },
];

export default function Clients() {
  const router = useRouter();
  // The till is an Unlimited feature; the client list itself is for every plan.
  const [hasPos, setHasPos] = useState(false);
  const [clients, setClients] = useState<SevigoClient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<SevigoClient | null>(null);
  const [history, setHistory] = useState<ClientPurchase[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    fetchClients().then(c => { setClients(c); setFailed(false); }).catch(e => { reportError(e); setFailed(true); });
  }, []);
  const load = useCallback(() => {
    refresh();
    fetchSevigoUsage().then(u => setHasPos(planById(u.planId).hasPos)).catch(reportError);
    // Nothing stays open behind another screen.
    return () => { setOpen(null); setDraft(null); };
  }, []);
  useFocusEffect(load);

  const shown = useSearch(clients ?? [], search, c => `${c.name} ${c.phone ?? ''} ${c.email ?? ''}`);

  function show(c: SevigoClient) {
    setOpen(c); setHistory(null);
    fetchClientHistory(c.id).then(setHistory).catch(e => { reportError(e); setHistory([]); });
  }
  function edit(d: Draft) { setError(''); setDraft(d); }

  async function submit() {
    if (!draft) return;
    if (!draft.name.trim()) { setError(tr('Indiquez le nom du client.')); return; }
    setSaving(true); setError('');
    try {
      const saved = await saveClient(draft);
      setDraft(null);
      if (open) setOpen(saved);
      refresh();
    } catch (e: any) { setError(e.message ?? tr("Échec de l'enregistrement.")); }
    finally { setSaving(false); }
  }

  function confirmDelete(c: SevigoClient) {
    alert(tr('Supprimer ce client'), tr('« {name} » sera retiré de votre fichier. Ses ventes et factures passées sont conservées.', { name: c.name }), [
      { text: tr('Annuler'), style: 'cancel' },
      { text: tr('Supprimer'), style: 'destructive', onPress: async () => {
        try { await deleteClient(c.id); setOpen(null); refresh(); } catch (e: any) { alert(tr('Erreur'), e.message); }
      } },
    ]);
  }

  const spent = (history ?? []).filter(h => h.counted).reduce((t, h) => t + h.total, 0);
  const add = () => edit({ ...EMPTY, name: shown.length ? '' : search.trim() });

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Clients')} action={{ label: tr('Nouveau client'), icon: Plus, onPress: add }} />
      {!clients && !failed ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} /> : (
        <DataList
          top={<View style={{ paddingBottom: spacing.lg, gap: spacing.md }}>{failed && <LoadError onRetry={refresh} />}{!!clients?.length && <SearchField value={search} onChange={setSearch} placeholder={tr('Rechercher un client…')} />}</View>}
          rows={shown} keyOf={c => c.id} columns={COLUMNS()} onPress={show}
          phone={c => <ListRow lead={<Initial name={c.name} />} title={c.name} detail={c.phone || c.email || tr('Pas de contact')} end={<ChevronRight size={18} color={colors.textMuted} />} />}
          empty={!clients ? <View /> : clients.length === 0
            ? <Empty icon={Users} title={tr('Aucun client')} body={tr('Enregistrez vos clients une fois : ils seront proposés à chaque facture et à chaque vente.')} action={{ label: tr('Ajouter un client'), onPress: add }} />
            : <Empty icon={Users} title={tr('Aucun résultat.')} action={{ label: tr('Ajouter « {name} »', { name: search.trim() }), onPress: add }} />}
        />
      )}

      <Panel visible={!!open && !draft} title={open?.name ?? ''} onClose={() => setOpen(null)}>
        {open && (
          <>
            <View style={styles.actions}>
              <View style={{ width: '100%' }}><Button label={tr('Nouvelle facture')} icon={<FileText size={18} color={colors.white} />} onPress={() => router.push({ pathname: '/sevigo/new-invoice', params: { clientId: open.id } } as any)} /></View>
              {hasPos && <MiniButton style={styles.half} icon={Store} label={tr('Vendre')} onPress={() => router.push({ pathname: '/sevigo/pos', params: { clientId: open.id } } as any)} />}
              {!!open.phone && <MiniButton style={styles.half} icon={MessageCircle} label={tr('WhatsApp')} onPress={() => openWhatsApp(open.phone)} />}
              {!!open.phone && <MiniButton style={styles.half} icon={Phone} label={tr('Appeler')} onPress={() => openLink(`tel:${open.phone}`)} />}
              {!!open.email && <MiniButton style={styles.half} icon={Mail} label={tr('E-mail')} onPress={() => openLink(`mailto:${open.email}`)} />}
            </View>

            {(open.phone || open.email || open.address || open.notes) && (
              <View style={{ gap: spacing.md }}>
                {([[tr('Téléphone'), open.phone], [tr('E-mail'), open.email], [tr('Adresse'), open.address], [tr('Notes'), open.notes]] as const).map(([label, value]) => !!value && (
                  <View key={label}><Text style={type.meta}>{label}</Text><Text selectable style={[text.body, { color: colors.encre }]}>{value}</Text></View>
                ))}
              </View>
            )}

            <Figures><Figure wide label={tr('Total dépensé')} value={history ? money(spent) : '…'} detail={tr('Ventes terminées et factures payées')} /></Figures>

            <Field label={tr('Achats')}>
              {history === null ? <ActivityIndicator color={colors.vert} /> : history.length === 0 ? (
                <Text style={type.meta}>{tr('Aucun achat enregistré pour ce client.')}</Text>
              ) : (
                <View style={[s.card, { padding: 0, overflow: 'hidden' }]}>
                  {history.slice(0, 10).map((h, i) => {
                    const body = (
                      <ListRow
                        title={`${h.kind === 'sale' ? tr('Vente') : tr('Facture')} ${h.label}`}
                        detail={`${shortDate(h.createdAt)}${h.counted ? '' : ` · ${h.kind === 'sale' ? tr('Annulée') : tr('Non payée')}`}`}
                        end={<Text style={[type.amount, !h.counted && { color: colors.textMuted }]}>{money(h.total)}</Text>}
                      />
                    );
                    const row = [styles.purchase, i > 0 && styles.line];
                    // Only invoices have a page of their own.
                    return h.kind === 'invoice'
                      ? <Pressable key={h.kind + h.id} accessibilityRole="button" style={row} onPress={() => router.push({ pathname: '/sevigo/invoice/[id]', params: { id: h.id } })}>{body}</Pressable>
                      : <View key={h.kind + h.id} style={row}>{body}</View>;
                  })}
                </View>
              )}
            </Field>

            <View style={styles.actions}>
              <MiniButton style={styles.half} icon={Pencil} label={tr('Modifier')} onPress={() => edit({ id: open.id, name: open.name, phone: open.phone ?? '', email: open.email ?? '', address: open.address ?? '', notes: open.notes ?? '' })} />
              <MiniButton style={styles.half} icon={Trash2} danger label={tr('Supprimer')} onPress={() => confirmDelete(open)} />
            </View>
          </>
        )}
      </Panel>

      <Panel
        form visible={!!draft} title={draft?.id ? tr('Modifier le client') : tr('Nouveau client')} onClose={() => setDraft(null)}
        footer={<Button label={tr('Enregistrer')} onPress={submit} loading={saving} />}
      >
        {draft && (
          <>
            <TextField label={tr('Nom')} placeholder={tr('Nom du client / entreprise')} value={draft.name} error={error || undefined} onChangeText={t => { setDraft({ ...draft, name: t }); setError(''); }} maxLength={80} autoFocus={!draft.id} />
            <TextField label={tr('Téléphone')} placeholder="+228 90 00 00 00" value={draft.phone} onChangeText={t => setDraft({ ...draft, phone: t })} keyboardType="phone-pad" hint={tr('Sert à envoyer les factures sur WhatsApp.')} />
            <TextField label={tr('E-mail')} placeholder={tr('Facultatif')} value={draft.email} onChangeText={t => setDraft({ ...draft, email: t })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
            <TextField label={tr('Adresse')} placeholder={tr('Quartier, ville')} value={draft.address} onChangeText={t => setDraft({ ...draft, address: t })} />
            <TextField label={tr('Notes')} placeholder={tr('Préférences, remarques…')} value={draft.notes} onChangeText={t => setDraft({ ...draft, notes: t })} multiline maxLength={500} />
          </>
        )}
      </Panel>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, maxWidth: '100%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  half: { flexGrow: 1, flexBasis: 140 },
  purchase: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
});
