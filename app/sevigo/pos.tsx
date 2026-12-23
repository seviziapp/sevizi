// Sèvi Go POS — the till (Unlimited plan). Tap products to build a cart,
// pick how the customer paid, and "Encaisser". Prices and stock are decided
// server-side by sevigo_create_sale; the client sends only ids and quantities.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Banknote, CheckCircle, ChevronDown, Package, Receipt, Smartphone, User } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { Button } from '../../src/components/Button';
import { PosGate } from '../../src/components/PosGate';
import { ClientPicker } from '../../src/components/ClientPicker';
import { DocumentActions } from '../../src/components/DocumentActions';
import { Card, Choice, Empty, LoadError, Panel, ScreenHeader, SearchField, Stepper, s, type, useSearch } from '../../src/components/sevigo/kit';
import { fetchProducts, createSale, isLowStock, SevigoProduct } from '../../src/lib/sevigo/pos';
import { fetchSevigoBusinessProfile } from '../../src/lib/sevigo/api';
import { fetchClients, SevigoClient } from '../../src/lib/sevigo/clients';
import { SevigoDocument } from '../../src/lib/sevigo/document';
import type { SevigoBusinessProfile } from '../../src/lib/sevigo/types';
import { money, plural } from '../../src/lib/sevigo/format';
import { reportError } from '../../src/lib/reportError';
import { tr } from '../../src/i18n';

export default function PosScreen() {
  return <PosGate title={tr('Caisse')}><Pos /></PosGate>;
}

