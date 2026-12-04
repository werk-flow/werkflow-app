import ts from 'typescript';
import { resolveProductModule, type SourceHost } from './module-imports';
import { parseProductSource } from './product-sources';

/** A source-only program: no libraries, generated types or dependency packages. */
export function liveViewProgram(files: readonly string[], host: SourceHost): ts.Program {
  const options: ts.CompilerOptions = { noLib: true, noResolve: false, jsx: ts.JsxEmit.Preserve };
  const compilerHost: ts.CompilerHost = {
    fileExists: (file) => host(file) !== null,
    readFile: (file) => host(file) ?? undefined,
    getSourceFile: (file) => {
      const text = host(file);
      return text === null ? undefined : parseProductSource(file, text);
    },
    getDefaultLibFileName: () => '',
    writeFile: () => {},
    getCurrentDirectory: () => '',
    getDirectories: () => [],
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    resolveModuleNames: (names, importer) =>
      names.map((name) => {
        const resolvedFileName = resolveProductModule(importer, name, host);
        return resolvedFileName === null ? undefined : { resolvedFileName };
      }),
  };
  return ts.createProgram([...files], options, compilerHost);
}

/** The runtime definition of an identifier, through renamed imports and re-exports. */
export function liveValueDeclaration(checker: ts.TypeChecker, node: ts.Node): ts.Declaration | undefined {
  let symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  return symbol?.valueDeclaration;
}

/** A named property, including shorthand, of hook options or a registry. */
export function liveOption(node: ts.Node | undefined, name: string): ts.Expression | undefined {
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
  for (const member of node.properties) {
    if (!member.name || !(ts.isIdentifier(member.name) || ts.isStringLiteralLike(member.name))) continue;
    if (member.name.text !== name) continue;
    if (ts.isPropertyAssignment(member)) return member.initializer;
    if (ts.isShorthandPropertyAssignment(member)) return member.name;
  }
  return undefined;
}
