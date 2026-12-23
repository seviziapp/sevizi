// Sèvi Go POS — product catalogue and stock (Unlimited plan).
import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, Image, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { ArrowLeft, Plus, Minus, Search, Package, AlertTriangle, Camera, X, Archive } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { PosGate } from '../../src/components/PosGate';
import { alert } from '../../src/lib/alert';
import { pickFile } from '../../src/lib/pickFile';
import { uploadDocument } from '../../src/lib/api';
import { fetchProducts, saveProduct, adjustStock, archiveProduct, isLowStock, SevigoProduct } from '../../src/lib/sevigo/pos';
import { reportError } from '../../src/lib/reportError';
import { sevigoBack } from '../../src/lib/sevigo/nav';

import { tr, locale } from '../../src/i18n';
const money = (n: number) => `${n.toLocaleString(locale())} F`;
const toInt = (s: string) => parseInt(s.replace(/\D/g, ''), 10) || 0;

// openedStock: the stock when the form opened, so saving only writes it if it was changed.
type Draft = { id?: string; name: string; price: string; stock: string; threshold: string; photoUrl?: string; openedStock?: string };
const EMPTY: Draft = { name: '', price: '', stock: '', threshold: '5' };

export default function ProductsScreen() {
  return <PosGate title={tr('Produits & stock')}><Products /></PosGate>;
}

