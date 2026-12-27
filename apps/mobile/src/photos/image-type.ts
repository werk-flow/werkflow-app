/** Keep an existing JPEG ending. Give converted images a name the office can open. */
export function jpegName(name: string): string {
  if (/\.jpe?g$/i.test(name)) return name;
  const stem = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 250);
  return `${stem || 'Foto'}.jpg`;
}
