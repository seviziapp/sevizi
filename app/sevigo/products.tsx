// Sèvi Go POS — product catalogue and stock (Unlimited plan).
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Archive, Camera, ChevronRight, Package, Plus, Undo2 } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { Button } from '../../src/components/Button';
import { PosGate } from '../../src/components/PosGate';
import {
  Choice, Column, DataList, Empty, Field, ListRow, LoadError, MiniButton, Panel, Pill, ScreenHeader, SearchField, Stepper, TextField, s, type, useSearch,
} from '../../src/components/sevigo/kit';
import { alert } from '../../src/lib/alert';
import { pickFile } from '../../src/lib/pickFile';
import { uploadDocument } from '../../src/lib/api';
import { fetchProducts, saveProduct, adjustStock, archiveProduct, isLowStock, SevigoProduct } from '../../src/lib/sevigo/pos';
import { money, toInt, typedAmount } from '../../src/lib/sevigo/format';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

// openedStock: the stock when the form opened, so saving only writes it if it was changed.
type Draft = { id?: string; name: string; price: string; stock: string; threshold: string; photoUrl?: string; openedStock?: string; active: boolean };
const EMPTY: Draft = { name: '', price: '', stock: '', threshold: '5', active: true };
type Filter = 'all' | 'low' | 'archived';

export default function ProductsScreen() {
  return <PosGate title={tr('Produits & stock')}><Products /></PosGate>;
}

const Thumb = ({ p, size = 44 }: { p: { photoUrl?: string }; size?: number }) => (p.photoUrl
  ? <Image source={{ uri: p.photoUrl }} style={{ width: size, height: size, borderRadius: radii.md }} />
  : <View style={[styles.noPhoto, { width: size, height: size }]}><Package size={19} color={colors.textMuted} /></View>);

function StockPill({ p }: { p: SevigoProduct }) {
  if (!p.active) return <Pill label={tr('Archivé')} color={colors.textMuted} />;
  if (p.stock === 0) return <Pill label={tr('Épuisé')} color={colors.terreDark} />;
  return isLowStock(p) ? <Pill label={tr('Stock bas')} color={colors.terreDark} /> : null;
}

