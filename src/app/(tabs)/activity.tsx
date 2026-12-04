import { ActivityScreen } from '@/features/activity/components/activity-screen';
import { HealthGate } from '@/shared/health-blocked/blocked-view';

export default function ActivityRoute() {
  return (
    <HealthGate>
      <ActivityScreen />
    </HealthGate>
  );
}
