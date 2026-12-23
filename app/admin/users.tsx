import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Search, Users, ShieldCheck, User, Trash2, ChevronRight } from 'lucide-react-native';
import { colors, text, radii, spacing, shadow } from '../../src/theme/tokens';
import { useLayout, Grid } from '../../src/theme/responsive';
import { supabase } from '../../src/lib/supabase';
import { adminDeleteUser, fetchAdminSevigoUsers, AdminSevigoUser } from '../../src/lib/api';
import { planById } from '../../src/lib/sevigo/types';
import type { SevigoPlanId } from '../../src/lib/sevigo/types';
import { alert } from '../../src/lib/alert';

type UserRow = {
  id: string;
  full_name: string | null;
  email?: string | null;
  phone: string | null;
  role: string;
  created_at: string;
};

export default function AdminUsers() {
  const { inset, margins } = useLayout('list');
  const router = useRouter();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'client' | 'prestataire' | 'go'>('all');
  const [goUsers, setGoUsers] = useState<AdminSevigoUser[]>([]);
  const [goError, setGoError] = useState('');
  const { filter: filterParam } = useLocalSearchParams<{ filter?: string }>();
  useEffect(() => { if (filterParam === 'go') setFilter('go'); }, [filterParam]);

  const load = useCallback(async () => {
    try {
      // Admin accounts are exclusive (see migration_admin_hierarchy.sql) —
      // they're not real marketplace users, so they're excluded here rather
      // than showing up mislabeled as a "client".
      const { data } = await supabase.from('profiles').select('*').eq('is_admin', false).order('created_at', { ascending: false });
      setUsers((data ?? []) as UserRow[]);
      try { setGoUsers(await fetchAdminSevigoUsers()); setGoError(''); }
      catch (e: any) { setGoError(e.message ?? 'Échec du chargement.'); }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const goById = new Map(goUsers.map(g => [g.id, g]));
  // A Sèvi Go user may have no profile row yet, so that filter lists them directly.
  const rows: UserRow[] = filter === 'go'
    ? goUsers.map(g => ({ id: g.id, full_name: g.fullName, email: g.email, phone: g.phone, role: 'client', created_at: g.createdAt }))
    : users;
  const q = search.toLowerCase();
  const filtered = rows.filter(u => {
    const matchSearch = [u.full_name, u.email, goById.get(u.id)?.businessName].some(v => (v ?? '').toLowerCase().includes(q)) || (u.phone ?? '').includes(search);
    const matchRole = filter === 'all' || filter === 'go' || u.role === filter;
    return matchSearch && matchRole;
  });

  function confirmDelete(u: UserRow) {
    alert(
      'Supprimer ce compte',
      `${u.full_name || 'Cet utilisateur'} perdra définitivement l'accès à son compte, son profil et ses documents. Cette action est irréversible.`,
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Supprimer', style: 'destructive', onPress: () => doDelete(u.id) },
      ],
    );
  }

  async function doDelete(id: string) {
    setDeletingId(id);
    try {
      await adminDeleteUser(id);
      setUsers(list => list.filter(u => u.id !== id));
      setGoUsers(list => list.filter(u => u.id !== id));
    } catch (e: any) {
      alert('Erreur', e.message ?? 'Échec de la suppression.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={[styles.header, inset]}>
        <Users size={24} color={colors.encre} />
        <Text style={[text.h2, { color: colors.encre }]}>Utilisateurs</Text>
        <View style={styles.totalBadge}>
          <Text style={[text.label, { color: colors.encre }]}>{rows.length}</Text>
        </View>
      </View>

      <View style={[styles.searchBox, margins]}>
        <Search size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Nom, e-mail, entreprise ou téléphone…"
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      <View style={[styles.filterRow, inset]}>
        {(['all', 'client', 'prestataire', 'go'] as const).map(f => (
          <Pressable accessibilityRole="button" key={f} style={[styles.filterChip, filter === f && styles.filterActive]} onPress={() => setFilter(f)}>
            <Text style={[text.small, { color: filter === f ? colors.white : colors.encre }]}>
              {f === 'all' ? 'Tous' : f === 'client' ? 'Clients' : f === 'prestataire' ? 'Prestataires' : 'Sèvi Go'}
            </Text>
          </Pressable>
        ))}
      </View>

      {!!goError && filter === 'go' && (
        <Text style={[text.small, { color: colors.terreDark, paddingHorizontal: spacing.xl, paddingBottom: spacing.md }]}>
          Utilisateurs Sèvi Go indisponibles : {goError}
        </Text>
      )}

      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, inset]} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 && (
            <Text style={[text.small, { color: colors.textMuted, textAlign: 'center', marginTop: 40 }]}>Aucun utilisateur trouvé.</Text>
          )}
          <Grid gap={spacing.sm}>{filtered.map(u => {
            const g = goById.get(u.id);
            return (
            <Pressable
              key={u.id}
              style={[styles.card, shadow.card]}
              onPress={() => router.push({ pathname: '/admin/user-detail', params: { id: u.id } } as any)}
            >
              <View style={[styles.avatar, u.role === 'prestataire' && styles.avatarProvider]}>
                {u.role === 'prestataire'
                  ? <ShieldCheck size={20} color={colors.white} />
                  : <User size={20} color={colors.white} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{u.full_name || u.email || g?.email || 'Sans nom'}</Text>
                {!!g?.businessName && <Text style={[text.small, { color: colors.encre }]} numberOfLines={1}>{g.businessName}</Text>}
                {(u.full_name || u.phone) ? (
                  <Text style={[text.small, { color: colors.textMuted }]} numberOfLines={1}>{u.phone || u.email || g?.email || u.id.slice(0, 8)}</Text>
                ) : null}
                {!!g && filter === 'go' && (
                  <Text style={[text.small, { color: colors.textMuted }]}>
                    {planById(g.planId as SevigoPlanId).label}{g.planSource === 'granted' ? ' (offerte)' : ''} · {g.invoices} fact. · {g.sales} ventes{g.amount != null ? ` · ${Math.round(g.amount).toLocaleString('fr-FR')} F` : ''}
                  </Text>
                )}
                <Text style={[text.label, { color: colors.textMuted }]}>
                  Inscrit le {new Date(u.created_at).toLocaleDateString('fr-FR')}
                </Text>
                <View style={styles.roleBadge}>
                  <Text style={[text.label, { color: g || u.role === 'prestataire' ? colors.vertDark : colors.textMuted }]}>
                    {g ? 'SÈVI GO' : u.role === 'client' ? 'CLIENT' : 'PREST.'}
                  </Text>
                </View>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Supprimer"
                style={styles.deleteBtn}
                disabled={deletingId === u.id}
                onPress={(e) => { e.stopPropagation(); confirmDelete(u); }}
              >
                {deletingId === u.id
                  ? <ActivityIndicator size="small" color={colors.terre} />
                  : <Trash2 size={18} color={colors.terre} />}
              </Pressable>
              <ChevronRight size={18} color={colors.textMuted} />
            </Pressable>
            );
          })}</Grid>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.md },
  totalBadge: { backgroundColor: colors.surface, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.xl, marginBottom: spacing.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.lg, height: 48 },
  searchInput: { flex: 1, ...text.body, color: colors.encre },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.xl, marginBottom: spacing.md },
  filterChip: { paddingHorizontal: spacing.md, height: 40, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, justifyContent: 'center' },
  filterActive: { backgroundColor: colors.encre, borderColor: colors.encre },
  scroll: { padding: spacing.xl, paddingTop: 0, gap: spacing.sm, paddingBottom: spacing.xxxl },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  avatar: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  avatarProvider: { backgroundColor: colors.vert },
  roleBadge: { alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radii.sm, backgroundColor: colors.surface },
  deleteBtn: { width: 44, height: 44, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
});
