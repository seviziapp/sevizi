import React, { useCallback, useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Sentry from '@sentry/react-native';
import { PostHogProvider } from 'posthog-react-native';
import { View, StyleSheet } from 'react-native';
import {
  useFonts,
  HankenGrotesk_300Light,
  HankenGrotesk_400Regular,
  HankenGrotesk_500Medium,
  HankenGrotesk_600SemiBold,
  HankenGrotesk_700Bold,
  HankenGrotesk_800ExtraBold,
} from '@expo-google-fonts/hanken-grotesk';
import { SpaceMono_400Regular, SpaceMono_700Bold } from '@expo-google-fonts/space-mono';
import { colors } from '../src/theme/tokens';
import { addWebStyles } from '../src/theme/webStyles';
import { isSevigoHost } from '../src/lib/brand';
import { LanguageRoot } from '../src/i18n';

SplashScreen.preventAutoHideAsync();

Sentry.init({
  dsn: 'https://2f48b209cccc07195ff559a41ef97a7c@o4511963789852672.ingest.de.sentry.io/4511963799617616',
  sendDefaultPii: true,
});

addWebStyles();

function RootLayout() {
  // go.sevizi.app: Sèvi Go tab title and icon (screens with their own <Head> override the title).
  useEffect(() => {
    if (!isSevigoHost()) return;
    document.title = 'Sèvi Go';
    let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.appendChild(icon); }
    icon.type = 'image/svg+xml';
    icon.href = '/sevigo-favicon.svg';
  }, []);

  const [fontsLoaded] = useFonts({
    HankenGrotesk_300Light,
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
    HankenGrotesk_700Bold,
    HankenGrotesk_800ExtraBold,
    SpaceMono_400Regular,
    SpaceMono_700Bold,
  });

  const onReady = useCallback(async () => {
    if (fontsLoaded) await SplashScreen.hideAsync();
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  return (
    <PostHogProvider
      apiKey="phc_qPZzf7oYNXruP7UVZZnXg7tKMHYJi3Q6gUFjLNjwXhQ9"
      options={{
        host: 'https://eu.i.posthog.com',
        enableSessionReplay: true,
        sessionReplayConfig: {
          maskAllTextInputs: true,
          maskAllImages: false,
          captureLog: true,
        },
        errorTracking: {
          autocapture: {
            uncaughtExceptions: true,
            unhandledRejections: true,
            console: true,
          },
        },
      }}
      autocapture
    >
      <LanguageRoot>
      <View style={{ flex: 1, backgroundColor: colors.creme }} onLayout={onReady}>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.creme },
            animation: 'slide_from_right',
          }}
        />
      </View>
      </LanguageRoot>
    </PostHogProvider>
  );
}

const styles = StyleSheet.create({});

export default Sentry.wrap(RootLayout);
