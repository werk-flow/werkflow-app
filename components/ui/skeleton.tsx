/**
 * The one loading placeholder. `data-slot="skeleton"` is the busy signal the
 * browser settle step waits on (lib/testing/spec-support/busy-signals.ts);
 * the shape is decorative, so assistive tech skips it. The slot also
 * carries its look (app/globals.css), which the layout's static shell shares and `className` overrides.
 */
export function skeletonProps(className?: string) {
  return {
    'data-slot': 'skeleton',
    'aria-hidden': true,
    className,
  };
}

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...skeletonProps(className)} {...props} />;
}

/** Unseen words hold the width and the lines they will take. */
function SkeletonWords({ children }: { children: React.ReactNode }) {
  return (
    <Skeleton className="w-fit">
      <span className="invisible">{children}</span>
    </Skeleton>
  );
}

export { Skeleton, SkeletonWords };
