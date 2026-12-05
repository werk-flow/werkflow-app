// RFC 9110: If-None-Match uses weak comparison for an existing representation.
export function matchesIfNoneMatch(value: string | null, etag: string): boolean {
  if (value === null) return false;
  if (value.trim() === '*') return true;
  const current = etag.replace(/^W\//, '');
  let quoted = false;
  let start = 0;
  const tags: string[] = [];
  for (let index = 0; index < value.length; index++) {
    if (value[index] === '"') quoted = !quoted;
    if (value[index] === ',' && !quoted) {
      tags.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  tags.push(value.slice(start).trim());
  return tags.some((tag) => {
    const opaque = tag.replace(/^W\//, '');
    return /^"[\x21\x23-\x7e\x80-\xff]*"$/.test(opaque) && opaque === current;
  });
}
