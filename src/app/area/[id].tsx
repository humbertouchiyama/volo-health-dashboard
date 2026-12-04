import { Redirect, useLocalSearchParams } from 'expo-router';

import { AreaScreen } from '@/features/scores/components/area-screen';

export default function Area() {
  const { id } = useLocalSearchParams();
  return typeof id === 'string' ? <AreaScreen id={id} /> : <Redirect href="/scores" />;
}
