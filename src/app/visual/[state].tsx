import { useLocalSearchParams } from 'expo-router';

import { VisualScenario } from '@/shared/visual/visual-scenario';

export default function VisualState() {
  const { state } = useLocalSearchParams<{ state: string }>();
  return <VisualScenario state={state} />;
}
