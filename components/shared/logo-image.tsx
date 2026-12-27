import { cn } from '@/lib/utils';

/**
 * WerkFlow's name as a picture, for a light or a dark ground. A plain image:
 * `next/image` serves an SVG as it is, and its library would load on every
 * page, because the app's error and not-found screens show the logo too.
 */
export function LogoImage({ ground, className }: { ground: 'light' | 'dark'; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image does nothing for an SVG
    <img
      src={`/logo-text-${ground}.svg`}
      alt="WerkFlow"
      width={1600}
      height={352}
      className={cn('w-auto', className)}
      decoding="async"
      fetchPriority="high"
    />
  );
}