function Products() {
  const { filter: asked } = useLocalSearchParams<{ filter?: Filter }>();
  const [products, setProducts] = useState<SevigoProduct[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(asked === 'low' ? 'low' : 'all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<{ field: 'name' | 'price' | 'save'; message: string } | null>(null);

  const load = useCallback(() => { fetchProducts(true).then(p => { setProducts(p); setFailed(false); }).catch(e => { reportError(e); setFailed(true); }); }, []);
  useFocusEffect(load);

  const all = products ?? [];
  const active = all.filter(p => p.active);
  const low = active.filter(isLowStock);
  const archived = all.filter(p => !p.active);
  const shown = useSearch(filter === 'low' ? low : filter === 'archived' ? archived : active, search, p => p.name);

  function edit(d: Draft) { setError(null); setDraft(d); }
  const editProduct = (p: SevigoProduct) => edit({ id: p.id, name: p.name, price: typedAmount(String(p.price)), stock: String(p.stock), openedStock: String(p.stock), threshold: String(p.lowStockThreshold), photoUrl: p.photoUrl, active: p.active });
  const add = () => edit({ ...EMPTY });

  async function bump(p: SevigoProduct, delta: number) {
    const set = (stock: (x: SevigoProduct) => number) => setProducts(list => (list ?? []).map(x => x.id === p.id ? { ...x, stock: stock(x) } : x));
    set(x => Math.max(0, x.stock + delta)); // at once; the real count follows
    try {
      const stock = await adjustStock(p.id, delta);
      if (stock !== null) set(() => stock);
    } catch (e: any) { alert(tr('Erreur'), e.message); load(); }
  }

  async function pickPhoto() {
    const file = await pickFile();
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadDocument(file.blob, 'products', file.name);
      setDraft(d => d && { ...d, photoUrl: url });
    } catch (e: any) { setError({ field: 'save', message: e.message ?? tr("Échec de l'envoi de la photo.") }); }
    finally { setUploading(false); }
  }

  async function submit() {
    if (!draft) return;
    if (!draft.name.trim()) { setError({ field: 'name', message: tr('Indiquez le nom du produit.') }); return; }
    if (toInt(draft.price) <= 0) { setError({ field: 'price', message: tr('Indiquez le prix de vente.') }); return; }
    setSaving(true); setError(null);
    try {
      await saveProduct({
        id: draft.id, name: draft.name, price: toInt(draft.price),
        stock: !draft.id || draft.stock !== draft.openedStock ? toInt(draft.stock) : undefined,
        lowStockThreshold: toInt(draft.threshold), photoUrl: draft.photoUrl,
      });
      setDraft(null);
      load();
    } catch (e: any) { setError({ field: 'save', message: e.message ?? tr("Échec de l'enregistrement.") }); }
    finally { setSaving(false); }
  }

  async function setActive(id: string, on: boolean) {
    try {
      await archiveProduct(id, on);
      setDraft(null);
      if (archived.length === 1 && on) setFilter('all');
      load();
    } catch (e: any) { alert(tr('Erreur'), e.message); }
  }
  function confirmArchive(d: Draft) {
    alert(tr('Archiver ce produit'), tr('« {name} » ne sera plus proposé à la caisse. Les ventes passées sont conservées.', { name: d.name }), [
      { text: tr('Annuler'), style: 'cancel' },
      { text: tr('Archiver'), style: 'destructive', onPress: () => setActive(d.id!, false) },
    ]);
  }

  const columns: Column<SevigoProduct>[] = [
    { key: 'name', label: tr('Produit'), flex: 2, render: p => <View style={styles.nameCell}><Thumb p={p} size={40} /><Text style={[text.bodyMd, { color: colors.encre, flexShrink: 1 }]} numberOfLines={2}>{p.name}</Text></View> },
    { key: 'price', label: tr('Prix'), width: 110, right: true, render: p => <Text style={type.amount} numberOfLines={1}>{money(p.price)}</Text> },
    { key: 'state', label: '', width: 92, render: p => <StockPill p={p} /> },
    { key: 'stock', label: tr('Stock'), width: 134, render: p => <Stepper value={p.stock} alert={isLowStock(p)} onChange={d => bump(p, d)} /> },
  ];

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={tr('Produits')} back="phone" action={{ label: tr('Nouveau produit'), icon: Plus, onPress: add }} />
      {!products && !failed ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} /> : (
        <DataList
          top={all.length > 0 || failed ? (
            <View style={{ gap: spacing.md, paddingBottom: spacing.lg }}>
              {failed && <LoadError onRetry={load} />}
              <SearchField value={search} onChange={setSearch} placeholder={tr('Rechercher un produit…')} />
              {(low.length > 0 || archived.length > 0) && (
                <Choice
                  label={tr('Afficher')} layout="scroll" value={filter} onChange={setFilter}
                  options={[
                    { key: 'all' as Filter, label: tr('Tous'), count: active.length },
                    ...(low.length || filter === 'low' ? [{ key: 'low' as Filter, label: tr('À réapprovisionner'), count: low.length }] : []),
                    ...(archived.length || filter === 'archived' ? [{ key: 'archived' as Filter, label: tr('Archivés'), count: archived.length }] : []),
                  ]}
                />
              )}
            </View>
          ) : undefined}
          rows={shown} keyOf={p => p.id} columns={columns} onPress={editProduct}
          phone={p => (
            <ListRow
              lead={<Thumb p={p} />} title={p.name}
              detail={<View style={styles.phoneDetail}><Text style={type.meta}>{money(p.price)} · {tr('{n} en stock', { n: p.stock })}</Text><StockPill p={p} /></View>}
              end={<ChevronRight size={18} color={colors.textMuted} />}
            />
          )}
          empty={!products ? <View /> : all.length === 0
            ? <Empty icon={Package} title={tr('Aucun produit')} body={tr('Ajoutez ce que vous vendez : la caisse s’en sert et le stock baisse à chaque vente.')} action={{ label: tr('Ajouter un produit'), onPress: add }} />
            : <Empty icon={Package} title={filter === 'low' && !search ? tr('Rien à réapprovisionner') : tr('Aucun résultat.')} action={{ label: tr('Tout afficher'), onPress: () => { setSearch(''); setFilter('all'); } }} />}
        />
      )}

      <Panel
        form visible={!!draft} title={draft?.id ? tr('Modifier le produit') : tr('Nouveau produit')} onClose={() => setDraft(null)}
        footer={
          <>
            {error?.field === 'save' && <Text style={s.fieldError}>{error.message}</Text>}
            <Button label={tr('Enregistrer')} onPress={submit} loading={saving} disabled={uploading} />
          </>
        }
      >
        {draft && (
          <>
            <TextField label={tr('Nom')} placeholder={tr('Ex. : Savon au karité')} value={draft.name} error={error?.field === 'name' ? error.message : undefined} onChangeText={t => { setDraft({ ...draft, name: t }); setError(null); }} maxLength={80} autoFocus={!draft.id} />
            <TextField label={tr('Prix de vente (F)')} placeholder="1 500" value={draft.price} error={error?.field === 'price' ? error.message : undefined} onChangeText={t => { setDraft({ ...draft, price: typedAmount(t) }); setError(null); }} keyboardType="number-pad" />
            <TextField label={tr('Quantité en stock')} placeholder="0" value={draft.stock} onChangeText={t => setDraft({ ...draft, stock: t.replace(/\D/g, '') })} keyboardType="number-pad" selectTextOnFocus hint={draft.id ? tr('Après une livraison, écrivez le nouveau total.') : undefined} />
            <TextField label={tr('Me prévenir quand il en reste')} value={draft.threshold} onChangeText={t => setDraft({ ...draft, threshold: t.replace(/\D/g, '') })} keyboardType="number-pad" selectTextOnFocus />
            <Field label={tr('Photo')}>
              <Pressable accessibilityRole="button" accessibilityLabel={draft.photoUrl ? tr('Changer la photo') : tr('Ajouter une photo')} style={styles.photo} onPress={pickPhoto} disabled={uploading}>
                {uploading ? <ActivityIndicator color={colors.vert} />
                  : draft.photoUrl ? <Image source={{ uri: draft.photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                  : <><Camera size={20} color={colors.vertDark} /><Text style={type.meta}>{tr('Ajouter une photo (facultatif)')}</Text></>}
              </Pressable>
            </Field>
            {!!draft.id && (draft.active
              ? <MiniButton icon={Archive} danger label={tr('Archiver ce produit')} onPress={() => confirmArchive(draft)} />
              : <MiniButton icon={Undo2} label={tr('Remettre en vente')} onPress={() => setActive(draft.id!, true)} />)}
          </>
        )}
      </Panel>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, maxWidth: '100%' },
  noPhoto: { borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  phoneDetail: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: 2 },
  photo: { height: 120, borderRadius: radii.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#CFC9BA', backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', gap: 4, overflow: 'hidden' },
});
