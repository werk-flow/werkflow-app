/** What the catalog holds, in one sentence between the area's links and the list's tools. */
export function CatalogIntro({ children }: { children: string }) {
  return <p className="mb-4.5 text-sm text-muted-foreground sm:mb-6">{children}</p>;
}
