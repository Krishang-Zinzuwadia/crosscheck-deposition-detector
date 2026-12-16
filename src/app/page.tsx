import { SAMPLE_CASES } from '@/data/sampleCases';
import { getHealth } from '@/server/health';
import { CrossCheckApp } from '@/components/CrossCheckApp';

// Reads API-key presence from the environment on every request.
export const dynamic = 'force-dynamic';

export default function HomePage() {
  return <CrossCheckApp examples={SAMPLE_CASES} initialHealth={getHealth()} />;
}
