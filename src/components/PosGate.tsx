// Sèvi Go POS screens are an Unlimited-plan feature. This wraps them: it
// checks the plan, shows an upgrade prompt otherwise. It's only the friendly
// layer — the database enforces the same rule (sevigo_has_pos), so a hacked
// client can't sell or add products without the plan.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Lock } from 'lucide-react-native';
import { colors } from '../theme/tokens';
import { Empty, LoadError, ScreenHeader, s } from './sevigo/kit';
import { fetchSevigoUsage } from '../lib/sevigo/api';
import { reportError } from '../lib/reportError';
import { tr } from '../i18n';

export function PosGate({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<'loading' | 'ok' | 'locked' | 'failed'>('loading');

  // Checked each time the screen comes back: the plan may have changed meanwhile.
  // A failed check never closes a till that is already open.
  const check = useCallback(() => {
    fetchSevigoUsage()
      .then(u => setState(u.planId === 'unlimited' ? 'ok' : 'locked'))
      .catch(e => { reportError(e); setState(v => (v === 'ok' ? v : 'failed')); });
  }, []);
  useFocusEffect(check);

  if (state === 'ok') return <>{children}</>;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScreenHeader title={title} back="phone" />
      {state === 'loading' ? <ActivityIndicator color={colors.vert} style={{ marginTop: 60 }} />
        : state === 'failed' ? <LoadError onRetry={check} />
        : <Empty icon={Lock} title={tr('Inclus dans la formule Unlimited')} body={tr('Vendez au comptoir, imprimez les reçus et suivez votre stock à chaque vente.')} action={{ label: tr('Voir les formules'), onPress: () => router.push('/sevigo/plan') }} />}
    </SafeAreaView>
  );
}
