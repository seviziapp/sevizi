// How the app adapts to the screen it runs on. Three sizes, everywhere:
//   phone   — bottom tab bar, one column (screens keep their own paddings)
//   tablet  — narrow icon rail on the left, two columns where it helps
//   desktop — full sidebar on the left, content centred at a readable width
// Screens never compare widths themselves: they ask useLayout().
import React, { createContext, useContext, useState } from 'react';
import { useWindowDimensions, View, StyleProp, ViewStyle } from 'react-native';
import { spacing } from './tokens';

export const TABLET_MIN = 700;
export const DESKTOP_MIN = 1100;

/** Width taken by the rail or sidebar, provided by AppShell; 0 outside it. */
export const NavWidthContext = createContext(0);

/** Widest the content gets: a form, long text, a list or dashboard, or everything (maps). */
export type PageKind = 'form' | 'read' | 'list' | 'full';
const MAX_WIDTH: Record<PageKind, number> = { form: 640, read: 760, list: 1080, full: Number.POSITIVE_INFINITY };

export type Layout = {
  size: 'phone' | 'tablet' | 'desktop';
  isPhone: boolean;
  isDesktop: boolean;
  /**
   * Side padding that centres the content. Put it last on a header, on a
   * ScrollView's contentContainerStyle and on a fixed footer: backgrounds and
   * scrolling still span the whole window, only the content is narrowed.
   * Null on phones, where each screen's own padding applies.
   */
  inset: { paddingHorizontal: number } | null;
  /** The same, as a margin, for boxes that have a background of their own (search field, notice). */
  margins: { marginHorizontal: number } | null;
  /** Width left for the content once the navigation and side padding are taken off. */
  content: number;
};

export function useLayout(kind: PageKind = 'list'): Layout {
  const { width } = useWindowDimensions();
  const nav = useContext(NavWidthContext);
  const available = width - nav;
  if (width < TABLET_MIN) {
    return { size: 'phone', isPhone: true, isDesktop: false, inset: null, margins: null, content: available - spacing.xl * 2 };
  }
  const isDesktop = width >= DESKTOP_MIN;
  const side = Math.max(isDesktop ? 40 : 28, Math.round((available - MAX_WIDTH[kind]) / 2));
  return {
    size: isDesktop ? 'desktop' : 'tablet', isPhone: false, isDesktop,
    inset: { paddingHorizontal: side }, margins: { marginHorizontal: side }, content: available - side * 2,
  };
}

/**
 * Cards in as many equal columns as fit, one column on phones. A half-empty
 * last row keeps the same column width instead of stretching.
 */
export function Grid({ min = 320, max = 3, gap = spacing.md, children, style }: {
  min?: number; max?: number; gap?: number; children: React.ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const { content } = useLayout();
  const [measured, setMeasured] = useState(0);
  const width = measured || content;
  const columns = Math.max(1, Math.min(max, Math.floor((width + gap) / (min + gap))));
  // One pixel spare: the measured width is rounded, and rounding up would push the last card to the next row.
  const cell = Math.floor((width - 1 - gap * (columns - 1)) / columns);
  return (
    <View
      style={[{ flexDirection: 'row', flexWrap: 'wrap', gap }, style]}
      onLayout={e => setMeasured(Math.floor(e.nativeEvent.layout.width))}
    >
      {React.Children.toArray(children).map((child, i) => {
        const el = child as React.ReactElement<{ style?: any }>;
        // Cards on the same row end at the same height, whatever they contain.
        const style = el.props?.style;
        const card = typeof style === 'function' ? el : React.cloneElement(el, { style: [style, { flexGrow: 1 }] });
        return <View key={el.key ?? i} style={{ width: columns === 1 ? '100%' : cell }}>{card}</View>;
      })}
    </View>
  );
}
