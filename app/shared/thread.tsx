import React from 'react';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ThreadView } from '../../src/components/ThreadView';

// Opened from offers and jobs by both clients and providers, outside either
// tab bar, so messaging works the same whichever side opens it.
export default function Thread() {
  const router = useRouter();
  const { requestId, otherName } = useLocalSearchParams<{ requestId?: string; otherName?: string }>();
  return <ThreadView requestId={requestId} otherName={otherName} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
}
