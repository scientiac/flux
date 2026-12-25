import { useColorScheme } from '../hooks/use-color-scheme';
import { useMaterial3Theme } from '@pchmn/expo-material3-theme';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PaperProvider } from 'react-native-paper';
import 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { buildExpressiveTheme } from '../constants/theme';
import { AppProvider } from '../context/AppContext';
import { fontAssets } from '../src/sftp/fonts';

export const unstable_settings = {
  anchor: 'index',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { theme } = useMaterial3Theme();
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  const { NavigationTheme, PaperTheme } = useMemo(() => {
    const isDark = colorScheme === 'dark';
    const paperTheme = buildExpressiveTheme(isDark, theme);
    const navBase = isDark ? DarkTheme : DefaultTheme;

    return {
      PaperTheme: paperTheme,
      NavigationTheme: {
        ...navBase,
        dark: isDark,
        colors: {
          ...navBase.colors,
          primary: paperTheme.colors.primary,
          background: paperTheme.colors.background,
          card: paperTheme.colors.surface,
          text: paperTheme.colors.onSurface,
          border: paperTheme.colors.outlineVariant,
          notification: paperTheme.colors.error,
        },
      },
    };
  }, [colorScheme, theme]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(NavigationTheme.colors.background);
  }, [NavigationTheme.colors.background]);

  // Wait for JetBrains Mono so the first paint in editor/preview uses the exact font metrics.
  if (!fontsLoaded && !fontError) {
    return <View style={{ flex: 1, backgroundColor: NavigationTheme.colors.background }} />;
  }

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <PaperProvider theme={PaperTheme}>
          <AppProvider>
            <ThemeProvider value={NavigationTheme}>
              <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
                {/* Replacing back to the sites list should look like going back. */}
                <Stack.Screen name="index" options={{ animationTypeForReplace: 'pop' }} />
              </Stack>
              <StatusBar style="auto" />
            </ThemeProvider>
          </AppProvider>
        </PaperProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}
