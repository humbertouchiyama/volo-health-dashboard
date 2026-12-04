import { HealthGate } from '@/shared/health-blocked/blocked-view';
import { TabPlaceholder } from '@/shared/ui/tab-placeholder';

export default function Activity() {
  return (
    <HealthGate>
      <TabPlaceholder title="Activity" />
    </HealthGate>
  );
}
