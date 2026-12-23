import React, { useEffect, useState } from 'react';
import { Tabs, Redirect } from 'expo-router';
import { View, Text, ActivityIndicator } from 'react-native';
import { LayoutDashboard, ShieldCheck, AlertTriangle, Users, Wallet, Activity, ClipboardList, Tag, Clock, Megaphone, UserCog, BarChart3 } from 'lucide-react-native';
import { colors, text } from '../../src/theme/tokens';
import { AppShell, useTabBarOptions } from '../../src/components/AppShell';
import { Logo } from '../../src/components/Logo';
import { SevigoMark } from '../../src/components/SevigoLogo';
import { fetchMyProfile } from '../../src/lib/api';

export default function AdminLayout() {
  // Gate the whole back-office behind the is_admin flag (set in Supabase),
  // and behind a mandatory password change for a freshly created admin
  // account still on the temporary password a super admin set for them.
  const [state, setState] = useState<'checking' | 'ok' | 'denied' | 'must-change-password'>('checking');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const tabBar = useTabBarOptions();
  useEffect(() => {
    fetchMyProfile()
      .then(p => {
        if (!p?.isAdmin) return setState('denied');
        setIsSuperAdmin(!!p.isSuperAdmin);
        setState(p.forcePasswordChange ? 'must-change-password' : 'ok');
      })
      .catch(() => setState('denied'));
  }, []);

  if (state === 'checking') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.creme }}>
        <ActivityIndicator color={colors.vert} />
      </View>
    );
  }
  if (state === 'denied') return <Redirect href="/" />;
  if (state === 'must-change-password') return <Redirect href={'/admin-change-password' as any} />;

  // Amounts are for super admins only, so are the pages that are all about money.
  return (
    <AppShell
      home="/admin/dashboard"
      brand={{ mark: <Logo size={36} />, full: <><Logo size={34} /><Text style={[text.h3, { color: colors.creme }]}>Sèvizi Admin</Text></> }}
      sections={[
        {
          items: [
            { label: "Vue d'ensemble", short: 'Accueil', icon: LayoutDashboard, route: '/admin/dashboard' },
            { label: 'Activité', icon: Activity, route: '/admin/activity' },
          ],
        },
        {
          title: 'À traiter',
          items: [
            { label: 'Demandes ouvertes', short: 'Demandes', icon: ClipboardList, route: '/admin/requests' },
            { label: 'Vérifications', short: 'Vérif.', icon: ShieldCheck, route: '/admin/verification' },
            { label: 'Litiges', icon: AlertTriangle, route: '/admin/disputes' },
            ...(isSuperAdmin ? [{ label: 'Retraits', icon: Wallet, route: '/admin/withdrawals' }] : []),
          ],
        },
        {
          title: 'Comptes',
          items: [
            { label: 'Utilisateurs', short: 'Comptes', icon: Users, route: '/admin/users', also: ['/admin/user-detail'] },
            { label: "Liste d'attente", short: 'Attente', icon: Clock, route: '/admin/waitlist' },
            { label: 'Équipe', icon: UserCog, route: '/admin/team' },
          ],
        },
        {
          title: 'Pilotage',
          items: [
            ...(isSuperAdmin ? [{ label: 'Revenus', icon: BarChart3, route: '/admin/revenue' }] : []),
            { label: 'Sèvi Go', icon: SevigoMark, route: '/admin/sevigo' },
            { label: 'Codes promo', short: 'Promo', icon: Tag, route: '/admin/discounts' },
            { label: 'Diffusion', icon: Megaphone, route: '/admin/broadcast' },
          ],
        },
      ]}
    >
      <Tabs backBehavior="history" screenOptions={tabBar}>
        <Tabs.Screen
          name="dashboard"
          options={{
            tabBarLabel: 'Accueil',
            tabBarIcon: ({ color }) => <LayoutDashboard size={22} color={color} />,
          }}
        />
        <Tabs.Screen
          name="verification"
          options={{
            tabBarLabel: 'Vérifications',
            tabBarIcon: ({ color }) => <ShieldCheck size={22} color={color} />,
          }}
        />
        <Tabs.Screen
          name="disputes"
          options={{
            tabBarLabel: 'Litiges',
            tabBarIcon: ({ color }) => <AlertTriangle size={22} color={color} />,
          }}
        />
        <Tabs.Screen
          name="withdrawals"
          options={{
            href: isSuperAdmin ? undefined : null, // amounts: super admins only
            tabBarLabel: 'Retraits',
            tabBarIcon: ({ color }) => <Wallet size={22} color={color} />,
          }}
        />
        <Tabs.Screen
          name="users"
          options={{
            tabBarLabel: 'Utilisateurs',
            tabBarIcon: ({ color }) => <Users size={22} color={color} />,
          }}
        />
        {/* Reachable via the dashboard quick links, not a bottom tab — the bar
            is already at 5 items. */}
        <Tabs.Screen name="discounts" options={{ href: null }} />
        <Tabs.Screen name="activity" options={{ href: null }} />
        <Tabs.Screen name="requests" options={{ href: null }} />
        <Tabs.Screen name="team" options={{ href: null }} />
        <Tabs.Screen name="revenue" options={{ href: null }} />
        <Tabs.Screen name="sevigo" options={{ href: null }} />
        <Tabs.Screen name="waitlist" options={{ href: null }} />
        <Tabs.Screen name="broadcast" options={{ href: null }} />
        <Tabs.Screen name="user-detail" options={{ href: null }} />
      </Tabs>
    </AppShell>
  );
}