function Pos() {
  const { inset, isPhone, isDesktop } = useLayout('full');
  const form = useLayout('form');
  const router = useRouter();
  const { clientId } = useLocalSearchParams<{ clientId?: string }>();
  const [products, setProducts] = useState<SevigoProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [method, setMethod] = useState<'cash' | 'mobile'>('cash');
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<SevigoDocument | null>(null);
  const [client, setClient] = useState<SevigoClient | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [biz, setBiz] = useState<SevigoBusinessProfile | null>(null);

  // Opened from a client's page. Used once: the next sale is for someone else.
  useEffect(() => {
    if (!clientId) return;
    router.setParams({ clientId: undefined } as any);
    fetchClients().then(cs => setClient(cs.find(c => c.id === clientId) ?? null)).catch(reportError);
  }, [clientId]);

  const load = useCallback(() => {
    fetchProducts().then(p => { setProducts(p); setFailed(false); }).catch(e => { reportError(e); setFailed(true); }).finally(() => setLoading(false));
    fetchSevigoBusinessProfile().then(setBiz).catch(reportError);
  }, []);
  // The cart stays when looking at another screen; a finished sale doesn't.
  useFocusEffect(useCallback(() => { load(); return () => { setDone(null); setCartOpen(false); }; }, [load]));

  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ p: byId.get(id), qty }))
    .filter((l): l is { p: SevigoProduct; qty: number } => !!l.p && l.qty > 0);
  const total = lines.reduce((t, l) => t + l.p.price * l.qty, 0);
  const itemCount = lines.reduce((t, l) => t + l.qty, 0);
  const shown = useSearch(products, search, p => p.name);
  const hasPhotos = products.some(p => p.photoUrl);
  const isEmpty = lines.length === 0;
  useEffect(() => { if (isEmpty) setCartOpen(false); }, [isEmpty]);

  function add(p: SevigoProduct, delta: number) {
    setError('');
    setCart(c => {
      const next = Math.max(0, Math.min((c[p.id] ?? 0) + delta, p.stock));
      const copy = { ...c };
      if (next === 0) delete copy[p.id]; else copy[p.id] = next;
      return copy;
    });
  }

  async function checkout() {
    if (isEmpty) return;
    setError('');
    setPaying(true);
    try {
      const sale = await createSale(lines.map(l => ({ productId: l.p.id, qty: l.qty })), method, client?.id);
      setDone({
        kind: 'sale', number: sale.number, date: new Date(),
        business: {
          name: biz?.businessName || tr('Ma boutique'), logoUrl: biz?.logoUrl, email: biz?.contactEmail,
          phone: biz?.contactPhone, address: biz?.address, accent: biz?.brandColor || undefined,
        },
        client: client ? { name: client.name, email: client.email, phone: client.phone } : undefined,
        lines: lines.map(l => ({ description: l.p.name, qty: l.qty, unitPrice: l.p.price, total: l.p.price * l.qty })),
        subtotal: sale.total, adjustments: [], total: sale.total,
        paymentLabel: method === 'cash' ? tr('Espèces') : tr('Mobile money'),
      });
      setCart({}); setClient(null); setSearch('');
      load(); // refresh stock
    } catch (e: any) {
      setError(e.message ?? tr("Échec de l'encaissement."));
      load(); // stock may have changed
    } finally { setPaying(false); }
  }

  if (done) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.doneWrap, form.inset]}>
          <CheckCircle size={52} color={colors.vert} />
          <Text role="heading" style={[text.h3, { color: colors.encre }]}>{tr('Vente enregistrée')}</Text>
          <Text style={[type.figure, { fontSize: 36, lineHeight: 44 }]}>{money(done.total)}</Text>
          <Text style={type.meta}>{done.number} · {done.paymentLabel}{done.client ? ` · ${done.client.name}` : ''}</Text>
          <Card style={styles.doneCard}>
            {done.lines.map((l, i) => (
              <View key={i} style={styles.sumRow}>
                <Text style={[text.body, { color: colors.encre, flex: 1 }]}>{l.qty} × {l.description}</Text>
                <Text style={type.amount}>{money(l.total)}</Text>
              </View>
            ))}
          </Card>
          <Card style={styles.doneCard}>
            <Text role="heading" style={type.section}>{tr('Donner le reçu')}</Text>
            <DocumentActions doc={done} />
          </Card>
        </ScrollView>
        <View style={[styles.bar, form.inset]}><Button label={tr('Nouvelle vente')} onPress={() => setDone(null)} style={{ flex: 1 }} /></View>
      </SafeAreaView>
    );
  }

  const cartLines = lines.map(l => (
    <View key={l.p.id} style={styles.cartLine}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={2}>{l.p.name}</Text>
        <Text style={type.meta}>{money(l.p.price * l.qty)}</Text>
      </View>
      <Stepper value={l.qty} max={l.p.stock} onChange={d => add(l.p, d)} />
    </View>
  ));
  const checkoutBlock = (
    <>
      <Pressable accessibilityRole="button" style={styles.clientRow} onPress={() => setPickerOpen(true)}>
        <User size={18} color={colors.vertDark} />
        <Text style={[type.field, { flex: 1 }]} numberOfLines={1}>{client ? client.name : tr('Client de passage')}</Text>
        <ChevronDown size={18} color={colors.textMuted} />
      </Pressable>
      <Choice
        label={tr('Paiement')} layout="fill" value={method} onChange={setMethod}
        options={[{ key: 'cash', label: tr('Espèces'), icon: Banknote }, { key: 'mobile', label: tr('Mobile money'), icon: Smartphone }]}
      />
      {!!error && <Text accessibilityLiveRegion="polite" style={s.fieldError}>{error}</Text>}
      <Button label={isEmpty ? tr('Encaisser') : tr('Encaisser {total}', { total: money(total) })} onPress={checkout} loading={paying} disabled={isEmpty} />
    </>
  );
  const articles = plural(itemCount, '{n} article', '{n} articles');

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader
        title={tr('Caisse')} kind="full"
        right={
          <Pressable accessibilityRole="button" style={styles.salesBtn} onPress={() => router.push('/sevigo/sales' as any)}>
            <Receipt size={18} color={colors.vertDark} /><Text style={type.field}>{tr('Voir les ventes')}</Text>
          </Pressable>
        }
      />

      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {loading ? <ActivityIndicator color={colors.vert} style={{ marginTop: 40 }} /> : products.length === 0 ? (failed ? <View style={[{ paddingHorizontal: spacing.lg }, inset]}><LoadError onRetry={load} /></View> :
            <Empty icon={Package} title={tr('Rien à vendre pour l’instant')} body={tr('Ajoutez vos produits et leur prix : ils s’afficheront ici, il suffira de les toucher.')} action={{ label: tr('Ajouter mes produits'), onPress: () => router.push('/sevigo/products' as any) }} />
          ) : (
            <ScrollView contentContainerStyle={[styles.products, inset]} keyboardShouldPersistTaps="handled">
              <SearchField value={search} onChange={setSearch} placeholder={tr('Rechercher un produit…')} style={!isPhone && { maxWidth: 420 }} />
              {shown.length === 0 && <Empty icon={Package} title={tr('Aucun résultat.')} action={{ label: tr('Tout afficher'), onPress: () => setSearch('') }} />}
              <Grid min={isDesktop ? 160 : 132} max={isPhone ? 2 : 5} gap={spacing.md}>{shown.map(p => {
                const inCart = cart[p.id] ?? 0;
                const out = p.stock === 0;
                const all = !out && inCart >= p.stock;
                return (
                  <Pressable
                    key={p.id} accessibilityRole="button" disabled={out || all} onPress={() => add(p, 1)}
                    style={({ pressed }) => [styles.tile, out && { opacity: 0.5 }, inCart > 0 && styles.tileActive, pressed && { backgroundColor: colors.surface }]}
                  >
                    {hasPhotos && (p.photoUrl ? <Image source={{ uri: p.photoUrl }} style={styles.tileImg} /> : <View style={[styles.tileImg, styles.tileImgEmpty]}><Package size={22} color={colors.textMuted} /></View>)}
                    <Text style={[text.bodyMd, { color: colors.encre }, inCart > 0 && !hasPhotos && { paddingRight: 30 }]} numberOfLines={2}>{p.name}</Text>
                    <Text style={[type.amount, { color: colors.vertDark, marginTop: 'auto' }]}>{money(p.price)}</Text>
                    <Text style={[type.meta, (out || isLowStock(p)) && { color: colors.terreDark }]}>{out ? tr('Épuisé') : all ? tr('Tout est dans le panier') : tr('{n} en stock', { n: p.stock })}</Text>
                    {inCart > 0 && <View style={styles.badge}><Text style={[type.field, { color: colors.white }]}>{inCart}</Text></View>}
                  </Pressable>
                );
              })}</Grid>
            </ScrollView>
          )}

          {isPhone && !isEmpty && (
            <View style={styles.bar}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={type.meta}>{articles}</Text>
                <Text style={type.figure} numberOfLines={1} adjustsFontSizeToFit>{money(total)}</Text>
              </View>
              <Button label={tr('Voir le panier')} onPress={() => setCartOpen(true)} full={false} style={{ paddingHorizontal: spacing.xl }} />
            </View>
          )}
        </View>

        {!isPhone && products.length > 0 && (
          <View style={styles.cartPane}>
            <View style={styles.sumRow}>
              <Text role="heading" style={type.section}>{tr('Panier')}</Text>
              {!isEmpty && <Text style={type.meta}>{articles}</Text>}
            </View>
            <ScrollView style={{ flex: 1 }}>
              {isEmpty && <Text style={[text.body, { color: colors.textMuted }]}>{tr("Touchez un produit pour l'ajouter.")}</Text>}
              {cartLines}
            </ScrollView>
            {checkoutBlock}
          </View>
        )}
      </View>

      <Panel visible={isPhone && cartOpen && !isEmpty} title={tr('Panier')} onClose={() => setCartOpen(false)} footer={checkoutBlock}>
        <View>{cartLines}</View>
      </Panel>
      <ClientPicker walkIn visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={c => { setClient(c); setPickerOpen(false); }} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  salesBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  products: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg },
  tile: { flexGrow: 1, minHeight: 112, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.md, borderWidth: 1.5, borderColor: colors.border, gap: 2 },
  tileActive: { borderColor: colors.vertDark, backgroundColor: '#F2FBF6' },
  tileImg: { width: '100%', height: 84, borderRadius: radii.md, marginBottom: 4 },
  tileImgEmpty: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 8, right: 8, minWidth: 28, height: 28, borderRadius: 14, backgroundColor: colors.vertDark, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white },
  cartPane: { width: 340, maxWidth: '48%', backgroundColor: colors.white, borderLeftWidth: 1, borderTopWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.md },
  cartLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 64, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  clientRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing.md },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  doneWrap: { flexGrow: 1, alignItems: 'center', padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.xs },
  doneCard: { alignSelf: 'stretch', gap: spacing.md, marginTop: spacing.lg },
});
