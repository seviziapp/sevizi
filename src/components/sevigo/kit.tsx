// The pieces every Sèvi Go screen is made of: page header, fields, choices,
// lists and side panels. Phone, tablet and desktop differences live here, so
// the screens only say what they show.
import React, { createContext, useContext, useMemo } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput, TextInputProps, FlatList, ScrollView, Modal, KeyboardAvoidingView,
  StyleProp, TextStyle, ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Minus, Plus, Search, X } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, radii, shadow, spacing, text, typography } from '../../theme/tokens';
import { fieldBox } from '../../theme/webStyles';
import { PageKind, useLayout } from '../../theme/responsive';
import { sevigoBack } from '../../lib/sevigo/nav';
import { INVOICE_STATUS } from '../../lib/sevigo/format';
import type { SevigoInvoiceStatus } from '../../lib/sevigo/types';
import { tr } from '../../i18n';

const FIELD_BORDER = '#CFC9BA';

/** Text styles on top of the brand scale. Amounts are set in the text font with
 *  equal-width digits: Space Mono has no thin space, which broke "15 000" up. */
export const type = {
  field: { fontFamily: typography.semibold, fontSize: 14, lineHeight: 20, color: colors.encre } as TextStyle,
  meta: { fontFamily: typography.regular, fontSize: 14, lineHeight: 20, color: colors.textMuted } as TextStyle,
  section: { fontFamily: typography.semibold, fontSize: 18, lineHeight: 24, color: colors.encre } as TextStyle,
  amount: { fontFamily: typography.bold, fontSize: 16, lineHeight: 22, color: colors.encre, fontVariant: ['tabular-nums'] } as TextStyle,
  figure: { fontFamily: typography.bold, fontSize: 24, lineHeight: 30, color: colors.encre, fontVariant: ['tabular-nums'] } as TextStyle,
};

export type HeaderAction = { label: string; icon: LucideIcon; onPress: () => void };

/**
 * Title on the left, the page's main action on the right.
 * back: 'never' for pages in the phone's tab bar, 'phone' for pages the side
 * navigation already leads to on wider screens, 'always' for pages opened from another.
 */
export function ScreenHeader({ title, back = 'never', onBack, action, right, kind = 'list' }: {
  title: string; back?: 'never' | 'phone' | 'always'; onBack?: () => void;
  action?: HeaderAction; right?: React.ReactNode; kind?: PageKind;
}) {
  const { inset, isPhone } = useLayout(kind);
  const router = useRouter();
  const showBack = back === 'always' || (back === 'phone' && isPhone);
  return (
    <View style={[s.header, inset]}>
      {showBack && (
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} style={[s.back, shadow.sm]} onPress={onBack ?? (() => sevigoBack(router))}>
          <ArrowLeft size={22} color={colors.encre} />
        </Pressable>
      )}
      <Text role="heading" style={[isPhone && showBack ? text.h3 : text.h2, { color: colors.encre, flex: 1 }]} numberOfLines={1}>{title}</Text>
      {right && <View>{right}</View>}
      {action && (
        <Pressable accessibilityRole="button" style={({ pressed }) => [s.action, pressed && { opacity: 0.85 }]} onPress={action.onPress}>
          <action.icon size={18} color={colors.white} strokeWidth={2.4} />
          <Text style={[type.field, { color: colors.white }]}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** A label that stays visible, the control, then a hint or what is wrong with it. */
export function Field({ label, hint, error, children, style }: {
  label: string; hint?: string; error?: string; children: React.ReactNode; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ gap: 6 }, style]}>
      <Text style={type.field}>{label}</Text>
      {children}
      {error ? <Text style={s.fieldError}>{error}</Text> : hint ? <Text style={[type.meta, { fontSize: 13, lineHeight: 18 }]}>{hint}</Text> : null}
    </View>
  );
}

