/** Restores an own property, including whether it existed before the test. */
export function restoreTestProperty(
  target: object,
  key: PropertyKey,
  original: PropertyDescriptor | undefined,
): boolean {
  return original ? Reflect.defineProperty(target, key, original) : Reflect.deleteProperty(target, key);
}

/** Captures the properties before installing a fake. Use the returned cleanup in a hook or finally. */
export function preserveTestProperties(target: object, ...keys: PropertyKey[]): () => void {
  const originals = keys.map((key) => ({ key, descriptor: Object.getOwnPropertyDescriptor(target, key) }));
  return () => {
    for (const { key, descriptor } of originals) {
      if (!restoreTestProperty(target, key, descriptor)) throw new Error(`Could not restore ${String(key)}`);
    }
  };
}
