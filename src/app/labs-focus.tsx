import { Redirect, useLocalSearchParams } from 'expo-router';

import { LabsFocusScreen } from '@/features/labs/components/labs-screen';

export default function LabsFocus() {
  const { marker, from } = useLocalSearchParams();
  if (typeof marker !== 'string') return <Redirect href="/labs" />;
  // Keyed: a deep link can swap the marker in place, and the start position and open row are per marker.
  return <LabsFocusScreen key={marker} marker={marker} from={typeof from === 'string' ? from : undefined} />;
}
