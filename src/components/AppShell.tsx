// Navigation that adapts to the screen, shared by the client, provider, admin
// and Sèvi Go areas: a labelled bottom tab bar on phones, an icon rail on
// tablets, a sidebar on desktop. Each area only lists its destinations.
import React from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Platform } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LucideIcon } from 'lucide-react-native';
import { colors, radii, spacing, text, typography } from '../theme/tokens';
import { NavWidthContext, useLayout } from '../theme/responsive';
import { tr } from '../i18n';

const RAIL_WIDTH = 96;
const SIDEBAR_WIDTH = 248;

export type NavItem = {
  route: string;
  label: string;
  /** Shorter word for the narrow rail, when the label doesn't fit. */
  short?: string;
  icon: LucideIcon | React.ComponentType<{ size?: number; color?: string }>;
  /** Other screens that belong to this item, so it stays highlighted there. */
  also?: string[];
};

export type NavSection = { title?: string; items: NavItem[] };

export function AppShell({ sections, brand, home, action, children }: {
  sections: NavSection[];
  brand: { mark: React.ReactNode; full: React.ReactNode };
  home: string;
  /** The one thing people come here to do; always one tap away. */
  action?: { label: string; short: string; route: string; icon: LucideIcon };
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { isPhone, isDesktop } = useLayout();

  // The tree keeps the same shape at every width: turning a tablet or resizing
  // a window must not remount the screens and lose a half-filled form.
  const navWidth = isPhone ? 0 : (isDesktop ? SIDEBAR_WIDTH : RAIL_WIDTH) + insets.left;
  const Action = action?.icon;

  return (
    <NavWidthContext.Provider value={navWidth}>
      <View style={styles.root}>
        {!isPhone && (
          <View
            role="navigation"
            style={[styles.side, { width: navWidth, paddingLeft: insets.left, paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}
          >
            <Pressable
              accessibilityRole="link" accessibilityLabel={tr('Accueil')}
              style={[styles.brand, !isDesktop && styles.brandRail]}
              onPress={() => router.navigate(home as any)}
            >
              {isDesktop ? brand.full : brand.mark}
            </Pressable>

            {action && Action && (
              <Pressable
                accessibilityRole="button" accessibilityLabel={action.label}
                style={({ pressed }) => [styles.action, !isDesktop && styles.actionRail, pressed && styles.pressed]}
                onPress={() => router.navigate(action.route as any)}
              >
                <Action size={20} color={colors.white} strokeWidth={2.4} />
                <Text style={isDesktop ? styles.actionText : styles.actionTextRail} numberOfLines={1}>{isDesktop ? action.label : action.short}</Text>
              </Pressable>
            )}

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.lg, paddingHorizontal: isDesktop ? spacing.md : spacing.sm }} showsVerticalScrollIndicator={false}>
              {sections.map((section, i) => (
                <View key={section.title ?? i} style={{ gap: 2 }}>
                  {isDesktop && !!section.title && <Text style={styles.sectionTitle}>{section.title}</Text>}
                  {!isDesktop && i > 0 && <View style={styles.divider} />}
                  {section.items.map(({ route, label, short, icon: Icon, also }) => {
                    const active = pathname === route || pathname.startsWith(route + '/') || !!also?.some(a => pathname === a || pathname.startsWith(a + '/'));
                    const tint = active ? colors.creme : colors.textMutedDark;
                    return (
                      <Pressable
                        key={route}
                        accessibilityRole="link" accessibilityLabel={label} aria-current={active ? 'page' : undefined}
                        style={({ pressed }) => [isDesktop ? styles.item : styles.itemRail, active && styles.itemActive, pressed && styles.pressed]}
                        onPress={() => router.navigate(route as any)}
                      >
                        <Icon size={isDesktop ? 20 : 22} color={active ? colors.vert : colors.textMutedDark} />
                        <Text style={[isDesktop ? styles.itemText : styles.itemTextRail, { color: tint }]} numberOfLines={1}>
                          {isDesktop ? label : short ?? label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
        )}
        <View key="content" style={styles.content}>{children}</View>
      </View>
    </NavWidthContext.Provider>
  );
}

/** screenOptions for the area's <Tabs>: the bottom bar only exists on phones. */
export function useTabBarOptions() {
  const { isPhone } = useLayout();
  const insets = useSafeAreaInsets();
  return {
    headerShown: false,
    tabBarShowLabel: true,
    tabBarLabelPosition: 'below-icon' as const,
    tabBarActiveTintColor: colors.vertDark,
    tabBarInactiveTintColor: colors.textMuted,
    tabBarLabelStyle: { fontSize: 11, fontFamily: typography.semibold },
    tabBarStyle: isPhone ? {
      height: 64 + insets.bottom,
      backgroundColor: colors.white,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 6,
      paddingBottom: 6 + insets.bottom,
    } : { display: 'none' as const },
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: colors.creme },
  content: { flex: 1, minWidth: 0, overflow: 'hidden' },
  side: { backgroundColor: colors.encre, gap: spacing.lg },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.xl },
  brandRail: { justifyContent: 'center', paddingHorizontal: 0 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 48, marginHorizontal: spacing.md, borderRadius: radii.md, backgroundColor: colors.vertDark },
  actionRail: { flexDirection: 'column', gap: 2, height: 58, marginHorizontal: spacing.sm },
  actionText: { ...text.bodyMd, color: colors.white },
  actionTextRail: { fontFamily: typography.semibold, fontSize: 11, lineHeight: 14, color: colors.white },
  sectionTitle: { fontFamily: typography.semibold, fontSize: 12, lineHeight: 16, color: colors.textMutedDark, paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  divider: { height: 1, backgroundColor: colors.borderDark, marginBottom: spacing.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.md },
  itemRail: { alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 56, borderRadius: radii.md, paddingHorizontal: 2 },
  itemActive: { backgroundColor: colors.encreSoft },
  itemText: { fontFamily: typography.medium, fontSize: 15, lineHeight: 20, flexShrink: 1 },
  itemTextRail: { fontFamily: typography.medium, fontSize: 11, lineHeight: 14 },
  pressed: { opacity: 0.8 },
});
