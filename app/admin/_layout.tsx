import React, { useEffect, useState } from 'react';
import { Tabs, Redirect } from 'expo-router';
import { View, ActivityIndicator } from 'react-native';
import { LayoutDashboard, ShieldCheck, AlertTriangle, Users, Wallet } from 'lucide-react-native';
import { colors } from '../../src/theme/tokens';
import { fetchMyProfile } from '../../src/lib/api';

export default function AdminLayout() {
  // Gate the whole back-office behind the is_admin flag (set in Supabase),
  // and behind a mandatory password change for a freshly created admin
  // account still on the temporary password a super admin set for them.
  const [state, setState] = useState<'checking' | 'ok' | 'denied' | 'must-change-password'>('checking');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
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

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.vert,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 11 },
        tabBarStyle: {
          height: 68,
          backgroundColor: colors.white,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingTop: 6,
          paddingBottom: 8,
        },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          tabBarLabel: 'Vue d\'ensemble',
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
  );
}
