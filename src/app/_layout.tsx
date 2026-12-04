import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { useColors } from '@/constants/theme';
import { createHealthRepository } from '@/features/health/data/create-health-repository';
import { HealthRepositoryProvider } from '@/features/health/data/repository-context';

const queryClient = new QueryClient();
const repository = createHealthRepository();

export default function RootLayout() {
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  const colors = useColors();

  return (
    <QueryClientProvider client={queryClient}>
      <HealthRepositoryProvider repository={repository}>
        <ThemeProvider value={{ ...base, colors: { ...base.colors, background: colors.surface } }}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="detail/[metric]" />
          </Stack>
          <StatusBar style="auto" />
        </ThemeProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>
  );
}
