import React from 'react';
import { Tabs, useRouter } from 'expo-router';
import { View, Pressable, StyleSheet, Text } from 'react-native';
import { Home, Map, Plus, MessageCircle, User, LayoutGrid, ClipboardList, CalendarDays, Heart } from 'lucide-react-native';
import { colors, shadow, spacing, text, typography } from '../../src/theme/tokens';
import { Logo } from '../../src/components/Logo';
import { SevigoMark } from '../../src/components/SevigoLogo';
import { AppShell, useTabBarOptions } from '../../src/components/AppShell';

import { tr } from '../../src/i18n';

export default function ClientLayout() {
  const router = useRouter();
  const tabBar = useTabBarOptions();

  return (
    <AppShell
      home="/client/home"
      brand={{ mark: <Logo size={36} />, full: <><Logo size={34} /><Text style={[text.h3, { color: colors.creme }]}>Sèvizi</Text></> }}
      action={{ label: tr('Nouvelle demande'), short: tr('Demander'), route: '/client/new-request', icon: Plus }}
      sections={[
        {
          items: [
            { label: tr('Accueil'), icon: Home, route: '/client/home' },
            { label: tr('Mes demandes'), short: tr('Demandes'), icon: ClipboardList, route: '/client/requests', also: ['/client/offers', '/client/job-status', '/client/payment'] },
            { label: tr('Messages'), icon: MessageCircle, route: '/client/messages' },
            { label: tr('Rendez-vous'), short: tr('Agenda'), icon: CalendarDays, route: '/client/appointments', also: ['/client/book-appointment'] },
          ],
        },
        {
          items: [
            { label: tr('Carte'), icon: Map, route: '/client/map' },
            { label: tr('Catégories'), icon: LayoutGrid, route: '/client/categories' },
            { label: tr('Favoris'), icon: Heart, route: '/client/favorites' },
          ],
        },
        {
          items: [
            { label: 'Sèvi Go', icon: SevigoMark, route: '/sevigo/dashboard' },
            { label: tr('Profil'), icon: User, route: '/client/profile', also: ['/client/security', '/client/help', '/client/my-reviews'] },
          ],
        },
      ]}
    >
      <Tabs backBehavior="history" screenOptions={tabBar}>
        <Tabs.Screen name="home"     options={{ tabBarLabel: tr('Accueil'), tabBarIcon: ({ color }) => <Home size={22} color={color} /> }} />
        <Tabs.Screen name="map"      options={{ tabBarLabel: tr('Carte'), tabBarIcon: ({ color }) => <Map size={22} color={color} /> }} />
        <Tabs.Screen
          name="new-request"
          options={{
            tabBarButton: () => (
              <View style={styles.fabSlot}>
                <Pressable
                  accessibilityRole="button" accessibilityLabel={tr('Nouvelle demande')}
                  style={({ pressed }) => [styles.fab, pressed && { opacity: 0.85 }]}
                  onPress={() => router.navigate('/client/new-request' as any)}
                >
                  <Plus size={26} color={colors.white} strokeWidth={2.5} />
                </Pressable>
                <Text style={styles.fabLabel}>{tr('Demander')}</Text>
              </View>
            ),
          }}
        />
        <Tabs.Screen name="messages" options={{ tabBarLabel: tr('Messages'), tabBarIcon: ({ color }) => <MessageCircle size={22} color={color} /> }} />
        <Tabs.Screen name="profile"  options={{ tabBarLabel: tr('Profil'), tabBarIcon: ({ color }) => <User size={22} color={color} /> }} />
        {/* Hidden screens — navigable but not in the bottom bar */}
        {['requests', 'offers', 'my-reviews', 'security', 'help', 'notifications', 'job-status', 'payment', 'favorites', 'categories', 'book-appointment', 'appointments']
          .map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
      </Tabs>
    </AppShell>
  );
}

const styles = StyleSheet.create({
  fabSlot: { flex: 1, alignItems: 'center' },
  fab: {
    marginTop: -20,
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: colors.vertDark,
    alignItems: 'center', justifyContent: 'center',
    ...shadow.card,
  },
  fabLabel: { marginTop: spacing.xs - 1, fontSize: 11, fontFamily: typography.semibold, color: colors.textMuted },
});
