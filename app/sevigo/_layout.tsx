import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Tabs, Redirect } from 'expo-router';
import { LayoutDashboard, FileText, CreditCard, User, Users, Plus, Store, Package, Receipt, BarChart3, Wallet, ArrowLeftRight } from 'lucide-react-native';
import { colors } from '../../src/theme/tokens';
import { supabase } from '../../src/lib/supabase';
import { fetchSevigoSetupComplete } from '../../src/lib/sevigo/api';
import { AppShell, useTabBarOptions } from '../../src/components/AppShell';
import { SevigoLogoFull, SevigoMark } from '../../src/components/SevigoLogo';
import { isSevigoBrand } from '../../src/lib/brand';
import { tr } from '../../src/i18n';

// Reached from other screens rather than the tab bar. Tab screens stay mounted
// when you leave them, which kept old invoice forms, "sale done" screens and
// stale data around, so these start fresh each time they are opened.
const HIDDEN = ['new-invoice', 'invoice/[id]', 'business-profile', 'wallet', 'pos', 'products', 'sales', 'clients', 'reports'];

function FreshOnFocus({ navigation, children }: { navigation: any; children: React.ReactElement }) {
  const [focused, setFocused] = useState<boolean>(navigation.isFocused());
  useEffect(() => {
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => { offFocus(); offBlur(); };
  }, [navigation]);
  return focused ? children : null;
}

export default function SevigoLayout() {
  const tabBar = useTabBarOptions();

  // Signed-out visitors never see these screens; signing out anywhere leaves them.
  // New accounts fill in their details first, whichever way they arrived.
  const [access, setAccess] = useState<'checking' | 'signed-out' | 'needs-setup' | 'ok'>('checking');
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) { setAccess('signed-out'); return; }
      setAccess(await fetchSevigoSetupComplete() ? 'ok' : 'needs-setup');
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) setAccess('signed-out');
    });
    return () => subscription.unsubscribe();
  }, []);

  if (access === 'checking') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.creme }}>
        <ActivityIndicator color={colors.vert} />
      </View>
    );
  }
  if (access === 'signed-out') return <Redirect href="/" />;
  if (access === 'needs-setup') return <Redirect href={'/sevigo-setup' as any} />;

  return (
    <AppShell
      home="/sevigo/dashboard"
      brand={{ mark: <SevigoMark size={34} />, full: <SevigoLogoFull height={32} tone="light" /> }}
      action={{ label: tr('Nouvelle facture'), short: tr('Facturer'), route: '/sevigo/new-invoice', icon: Plus }}
      sections={[
        {
          items: [
            { label: tr('Accueil'), icon: LayoutDashboard, route: '/sevigo/dashboard' },
            { label: tr('Factures'), icon: FileText, route: '/sevigo/invoices', also: ['/sevigo/invoice'] },
            { label: tr('Mes clients'), short: tr('Clients'), icon: Users, route: '/sevigo/clients' },
          ],
        },
        {
          title: tr('Boutique'),
          items: [
            { label: tr('Caisse'), icon: Store, route: '/sevigo/pos' },
            { label: tr('Produits & stock'), short: tr('Produits'), icon: Package, route: '/sevigo/products' },
            { label: tr('Ventes'), icon: Receipt, route: '/sevigo/sales' },
          ],
        },
        {
          title: tr('Gestion'),
          items: [
            { label: tr('Rapports'), icon: BarChart3, route: '/sevigo/reports' },
            { label: tr('Portefeuille'), short: tr('Solde'), icon: Wallet, route: '/sevigo/wallet' },
            { label: tr('Formule'), icon: CreditCard, route: '/sevigo/plan' },
            { label: tr('Profil'), icon: User, route: '/sevigo/profile', also: ['/sevigo/business-profile'] },
          ],
        },
        // Opened from the marketplace: '/' leads to the right home for this account.
        ...(isSevigoBrand() ? [] : [{ items: [{ label: tr('Retour à Sèvizi'), short: 'Sèvizi', icon: ArrowLeftRight, route: '/' }] }]),
      ]}
    >
      <Tabs
        backBehavior="history"
        screenLayout={({ route, navigation, children }) => (
          HIDDEN.includes(route.name) ? <FreshOnFocus navigation={navigation}>{children}</FreshOnFocus> : children
        )}
        screenOptions={tabBar}
      >
        <Tabs.Screen
          name="dashboard"
          options={{ tabBarLabel: tr('Accueil'), tabBarIcon: ({ color }) => <LayoutDashboard size={22} color={color} /> }}
        />
        <Tabs.Screen
          name="invoices"
          options={{ tabBarLabel: tr('Factures'), tabBarIcon: ({ color }) => <FileText size={22} color={color} /> }}
        />
        <Tabs.Screen
          name="plan"
          options={{ tabBarLabel: tr('Formule'), tabBarIcon: ({ color }) => <CreditCard size={22} color={color} /> }}
        />
        <Tabs.Screen
          name="profile"
          options={{ tabBarLabel: tr('Profil'), tabBarIcon: ({ color }) => <User size={22} color={color} /> }}
        />
        {/* Hidden screens — navigable but not in tab bar */}
        {HIDDEN.map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
      </Tabs>
    </AppShell>
  );
}
