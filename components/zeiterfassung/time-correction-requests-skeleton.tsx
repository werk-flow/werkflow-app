import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export function TimeCorrectionRequestsSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-busy="true">
      <span className="sr-only">Zeitkorrekturen werden geladen.</span>
      <Skeleton className="h-5 w-44" />
      {Array.from({ length: 2 }, (_, index) => (
        <Card key={index} className="gap-4 py-4">
          <CardHeader className="px-4">
            <div className="flex items-start gap-3">
              <Skeleton className="size-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-48 max-w-full" />
                <Skeleton className="h-3 w-64 max-w-full" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 px-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-8 w-40" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
