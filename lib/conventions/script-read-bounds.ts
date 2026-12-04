import ts from 'typescript';
import { parseProductSource } from './product-sources';
import { stringValue } from './query-chains';

export type ReadBoundFinding = { line: number; fix: string };

// Every REST GET uses pagination, including singleton endpoints. Without a
// next-page Link, gh returns the same response. No endpoint catalog can drift.
const BODY_METHODS = new Set(['json', 'text', 'arrayBuffer', 'blob', 'bytes', 'getReader', 'formData']);

function literalWord(node: ts.Expression): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => `{value}${span.literal.text}`).join('');
  }
  return '{value}';
}

function commandWords(node: ts.CallExpression, githubApi: boolean): string[] | undefined {
  const name = node.expression.getText();
  const first = node.arguments[0];
  if (!first) return undefined;
  if (name === 'gh') return ['gh', ...node.arguments.map(literalWord)];
  if (name === 'api' && githubApi) return ['gh', 'api', ...node.arguments.map(literalWord)];
  if (ts.isArrayLiteralExpression(first)) return first.elements.filter(ts.isExpression).map(literalWord);
  if (stringValue(first) === 'gh') {
    const args = node.arguments[1];
    return args && ts.isArrayLiteralExpression(args) && !args.elements.some(ts.isSpreadElement)
      ? ['gh', ...args.elements.filter(ts.isExpression).map(literalWord)]
      : undefined;
  }
  // Literal shell commands only. An interpolated endpoint remains unknown.
  const command = literalWord(first);
  return /^gh\s+api\s/.test(command) ? command.replace(/['"]/g, '').split(/\s+/) : undefined;
}

function githubReadProblem(words: string[]): 'pagination' | 'input' | undefined {
  if (words[0] !== 'gh' || words[1] !== 'api') return undefined;
  const takesValue = new Set([
    '-X',
    '--method',
    '-H',
    '--header',
    '-q',
    '--jq',
    '-t',
    '--template',
    '--hostname',
    '--input',
    '--cache',
    '-f',
    '-F',
    '--field',
    '--raw-field',
  ]);
  let endpoint: string | undefined;
  let method: string | undefined;
  let fields = false;
  let bodyInput = false;
  let paginate = false;
  for (let index = 2; index < words.length; index += 1) {
    const word = words[index];
    if (!word) continue;
    const equal = word.indexOf('=');
    const attached = /^-[XfF].+/.test(word);
    const option = attached ? word.slice(0, 2) : equal > 0 ? word.slice(0, equal) : word;
    const inline = attached ? word.slice(2) : equal > 0 ? word.slice(equal + 1) : undefined;
    if (option === '--paginate') {
      paginate = inline === undefined || /^(?:1|t|true)$/i.test(inline);
      continue;
    }
    if (takesValue.has(option)) {
      const value = inline ?? words[++index];
      if (option === '-X' || option === '--method') method = value?.toUpperCase();
      if (['-f', '-F', '--field', '--raw-field'].includes(option)) fields = true;
      if (option === '--input' && value !== undefined && value !== '') bodyInput = true;
      continue;
    }
    if (!word.startsWith('-') && endpoint === undefined) endpoint = word;
  }
  if (
    (method !== undefined && ['POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'].includes(method)) ||
    (method === undefined && (fields || bodyInput))
  )
    return undefined;
  if (!endpoint || endpoint === 'graphql') return undefined;
  if (bodyInput) return 'input';
  return paginate ? undefined : 'pagination';
}

/** Script body consumers and GitHub list invocations that can allocate or truncate without a bound. */
export function scriptReadBounds(file: string, text: string): ReadBoundFinding[] {
  const source = parseProductSource(file, text);
  const findings: ReadBoundFinding[] = [];
  const githubApi = /['"]gh['"][\s\S]*?['"]api['"]/.test(text);
  const zodNames = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const modulePath = statement.moduleSpecifier.text;
    if (!/(?:^|\/)zod(?:$|\/)/.test(modulePath)) continue;
    const clause = statement.importClause;
    if (clause?.name) zodNames.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      zodNames.add(bindings.name.text);
      zodNames.add(`${bindings.name.text}.z`);
      zodNames.add(`${bindings.name.text}.default`);
    }
    if (bindings && ts.isNamedImports(bindings))
      for (const binding of bindings.elements)
        if (['z', 'default'].includes((binding.propertyName ?? binding.name).text))
          zodNames.add(binding.name.text);
  }
  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node)) return;
    const words = commandWords(node, githubApi);
    let fix: string | undefined;
    const githubProblem = words && githubReadProblem(words);
    if (githubProblem === 'input')
      fix =
        'gh api cannot paginate --input. For a REST GET, send query parameters with --field, --method GET and --paginate. See docs/technical/realtime-and-caching.md#add-a-list.';
    if (githubProblem === 'pagination')
      fix =
        'Use gh api --paginate for REST reads so a list cannot truncate. See docs/technical/realtime-and-caching.md#add-a-list.';
    if (ts.isPropertyAccessExpression(node.expression) && BODY_METHODS.has(node.expression.name.text)) {
      const receiver = node.expression.expression.getText(source);
      // Local stdin/files/child output are not fetch responses. Network wrappers
      // are deliberately included, so renaming `response` cannot hide a read.
      if (!zodNames.has(receiver) && !/^(?:Bun\.(?:stdin|file\()|new Response\(child\.)/.test(receiver))
        fix =
          'Read the response through readLimitedBytes, readLimitedJson or readLimitedText (lib/http/response-body.ts), with a byte limit enforced while streaming. See docs/technical/realtime-and-caching.md#add-a-list.';
    }
    if (fix)
      findings.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, fix });
  });
  return findings;
}
