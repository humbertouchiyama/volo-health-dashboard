import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useColors } from '@/constants/theme';
import { LaunchGate } from '@/features/connect/hooks/use-connect';
import { createHealthRepository } from '@/shared/health/create-health-repository';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { createLabsRepository } from '@/shared/labs/create-labs-repository';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { useAppFonts } from '@/shared/ui/use-app-fonts';
import { useActiveScenario } from '@/shared/visual/scenario';

const queryClient = new QueryClient();
const repository = createHealthRepository();
const longHistoryRepository = new FakeSource({ history: 'long' }); // dev visual states only
const labsRepository = createLabsRepository();

export default function RootLayout() {
  const scenario = useActiveScenario();
  const colors = useColors();
  const fontsReady = useAppFonts();
  if (!fontsReady) return null;
  const theme = {
    ...DarkTheme,
    colors: { ...DarkTheme.colors, background: colors.surface, card: colors.surface, text: colors.fg, border: colors.line, primary: colors.accent },
  };

  return (
    <GestureHandlerRootView testID="gesture-root">
      <QueryClientProvider client={queryClient}>
        <LabsRepositoryProvider repository={labsRepository}>
          <HealthRepositoryProvider repository={scenario?.flags.history === 'long' ? longHistoryRepository : repository}>
            <ThemeProvider value={theme}>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="connect" />
                <Stack.Screen name="importing" />
                <Stack.Screen name="connected" />
                <Stack.Screen name="visual/[state]" />
              </Stack>
              <LaunchGate />
              <StatusBar style="light" hidden={scenario !== null} />
            </ThemeProvider>
          </HealthRepositoryProvider>
        </LabsRepositoryProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
