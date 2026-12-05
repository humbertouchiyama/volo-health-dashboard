import { Redirect, useLocalSearchParams } from 'expo-router';

import { LabsFocusScreen } from '@/features/labs/components/labs-screen';

export default function LabsFocus() {
  const { marker, from } = useLocalSearchParams();
  if (typeof marker !== 'string') return <Redirect href="/labs" />;
  return <LabsFocusScreen marker={marker} from={typeof from === 'string' ? from : undefined} />;
}
