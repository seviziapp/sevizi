import React from 'react';
import { Platform, Switch } from 'react-native';
import { colors } from '../theme/tokens';

// react-native-web colours the knob teal and draws the switch 20 px high
// unless told otherwise; the native apps already do the right thing.
const WEB: any = Platform.OS === 'web' ? { activeThumbColor: colors.white, style: { width: 48, height: 28 } } : null;

/** On/off switch in the brand colours. `label` is what screen readers announce. */
export function Toggle({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return (
    <Switch
      accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled}
      trackColor={{ false: colors.border, true: colors.vertDark }} thumbColor={colors.white}
      {...WEB}
    />
  );
}
