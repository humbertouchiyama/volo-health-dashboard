import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { useColors } from '@/constants/theme';
import { FakeSource } from '@/features/health/data/fake-source';
import { HealthRepositoryProvider } from '@/features/health/data/repository-context';

const queryClient = new QueryClient();
const repository = new FakeSource();

export default function RootLayout() {
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  const colors = useColors();

  return (
    <QueryClientProvider client={queryClient}>
      <HealthRepositoryProvider repository={repository}>
        <ThemeProvider value={{ ...base, colors: { ...base.colors, background: colors.surface } }}>
          <Stack screenOptions={{ headerShown: false }} />
          <StatusBar style="auto" />
        </ThemeProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>
  );
}
