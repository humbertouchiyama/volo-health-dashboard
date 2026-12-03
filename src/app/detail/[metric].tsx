import { Redirect, useLocalSearchParams } from 'expo-router';

import { DetailScreen } from '@/features/health/components/detail-screen';
import { isDetailMetric } from '@/features/health/hooks/use-detail';

export default function Detail() {
  const { metric } = useLocalSearchParams();
  return isDetailMetric(metric) ? <DetailScreen metric={metric} /> : <Redirect href="/" />;
}