export function TextField({ label, hint, error, fieldStyle, style, ...input }: TextInputProps & {
  label: string; hint?: string; error?: string; fieldStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <Field label={label} hint={hint} error={error} style={fieldStyle}>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={colors.textMuted} {...input}
        style={[s.input, input.multiline && s.multiline, !!error && { borderColor: colors.terre }, style]}
      />
    </Field>
  );
}

export function SearchField({ value, onChange, placeholder, style }: {
  value: string; onChange: (v: string) => void; placeholder: string; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[s.search, style]} {...fieldBox}>
      <Search size={18} color={colors.textMuted} />
      <TextInput
        accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={colors.textMuted}
        value={value} onChangeText={onChange} style={s.searchInput} autoCorrect={false}
      />
      {!!value && (
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Effacer')} style={s.searchClear} onPress={() => onChange('')}>
          <X size={18} color={colors.textMuted} />
        </Pressable>
      )}
    </View>
  );
}

type Option<K> = { key: K; label: string; count?: number; icon?: LucideIcon };

/** Pick one of a few: filters (scroll) or answers in a form (wrap or fill the width). */
export function Choice<K extends string | number>({ label, options, value, onChange, layout = 'wrap', style }: {
  label: string; options: Option<K>[]; value: K; onChange: (k: K) => void;
  layout?: 'wrap' | 'scroll' | 'fill'; style?: StyleProp<ViewStyle>;
}) {
  const { isPhone } = useLayout();
  const chips = options.map(o => {
    const on = o.key === value;
    return (
      <Pressable
        key={o.key} role="radio" aria-checked={on} onPress={() => onChange(o.key)}
        style={({ pressed }) => [s.chip, layout === 'fill' && s.chipFill, on && s.chipOn, pressed && { opacity: 0.85 }]}
      >
        {o.icon && <o.icon size={17} color={on ? colors.white : colors.encre} />}
        <Text style={[type.field, { color: on ? colors.white : colors.encre }]} numberOfLines={1}>{o.label}</Text>
        {o.count !== undefined && <Text style={[type.meta, { fontVariant: ['tabular-nums'] }, on && { color: colors.creme, opacity: 0.8 }]}>{o.count}</Text>}
      </Pressable>
    );
  });
  return layout === 'scroll' ? (
    <ScrollView role="radiogroup" aria-label={label} horizontal showsHorizontalScrollIndicator={false} style={[{ flexGrow: 0, flexShrink: 0 }, isPhone && { marginHorizontal: -spacing.lg }]} contentContainerStyle={[{ gap: spacing.sm }, isPhone && { paddingHorizontal: spacing.lg }, style]}>{chips}</ScrollView>
  ) : (
    <View role="radiogroup" aria-label={label} style={[{ flexDirection: 'row', gap: spacing.sm }, layout === 'wrap' && { flexWrap: 'wrap' }, style]}>{chips}</View>
  );
}

export function Pill({ label, color }: { label: string; color: string }) {
  return <View style={[s.pill, { backgroundColor: color + '17' }]}><Text style={[s.pillText, { color }]} numberOfLines={1}>{label}</Text></View>;
}
export const StatusPill = ({ status }: { status: SevigoInvoiceStatus }) => <Pill {...INVOICE_STATUS[status]} />;

export function Initial({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <View style={[s.initial, { width: size, height: size }]} aria-hidden>
      <Text style={[type.field, { fontSize: 16, color: colors.vertDark }]}>{name.trim()[0]?.toUpperCase() ?? '?'}</Text>
    </View>
  );
}

