// The workspace package boundary (docs/technical/code-quality.md, "Packages").
// A package under packages/ is shared by the web app and the phone app
// (decision 0013, "Monorepo"), so it reaches nothing that only one of them
// can load: no app module, no path out of its own folder, no Next.js server
// module and no Supabase client. Another package is imported by its name.

import { dirname, relative, resolve, sep } from 'node:path';

const SERVER_ONLY_MODULES = [/^server-only$/, /^next(\/|$)/, /^@supabase\//];

/** The folder of the package that holds `filename`, or null outside packages/. */
function packageRootOf(cwd, filename) {
  const [top, name] = relative(cwd, filename).split(sep);
  return top === 'packages' && name ? resolve(cwd, top, name) : null;
}

const packageBoundaryRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      app: 'A package never imports from an app: `{{specifier}}` is a web app module. Move what the package needs into a package (docs/technical/code-quality.md, "Packages").',
      outside:
        'A package reaches nothing outside its own folder by path: `{{specifier}}` leaves it. Import another package by its name, `@werkflow/<name>` (docs/technical/code-quality.md, "Packages").',
      serverOnly:
        'A package never imports `{{specifier}}`: the phone app cannot load the Next.js server or a Supabase client. Keep that call in the app and pass its result in (docs/technical/code-quality.md, "Packages").',
    },
  },
  create(context) {
    const packageRoot = packageRootOf(context.cwd, context.filename);
    if (!packageRoot) return {};
    const directory = dirname(context.filename);
    function check(source) {
      if (source?.type !== 'Literal' || typeof source.value !== 'string') return;
      const specifier = source.value;
      const data = { specifier };
      if (specifier.startsWith('@/')) {
        context.report({ node: source, messageId: 'app', data });
      } else if (specifier.startsWith('.')) {
        const target = resolve(directory, specifier);
        if (target !== packageRoot && !target.startsWith(packageRoot + sep))
          context.report({ node: source, messageId: 'outside', data });
      } else if (SERVER_ONLY_MODULES.some((pattern) => pattern.test(specifier))) {
        context.report({ node: source, messageId: 'serverOnly', data });
      }
    }
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.argument?.literal ?? node.argument),
      TSExternalModuleReference: (node) => check(node.expression),
      'CallExpression[callee.name="require"]': (node) => check(node.arguments[0]),
    };
  },
};

/** @type {import('eslint').ESLint.Plugin} */
export const packageRules = {
  rules: {
    boundary: packageBoundaryRule,
  },
};
