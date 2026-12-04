import ts from 'typescript';
import { parseProductSource } from './product-sources';
import { stringValue } from './query-chains';

export type ReadBoundFinding = { line: number; fix: string };

// Collection names, not singleton resource suffixes (a run's /jobs is a list,
// /jobs/{id} is not). Unknown dynamic endpoints must go through --paginate.
const COLLECTION =
  /\/(?:pulls|issues|comments|reviews|commits|branches|tags|releases|runs|jobs|artifacts|check-runs|statuses|labels|events|members|repos|workflows|files)(?:\?|$)/;
const BODY_METHODS = new Set(['json', 'text', 'arrayBuffer', 'blob', 'bytes', 'getReader']);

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

function unpagedGithubList(words: string[]): boolean {
  if (words[0] !== 'gh' || words[1] !== 'api' || words.includes('--paginate')) return false;
  const methodAt = words.findIndex((word) => word === '-X' || word === '--method');
  const method = methodAt < 0 ? undefined : words[methodAt + 1];
  if (method !== undefined && method.toUpperCase() !== 'GET') return false;
  if (method === undefined && words.some((word) => ['-f', '-F', '--field', '--raw-field'].includes(word)))
    return false;
  // The endpoint normally follows `api`; skip option values when options precede it.
  const optionsWithValue = new Set(['-X', '--method', '-H', '--header', '-q', '--jq', '--hostname']);
  let endpoint: string | undefined;
  for (let index = 2; index < words.length; index += 1) {
    const word = words[index];
    if (!word) continue;
    if (optionsWithValue.has(word)) {
      index += 1;
      continue;
    }
    if (!word.startsWith('-')) {
      endpoint = word;
      break;
    }
  }
  if (!endpoint || endpoint === 'graphql') return false;
  return endpoint === '{value}' || COLLECTION.test(`/${endpoint.replace(/^\//, '')}`);
}

/** Script body consumers and GitHub list invocations that can allocate or truncate without a bound. */
export function scriptReadBounds(file: string, text: string): ReadBoundFinding[] {
  const source = parseProductSource(file, text);
  const findings: ReadBoundFinding[] = [];
  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node)) return;
    const words = commandWords(node, /['"]gh['"][\s\S]*?['"]api['"]/.test(text));
    let fix: string | undefined;
    if (words && unpagedGithubList(words)) fix = 'Read every GitHub list page with gh api --paginate.';
    if (ts.isPropertyAccessExpression(node.expression) && BODY_METHODS.has(node.expression.name.text)) {
      const receiver = node.expression.expression.getText(source);
      // Local stdin/files/child output are not fetch responses. Network wrappers
      // are deliberately included, so renaming `response` cannot hide a read.
      if (!/^(?:Bun\.(?:stdin|file\()|new Response\(child\.)/.test(receiver))
        fix =
          'Read the response through readLimitedJson or readLimitedText (lib/http/response-body.ts), with a byte limit enforced while streaming.';
    }
    if (fix)
      findings.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, fix });
  });
  return findings;
}
