import { resolve, sep } from 'node:path';
import ts from 'typescript';

const repositoryRoot = resolve(import.meta.dirname, '..');
const supabaseRoot = resolve(repositoryRoot, 'lib/supabase');
const compilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowJs: true,
  paths: { '@/*': [resolve(repositoryRoot, '*')] },
};

function isServerActionModule(file) {
  const source = ts.sys.readFile(file);
  if (source === undefined) return false; // Missing modules fail the compiler's import check.
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  for (const statement of parsed.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === 'use server') return true;
  }
  return false;
}

const coreOnlyRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      coreOnly:
        "A field-sync adapter must call a domain core, not a Supabase client or a 'use server' module. Move database access and domain rules into lib/<domain>/ and call that core from both adapters (docs/technical/architecture.md, decision 0013).",
    },
  },
  create(context) {
    function check(source) {
      // A template literal without substitutions names its module as plainly as a string.
      const specifier =
        source?.type === 'TemplateLiteral' && source.expressions.length === 0
          ? source.quasis[0]?.value.cooked
          : source?.value;
      if (typeof specifier !== 'string') return;
      let forbidden = specifier.startsWith('@/lib/supabase/') || specifier.startsWith('@supabase/');
      if (!forbidden) {
        const file = ts.resolveModuleName(specifier, context.filename, compilerOptions, ts.sys).resolvedModule
          ?.resolvedFileName;
        if (file) {
          forbidden = resolve(file).startsWith(`${supabaseRoot}${sep}`) || isServerActionModule(file);
        }
      }
      if (forbidden) context.report({ node: source, messageId: 'coreOnly' });
    }
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') check(node.arguments[0]);
      },
    };
  },
};

/** @type {import('eslint').ESLint.Plugin} */
export const fieldSyncRules = { rules: { 'core-only': coreOnlyRule } };
