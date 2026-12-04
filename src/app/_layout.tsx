import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { useColors } from '@/constants/theme';
import { createHealthRepository } from '@/features/health/data/create-health-repository';
import { HealthRepositoryProvider } from '@/features/health/data/repository-context';
import { useActiveScenario } from '@/shared/visual/scenario';

const queryClient = new QueryClient();
const repository = createHealthRepository();

export default function RootLayout() {
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  const colors = useColors();
  const scenario = useActiveScenario();

  return (
    <QueryClientProvider client={queryClient}>
      <HealthRepositoryProvider repository={repository}>
        <ThemeProvider value={{ ...base, colors: { ...base.colors, background: colors.surface } }}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="detail/[metric]" />
            <Stack.Screen name="visual/[state]" />
          </Stack>
          <StatusBar style="auto" hidden={scenario !== null} />
        </ThemeProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>
  );
}
