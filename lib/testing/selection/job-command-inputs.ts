const SCRIPT_OPERAND = /^(?:\.\/)?((?:scripts|\.github)\/[\w./-]+\.(?:[cm]?[jt]sx?|sh))$/;
const LAUNCHER = /^(?:bun(?: run)?|node|bash|sh)\s+/;
const INSTALL_LIFECYCLE = ['preinstall', 'install', 'postinstall', 'prepare'];

/** Resolve supported command operands. Indirect invocations belong in the explicit job inputs. */
export function jobCommandInputs(
  commands: readonly string[],
  packageScripts: Readonly<Record<string, string>>,
): string[] {
  const inputs = new Set<string>();
  const visited = new Set<string>();
  function visitPackage(name: string): void {
    if (visited.has(name) || !Object.hasOwn(packageScripts, name)) return;
    visited.add(name);
    visit(packageScripts[name] ?? '');
  }
  function visit(command: string): void {
    // Here-documents can contain entire scripts as data. Declare those invocations explicitly.
    if (/(?<!<)<<(?!<)/.test(command)) return;
    // Keep quotes, escaped separators and comments intact, including multiline quoted data.
    const fragmentsPattern = /(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|#[^\n]*|[^"'\\#;&|\n])+/g;
    if (
      command
        .replace(fragmentsPattern, '')
        .replace(/[;&|\n]/g, '')
        .trim()
    )
      return;
    const fragments = command.match(fragmentsPattern) ?? [];
    for (const fragment of fragments) {
      const line = fragment.trim().replace(/^(?:[\w]+=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)*/, '');
      if (/^bun install(?:\s|$)/.test(line)) INSTALL_LIFECYCLE.forEach(visitPackage);
      const operand = /^(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(line.replace(LAUNCHER, ''));
      const word = operand?.[1] ?? operand?.[2] ?? operand?.[3] ?? '';
      if (LAUNCHER.test(line) || line.startsWith('./')) {
        const path = SCRIPT_OPERAND.exec(word)?.[1];
        if (path) inputs.add(path);
      }
      if (/^bun run\s/.test(line)) visitPackage(word);
    }
  }
  commands.forEach(visit);
  return [...inputs];
}