function Products() {
  const { inset } = useLayout('list');
  const router = useRouter();
  const [products, setProducts] = useState<SevigoProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  // The form sits at the top of the list: bring it into view when it opens.
  function openDraft(d: Draft) {
    setError('');
    setDraft(d);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  const load = useCallback(() => {
    fetchProducts().then(setProducts).catch(reportError).finally(() => setLoading(false));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const lowCount = products.filter(isLowStock).length;
  const shown = products.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  async function bump(p: SevigoProduct, delta: number) {
    setProducts(list => list.map(x => x.id === p.id ? { ...x, stock: Math.max(0, x.stock + delta) } : x)); // optimistic
    try {
      const stock = await adjustStock(p.id, delta);
      if (stock !== null) setProducts(list => list.map(x => x.id === p.id ? { ...x, stock } : x));
    } catch (e: any) { alert(tr('Erreur'), e.message); load(); }
  }

  async function pickPhoto() {
    const file = await pickFile();
    if (!file || !draft) return;
    setUploading(true);
    try {
      const url = await uploadDocument(file.blob, 'products', file.name);
      setDraft(d => d && { ...d, photoUrl: url });
    } catch (e: any) { setError(e.message ?? tr("Échec de l'envoi de la photo.")); }
    finally { setUploading(false); }
  }

  async function submit() {
    if (!draft) return;
    setError('');
    if (!draft.name.trim()) { setError(tr('Nom requis.')); return; }
    if (toInt(draft.price) <= 0) { setError(tr('Indiquez le prix de vente.')); return; }
    setSaving(true);
    try {
      await saveProduct({
        id: draft.id, name: draft.name, price: toInt(draft.price),
        stock: !draft.id || draft.stock !== draft.openedStock ? toInt(draft.stock) : undefined,
        lowStockThreshold: toInt(draft.threshold), photoUrl: draft.photoUrl,
      });
      setDraft(null);
      load();
    } catch (e: any) { setError(e.message ?? tr("Échec de l'enregistrement.")); }
    finally { setSaving(false); }
  }

  function confirmArchive(p: SevigoProduct) {
    alert(tr('Archiver ce produit'), tr('« {name} » ne sera plus proposé à la caisse. Les ventes passées sont conservées.', { name: p.name }), [
      { text: tr('Annuler'), style: 'cancel' },
      { text: tr('Archiver'), style: 'destructive', onPress: async () => {
        try { await archiveProduct(p.id); setDraft(null); load(); } catch (e: any) { alert(tr('Erreur'), e.message); }
      } },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[styles.iconBtn, shadow.sm]} onPress={() => sevigoBack(router)}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
        <Text style={[text.h2, { color: colors.encre }]}>{tr('Produits & stock')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Ajouter')} style={[styles.iconBtn, shadow.sm]} onPress={() => openDraft({ ...EMPTY })}>
          <Plus size={22} color={colors.encre} />
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, inset]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {draft && (
            <View style={[styles.card, shadow.card]}>
              <View style={styles.rowBetween}>
                <Text style={[text.bodyMd, { color: colors.encre }]}>{draft.id ? tr('Modifier le produit') : tr('Nouveau produit')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={tr('Fermer')} onPress={() => setDraft(null)}><X size={20} color={colors.textMuted} /></Pressable>
              </View>
              <Pressable accessibilityRole="button" style={styles.photoBox} onPress={pickPhoto} disabled={uploading}>
                {uploading ? <ActivityIndicator color={colors.vert} />
                  : draft.photoUrl ? <Image source={{ uri: draft.photoUrl }} style={styles.photoImg} />
                  : <><Camera size={20} color={colors.textMuted} /><Text style={[text.small, { color: colors.textMuted }]}>{tr('Photo (facultatif)')}</Text></>}
              </Pressable>
              <Label>{tr('NOM')}</Label>
              <TextInput style={styles.input} value={draft.name} onChangeText={t => setDraft({ ...draft, name: t })} placeholder={tr('Ex. : Savon au karité')} placeholderTextColor={colors.textMuted} maxLength={80} />
              <View style={styles.twoCols}>
                <View style={{ flex: 1 }}>
                  <Label>{tr('PRIX (F)')}</Label>
                  <TextInput style={styles.input} value={draft.price} onChangeText={t => setDraft({ ...draft, price: t })} keyboardType="number-pad" placeholder="1500" placeholderTextColor={colors.textMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <Label>{tr('STOCK')}</Label>
                  <TextInput style={styles.input} value={draft.stock} onChangeText={t => setDraft({ ...draft, stock: t })} keyboardType="number-pad" placeholder="20" placeholderTextColor={colors.textMuted} />
                </View>
              </View>
              <Label>{tr('ALERTE STOCK BAS (À PARTIR DE)')}</Label>
              <TextInput style={styles.input} value={draft.threshold} onChangeText={t => setDraft({ ...draft, threshold: t })} keyboardType="number-pad" placeholderTextColor={colors.textMuted} />
              {!!error && <Text style={styles.error}>{error}</Text>}
              <View style={{ height: spacing.md }} />
              <Button label={tr('Enregistrer')} onPress={submit} loading={saving} />
              {!!draft.id && (
                <Pressable accessibilityRole="button" style={styles.archiveBtn} onPress={() => confirmArchive(products.find(p => p.id === draft.id)!)}>
                  <Archive size={16} color={colors.terre} />
                  <Text style={[text.small, { color: colors.terreDark }]}>{tr('Archiver ce produit')}</Text>
                </Pressable>
              )}
            </View>
          )}

          {lowCount > 0 && (
            <View style={styles.lowBanner}>
              <AlertTriangle size={16} color={colors.terre} />
              <Text style={[text.small, { color: colors.encre, flex: 1 }]}>{lowCount} {tr('produit')}{lowCount > 1 ? 's' : ''} {tr('en stock bas ou épuisé')}{lowCount > 1 ? 's' : ''}.</Text>
            </View>
          )}

          <View style={styles.searchBox}>
            <Search size={18} color={colors.textMuted} />
            <TextInput style={styles.searchInput} placeholder={tr('Rechercher un produit…')} placeholderTextColor={colors.textMuted} value={search} onChangeText={setSearch} />
          </View>

          {loading ? <ActivityIndicator color={colors.vert} style={{ marginTop: 30 }} /> : shown.length === 0 ? (
            <View style={styles.empty}>
              <Package size={40} color={colors.border} />
              <Text style={[text.small, { color: colors.textMuted, textAlign: 'center' }]}>
                {products.length === 0 ? tr('Aucun produit. Touchez + pour ajouter le premier.') : tr('Aucun résultat.')}
              </Text>
            </View>
          ) : <Grid>{shown.map(p => {
            const low = isLowStock(p);
            return (
              <View key={p.id} style={[styles.card, shadow.card, styles.productRow]}>
                <Pressable accessibilityRole="button" style={styles.productMain} onPress={() => openDraft({ id: p.id, name: p.name, price: String(p.price), stock: String(p.stock), openedStock: String(p.stock), threshold: String(p.lowStockThreshold), photoUrl: p.photoUrl })}>
                  {p.photoUrl ? <Image source={{ uri: p.photoUrl }} style={styles.thumb} /> : <View style={[styles.thumb, styles.thumbEmpty]}><Package size={20} color={colors.textMuted} /></View>}
                  <View style={{ flex: 1 }}>
                    <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={2}>{p.name}</Text>
                    <Text style={[text.small, { color: colors.textMuted }]}>{money(p.price)}</Text>
                    {low && <Text style={[text.label, { color: colors.terreDark }]}>{p.stock === 0 ? tr('ÉPUISÉ') : tr('STOCK BAS')}</Text>}
                  </View>
                </Pressable>
                <View style={styles.stepper}>
                  <Pressable accessibilityRole="button" accessibilityLabel={tr('Retirer un')} style={styles.stepBtn} onPress={() => bump(p, -1)}><Minus size={16} color={colors.encre} /></Pressable>
                  <Text style={[text.bodyMd, { color: low ? colors.terreDark : colors.encre, minWidth: 34, textAlign: 'center' }]}>{p.stock}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={tr('Ajouter')} style={styles.stepBtn} onPress={() => bump(p, 1)}><Plus size={16} color={colors.encre} /></Pressable>
                </View>
              </View>
            );
          })}</Grid>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <Text style={[text.label, { color: colors.textMuted, marginTop: spacing.md, marginBottom: 6 }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  iconBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.xl, paddingTop: 0, gap: spacing.md, paddingBottom: spacing.xxxl },
  card: { backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: { height: 48, borderRadius: radii.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing.md, fontSize: 15, color: colors.encre },
  twoCols: { flexDirection: 'row', gap: spacing.md },
  photoBox: { height: 96, borderRadius: radii.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: spacing.md, overflow: 'hidden' },
  photoImg: { width: '100%', height: '100%' },
  error: { color: colors.terreDark, fontSize: 14, marginTop: spacing.sm },
  archiveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, paddingVertical: spacing.sm },
  lowBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: '#FBE9E3', borderRadius: radii.md, padding: spacing.md },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.lg, height: 48 },
  searchInput: { flex: 1, ...text.body, color: colors.encre },
  empty: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxxl },
  productRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  productMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  thumb: { width: 48, height: 48, borderRadius: radii.md },
  thumbEmpty: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepBtn: { width: 44, height: 44, borderRadius: radii.sm, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
});