export function Empty({ icon: Icon, title, body, action }: {
  icon: LucideIcon; title: string; body?: string; action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Icon size={26} color={colors.vertDark} /></View>
      <Text style={[type.section, { textAlign: 'center' }]}>{title}</Text>
      {!!body && <Text style={[text.body, { color: colors.textMuted, textAlign: 'center', maxWidth: 380 }]}>{body}</Text>}
      {action && (
        <Pressable accessibilityRole="button" style={({ pressed }) => [s.action, { marginTop: spacing.sm, height: 48, paddingHorizontal: spacing.xl }, pressed && { opacity: 0.85 }]} onPress={action.onPress}>
          <Text style={[text.bodyMd, { color: colors.white }]}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={s.loadError} onPress={onRetry}>
      <Text style={[text.small, { color: colors.terreDark }]}>{tr('Impossible de charger vos données. Touchez pour réessayer.')}</Text>
    </Pressable>
  );
}

/** Same row for every list: `lead` on the left, name and detail, then what's at the end. */
export function ListRow({ lead, title, detail, end }: { lead?: React.ReactNode; title: string; detail?: React.ReactNode; end?: React.ReactNode }) {
  return (
    <>
      {lead}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[text.bodyMd, { color: colors.encre }]} numberOfLines={1}>{title}</Text>
        {typeof detail === 'string' ? <Text style={type.meta} numberOfLines={1}>{detail}</Text> : detail}
      </View>
      {end}
    </>
  );
}

export type Column<T> = {
  key: string; label: string; render: (row: T) => React.ReactNode;
  /** Share of the free width (default 1), or a fixed width. */
  flex?: number; width?: number; right?: boolean;
  /** Left out when the table is narrow (tablets held upright). */
  extra?: boolean;
};

type ListProps<T> = {
  rows: T[]; keyOf: (row: T) => string; columns: Column<T>[];
  /** The row on a phone, where a table doesn't fit. */
  phone: (row: T) => React.ReactNode;
  onPress?: (row: T) => void;
  /** Rows under the same heading stay together (the days of a sales history). */
  section?: (row: T) => string;
  dim?: (row: T) => boolean;
};

const cellStyle = (c: Column<any>): ViewStyle => ({
  ...(c.width ? { width: c.width } : { flex: c.flex ?? 1, minWidth: 0 }), alignItems: c.right ? 'flex-end' : 'flex-start',
});

function useRows<T>({ rows, columns, phone, onPress, section, dim }: ListProps<T>) {
  const { isPhone, content } = useLayout('list');
  const shown = columns.filter(c => content >= 820 || !c.extra);
  return function row(item: T, i: number) {
    const heading = section?.(item);
    const first = i === 0 || (!!section && section(rows[i - 1]) !== heading);
    const last = i === rows.length - 1 || (!!section && section(rows[i + 1]) !== heading);
    const body = isPhone ? phone(item) : shown.map(c => <View key={c.key} style={cellStyle(c)}>{c.render(item)}</View>);
    const box = [s.row, !isPhone && s.rowWide, first && s.rowFirst, last && s.rowLast, dim?.(item) && { opacity: 0.6 }];
    return (
      <>
        {first && !!heading && <Text style={[type.field, { color: colors.textMuted, paddingTop: i ? spacing.lg : 0, paddingBottom: spacing.sm }]}>{heading}</Text>}
        {first && i === 0 && !isPhone && (
          <View style={[s.row, s.rowFirst, s.tableHead]} aria-hidden>
            {shown.map(c => <View key={c.key} style={cellStyle(c)}><Text style={[type.meta, { fontSize: 13 }]} numberOfLines={1}>{c.label}</Text></View>)}
          </View>
        )}
        {onPress
          ? <Pressable accessibilityRole="button" style={({ pressed }) => [box, first && i === 0 && !isPhone && s.underHead, pressed && { backgroundColor: colors.surface }]} onPress={() => onPress(item)}>{body}</Pressable>
          : <View style={[box, first && i === 0 && !isPhone && s.underHead]}>{body}</View>}
      </>
    );
  };
}

/** A scrolling list: rows on a phone, a table with headings on wider screens. Draws only what is on screen, so 2 000 clients stay smooth. */
export function DataList<T>({ top, empty, ...props }: ListProps<T> & { top?: React.ReactElement; empty: React.ReactElement }) {
  const { inset } = useLayout('list');
  const row = useRows(props);
  return (
    <FlatList
      data={props.rows} keyExtractor={props.keyOf} renderItem={({ item, index }) => row(item, index)}
      ListHeaderComponent={top} ListEmptyComponent={empty}
      style={{ flex: 1 }} contentContainerStyle={[s.list, inset]} initialNumToRender={25} keyboardShouldPersistTaps="handled"
    />
  );
}

/** The same rows inside a page that already scrolls (a few of them). */
export function DataRows<T>(props: ListProps<T>) {
  const row = useRows(props);
  return <View>{props.rows.map((r, i) => <React.Fragment key={props.keyOf(r)}>{row(r, i)}</React.Fragment>)}</View>;
}

/** Details or a form over the page: full screen on a phone, a panel on the right elsewhere, the list still visible behind. */
export function Panel({ visible, title, onClose, children, footer, form }: {
  visible: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode;
  /** Holds typed text: a stray click beside it must not close it. */
  form?: boolean;
}) {
  const { isPhone } = useLayout();
  return (
    <Modal visible={visible} transparent animationType={isPhone ? 'slide' : 'fade'} onRequestClose={onClose}>
      <View style={[{ flex: 1 }, !isPhone && s.backdrop]}>
        {!isPhone && <Pressable tabIndex={-1} accessible={false} style={StyleSheet.absoluteFill} onPress={form ? undefined : onClose} />}
        <SafeAreaView role="dialog" aria-label={title} edges={['top', 'bottom']} style={[s.panel, !isPhone && s.panelSide]}>
          <View style={s.panelHead}>
            <Text role="heading" style={[text.h3, { color: colors.encre, flex: 1 }]} numberOfLines={1}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={tr('Fermer')} style={s.panelClose} onPress={onClose}><X size={22} color={colors.encre} /></Pressable>
          </View>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <ScrollView contentContainerStyle={s.panelBody} keyboardShouldPersistTaps="handled">{children}</ScrollView>
            {footer && <View style={s.panelFoot}>{footer}</View>}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

// How much of the row each figure asks for, set by <Figures>.
const FigureBasis = createContext<number | `${number}%`>(0);

/** One amount and what it means. Several of them go in <Figures>. */
export function Figure({ label, value, detail, alert, onPress, wide }: {
  label: string; value: string; detail?: string; alert?: boolean; onPress?: () => void;
  /** Takes the whole row on a phone. */
  wide?: boolean;
}) {
  const { isPhone } = useLayout();
  const basis = useContext(FigureBasis);
  const box = [s.card, s.figure, { flexBasis: isPhone && wide ? '100%' as const : basis }];
  const body = (
    <>
      <Text style={type.meta}>{label}</Text>
      <Text style={[type.figure, isPhone && !wide && { fontSize: 20, lineHeight: 26 }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {!!detail && <Text style={[type.meta, alert && { color: colors.terreDark, fontFamily: typography.semibold }]}>{detail}</Text>}
    </>
  );
  return onPress
    ? <Pressable accessibilityRole="button" style={({ pressed }) => [box, pressed && { backgroundColor: colors.surface }]} onPress={onPress}>{body}</Pressable>
    : <View style={box}>{body}</View>;
}
export function Figures({ children }: { children: React.ReactNode }) {
  const { isPhone, content } = useLayout('list');
  // Four across would cut amounts in millions on an upright tablet: two rows of two.
  const twoRows = React.Children.toArray(children).length === 4 && content < 760;
  return (
    <FigureBasis.Provider value={isPhone ? 140 : twoRows ? '45%' : 0}>
      <View style={s.figures}>{children}</View>
    </FigureBasis.Provider>
  );
}

/** Plus and minus around a count. */
export function Stepper({ value, onChange, alert, max }: { value: number; onChange: (delta: number) => void; alert?: boolean; max?: number }) {
  const full = max !== undefined && value >= max;
  return (
    <View style={s.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Retirer un')} disabled={value === 0} style={[s.step, value === 0 && { opacity: 0.4 }]} onPress={() => onChange(-1)}><Minus size={17} color={colors.encre} /></Pressable>
      <Text style={[type.amount, { minWidth: 34, textAlign: 'center' }, alert && { color: colors.terreDark }]}>{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Ajouter')} disabled={full} style={[s.step, full && { opacity: 0.4 }]} onPress={() => onChange(1)}><Plus size={17} color={colors.encre} /></Pressable>
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** Icon and words, for the secondary things to do in a card or a panel. */
export function MiniButton({ icon: Icon, label, onPress, danger, style, disabled }: {
  icon: LucideIcon; label: string; onPress: () => void; danger?: boolean; style?: StyleProp<ViewStyle>; disabled?: boolean;
}) {
  const tint = danger ? colors.terreDark : colors.encre;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} style={({ pressed }) => [s.mini, pressed && { backgroundColor: colors.surface }, disabled && { opacity: 0.5 }, style]} onPress={onPress}>
      <Icon size={17} color={danger ? colors.terreDark : colors.vertDark} />
      <Text style={[type.field, { color: tint, flexShrink: 1 }]}>{label}</Text>
    </Pressable>
  );
}

/** Finds "ecole" in "École": what people type on a phone rarely has the accents. */
export const plain = (v?: string | null) => (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function useSearch<T>(rows: T[], query: string, textOf: (row: T) => string): T[] {
  return useMemo(() => {
    const q = plain(query.trim());
    const digits = q.replace(/\s/g, '');
    return !q ? rows : rows.filter(r => { const t = plain(textOf(r)); return t.includes(q) || (/^\+?\d+$/.test(digits) && t.replace(/\s/g, '').includes(digits)); });
  }, [rows, query]);
}

export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  scroll: { padding: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.xxxl, gap: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.md, minHeight: 68 },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, paddingHorizontal: spacing.lg, borderRadius: radii.md, backgroundColor: colors.vertDark },
  input: { ...text.body, lineHeight: undefined, height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: FIELD_BORDER, backgroundColor: colors.white, paddingHorizontal: spacing.md, color: colors.encre },
  multiline: { height: 88, paddingTop: 12, textAlignVertical: 'top' },
  fieldError: { fontFamily: typography.medium, fontSize: 14, lineHeight: 20, color: colors.terreDark },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 48, borderRadius: radii.md, borderWidth: 1, borderColor: FIELD_BORDER, backgroundColor: colors.white, paddingLeft: spacing.md },
  searchInput: { ...text.body, lineHeight: undefined, flex: 1, height: '100%', color: colors.encre },
  searchClear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipFill: { flex: 1, borderRadius: radii.md, paddingHorizontal: spacing.sm, minHeight: 48 },
  chipOn: { backgroundColor: colors.encre, borderColor: colors.encre },
  pill: { alignSelf: 'flex-start', borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontFamily: typography.semibold, fontSize: 13, lineHeight: 18 },
  initial: { borderRadius: radii.pill, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xl },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
  loadError: { backgroundColor: '#FBE9E3', borderRadius: radii.md, padding: spacing.lg },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.white, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  rowWide: { minHeight: 60, gap: spacing.lg, paddingHorizontal: spacing.xl },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg },
  rowLast: { borderBottomLeftRadius: radii.lg, borderBottomRightRadius: radii.lg },
  tableHead: { minHeight: 44, paddingVertical: spacing.sm, paddingHorizontal: spacing.xl, gap: spacing.lg, backgroundColor: '#F6F1E5' },
  underHead: { borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  backdrop: { backgroundColor: 'rgba(6,41,31,0.45)', alignItems: 'flex-end' },
  panel: { flex: 1, width: '100%', backgroundColor: colors.creme },
  panelSide: { maxWidth: 480 },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: spacing.xl, paddingRight: spacing.lg, paddingVertical: spacing.md },
  panelClose: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  panelBody: { paddingHorizontal: spacing.xl, paddingTop: spacing.xs, paddingBottom: spacing.xxl, gap: spacing.lg },
  panelFoot: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white },
  card: { backgroundColor: colors.white, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  figure: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  step: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  mini: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: 48, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing.md },
});
