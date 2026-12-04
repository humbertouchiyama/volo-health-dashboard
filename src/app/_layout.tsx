import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { useColors } from '@/constants/theme';
import { createHealthRepository } from '@/features/health/data/create-health-repository';
import { HealthRepositoryProvider } from '@/features/health/data/repository-context';
import { useAppFonts } from '@/shared/ui/use-app-fonts';
import { useActiveScenario } from '@/shared/visual/scenario';

const queryClient = new QueryClient();
const repository = createHealthRepository();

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
    <QueryClientProvider client={queryClient}>
      <HealthRepositoryProvider repository={repository}>
        <ThemeProvider value={theme}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="detail/[metric]" />
            <Stack.Screen name="visual/[state]" />
          </Stack>
          <StatusBar style="light" hidden={scenario !== null} />
        </ThemeProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>
  );
}
