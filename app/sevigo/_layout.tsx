import React, { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Tabs, Redirect, usePathname } from 'expo-router';
import { LayoutDashboard, FileText, CreditCard, User, Users, Plus, Menu, Store, Package, Receipt, BarChart3, Wallet, ArrowLeftRight } from 'lucide-react-native';
import { colors } from '../../src/theme/tokens';
import { supabase } from '../../src/lib/supabase';
import { fetchSevigoSetupComplete, fetchSevigoUsage } from '../../src/lib/sevigo/api';
import { planById } from '../../src/lib/sevigo/types';
import { clearInvoiceDraft } from '../../src/lib/sevigo/draft';
import { reportError } from '../../src/lib/reportError';
import { AppShell, useTabBarOptions } from '../../src/components/AppShell';
import { useLayout } from '../../src/theme/responsive';
import { SevigoLogoFull, SevigoMark } from '../../src/components/SevigoLogo';
import { isSevigoBrand } from '../../src/lib/brand';
import { tr } from '../../src/i18n';

// Reached from other screens rather than the tab bar. Tab screens stay mounted
// when you leave them, which kept old forms and stale data around, so these
// start fresh each time they are opened. The till stays: its cart must survive
// a look at another screen.
const HIDDEN = ['new-invoice', 'invoice/[id]', 'business-profile', 'wallet', 'plan', 'products', 'sales', 'reports'];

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
  const { isPhone } = useLayout();

  // Signed-out visitors never see these screens; signing out anywhere leaves them.
  // New accounts fill in their details first, whichever way they arrived.
  const [access, setAccess] = useState<'checking' | 'signed-out' | 'needs-setup' | 'ok'>('checking');
  // The till takes a place in the tab bar only for plans that include it.
  const [hasPos, setHasPos] = useState(false);
  const checkPlan = () => fetchSevigoUsage().then(u => setHasPos(planById(u.planId).hasPos)).catch(reportError);
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) { setAccess('signed-out'); return; }
      const [complete] = await Promise.all([fetchSevigoSetupComplete(), checkPlan()]);
      setAccess(complete ? 'ok' : 'needs-setup');
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) { clearInvoiceDraft(); setAccess('signed-out'); }
    });
    return () => subscription.unsubscribe();
  }, []);

  // The plan may have just changed there.
  const pathname = usePathname();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === '/sevigo/plan' && pathname !== '/sevigo/plan') checkPlan();
    previous.current = pathname;
  }, [pathname]);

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
            { label: tr('Clients'), icon: Users, route: '/sevigo/clients' },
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
          name="pos"
          options={{ href: hasPos ? undefined : null, tabBarLabel: tr('Caisse'), tabBarIcon: ({ color }) => <Store size={22} color={color} /> }}
        />
        <Tabs.Screen
          name="clients"
          options={{ tabBarLabel: tr('Clients'), tabBarIcon: ({ color }) => <Users size={22} color={color} /> }}
        />
        <Tabs.Screen
          name="profile"
          options={{ tabBarLabel: isPhone ? tr('Menu') : tr('Profil'), tabBarIcon: ({ color }) => <Menu size={22} color={color} /> }}
        />
        {/* Hidden screens — navigable but not in tab bar */}
        {HIDDEN.map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
      </Tabs>
    </AppShell>
  );
}
