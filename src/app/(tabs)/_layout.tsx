import { Tabs } from 'expo-router/js-tabs';

import { useColors } from '@/constants/theme';
import { TabBar } from '@/shared/ui/tab-bar';

export default function TabsLayout() {
  const colors = useColors();

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.surface } }}>
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="scores" options={{ title: 'Scores' }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
      <Tabs.Screen name="labs" options={{ title: 'Labs' }} />
    </Tabs>
  );
}
