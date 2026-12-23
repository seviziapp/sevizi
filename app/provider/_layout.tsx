import React from 'react';
import { Text } from 'react-native';
import { Tabs } from 'expo-router';
import { LayoutDashboard, List, Map, User, MessageCircle, CalendarDays, Clock, Wrench, TrendingUp, Crown, Bell } from 'lucide-react-native';
import { SevigoMark } from '../../src/components/SevigoLogo';
import { colors, text } from '../../src/theme/tokens';
import { Logo } from '../../src/components/Logo';
import { AppShell, useTabBarOptions } from '../../src/components/AppShell';

import { tr } from '../../src/i18n';

export default function ProviderLayout() {
  const tabBar = useTabBarOptions();

  return (
    <AppShell
      home="/provider/dashboard"
      brand={{ mark: <Logo size={36} />, full: <><Logo size={34} /><Text style={[text.h3, { color: colors.creme }]}>Sèvizi</Text></> }}
      sections={[
        {
          items: [
            { label: tr('Accueil'), icon: LayoutDashboard, route: '/provider/dashboard', also: ['/provider/active-job'] },
            { label: tr('Demandes'), icon: List, route: '/provider/requests', also: ['/provider/send-offer'] },
            { label: tr('Messages'), icon: MessageCircle, route: '/provider/messages' },
            { label: tr('Carte'), icon: Map, route: '/provider/map' },
          ],
        },
        {
          title: tr('Mon activité'),
          items: [
            { label: tr('Rendez-vous'), short: tr('Agenda'), icon: CalendarDays, route: '/provider/agenda' },
            { label: tr('Mes services'), short: tr('Services'), icon: Wrench, route: '/provider/services' },
            { label: tr('Mes horaires'), short: tr('Horaires'), icon: Clock, route: '/provider/hours' },
            { label: tr('Revenus'), icon: TrendingUp, route: '/provider/earnings', also: ['/provider/withdraw'] },
            { label: 'Sèvi Go', icon: SevigoMark, route: '/sevigo/dashboard' },
          ],
        },
        {
          title: tr('Compte'),
          items: [
            { label: tr('Notifications'), short: tr('Alertes'), icon: Bell, route: '/provider/notifications' },
            { label: 'Sèvizi Pro', short: 'Pro', icon: Crown, route: '/provider/upgrade' },
            { label: tr('Profil'), icon: User, route: '/provider/profile', also: ['/provider/edit-profile', '/provider/verification'] },
          ],
        },
      ]}
    >
      <Tabs backBehavior="history" screenOptions={tabBar}>
        <Tabs.Screen name="dashboard" options={{ tabBarLabel: tr('Accueil'), tabBarIcon: ({ color }) => <LayoutDashboard size={22} color={color} /> }} />
        <Tabs.Screen name="requests"  options={{ tabBarLabel: tr('Demandes'), tabBarIcon: ({ color }) => <List size={22} color={color} /> }} />
        <Tabs.Screen name="messages"  options={{ tabBarLabel: tr('Messages'), tabBarIcon: ({ color }) => <MessageCircle size={22} color={color} /> }} />
        <Tabs.Screen name="map"       options={{ tabBarLabel: tr('Carte'), tabBarIcon: ({ color }) => <Map size={22} color={color} /> }} />
        <Tabs.Screen name="profile"   options={{ tabBarLabel: tr('Profil'), tabBarIcon: ({ color }) => <User size={22} color={color} /> }} />
        {/* Hidden screens — navigable but not in the bottom bar */}
        {['send-offer', 'active-job', 'earnings', 'verification', 'edit-profile', 'upgrade', 'withdraw', 'services', 'hours', 'agenda', 'notifications']
          .map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
      </Tabs>
    </AppShell>
  );
}
