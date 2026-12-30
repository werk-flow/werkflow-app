import { useRouter } from 'expo-router';
import { Button } from '@/components/ui/button';
import { COMPARE } from '@/comparison-messages';
import { canCompare } from '@/customer-decisions/rules';
import type { StoredReport } from '@/reports/report-store';

export function draftConflict(report: StoredReport) {
  return report.state === 'stopped' && report.decision?.edit === 'reconcile' && canCompare(report.reason);
}

export function CompareButton({ reportId, title }: { reportId: string; title: string }) {
  const router = useRouter();
  return (
    <Button
      label={COMPARE}
      variant="outline"
      spoken={`${COMPARE}, ${title}`}
      onPress={() => router.navigate(`/einsatz/vergleich/${reportId}`)}
    />
  );
}
