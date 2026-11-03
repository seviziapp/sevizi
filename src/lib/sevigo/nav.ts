// Back button for Sèvi Go screens. A screen opened directly (coming back from a
// payment, or a reload on the web) has nothing to go back to, so it falls back
// to the dashboard instead of doing nothing.
import type { useRouter } from 'expo-router';

export function sevigoBack(router: ReturnType<typeof useRouter>) {
  if (router.canGoBack()) router.back();
  else router.replace('/sevigo/dashboard');
}
