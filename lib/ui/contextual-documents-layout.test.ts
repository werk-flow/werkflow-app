import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

import {
  ContextualDocumentRowFrame,
  ContextualDocumentsFrame,
  ContextualDocumentsSkeleton,
} from '@/components/dokumente/contextual-documents-layout';
import { BUTTON_VARIANTS } from '@/components/ui/button';

const root = join(import.meta.dir, '../..');
const description = 'Vertragsunterlagen dieser Abdeckung.';

function slotClass(markup: string, slot: string): string {
  const tag = markup.match(new RegExp(`<[^>]+data-slot="${slot}"[^>]*>`))?.[0];
  const className = tag?.match(/class="([^"]*)"/)?.[1];
  if (!className) throw new Error(`Missing rendered slot: ${slot}`);
  return className;
}

function syntaxFor(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(join(root, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

function componentUses(syntax: ts.SourceFile, owner: string, tag: string): boolean {
  const component = syntax.statements.find(
    (node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === owner,
  );
  if (!component) throw new Error(`Missing component: ${owner}`);
  function contains(node: ts.Node): boolean {
    return (
      ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(syntax) === tag) ||
      Boolean(ts.forEachChild(node, (child) => contains(child) || undefined))
    );
  }
  return contains(component);
}

test('resolved and loading documents use the same responsive frame and inert row geometry', () => {
  const resolved = renderToStaticMarkup(
    createElement(
      ContextualDocumentsFrame,
      {
        title: 'Dokumente & Bilder',
        description,
        actions: createElement('button', { type: 'button' }, 'Hochladen'),
      },
      createElement(ContextualDocumentRowFrame, null, 'Vertrag.pdf'),
    ),
  );
  const loading = renderToStaticMarkup(
    createElement(ContextualDocumentsSkeleton, {
      description,
      canUpload: true,
      canAttach: true,
    }),
  );
  for (const slot of [
    'contextual-documents-frame',
    'contextual-documents-header',
    'contextual-documents-actions',
    'list-row',
  ]) {
    expect(slotClass(loading, slot)).toBe(slotClass(resolved, slot));
  }
  // The frame's width decides, not the screen's: a narrow column keeps the text above the buttons.
  expect(slotClass(loading, 'contextual-documents-header')).toContain('flex-wrap');
  expect(slotClass(loading, 'contextual-documents-header')).not.toContain('sm:');
  expect(slotClass(loading, 'list-row')).not.toContain('hover:');
  expect(loading).toContain('Dokumente &amp; Bilder');
  expect(loading).toContain(description);
  expect(loading).toContain('aria-busy="true"');
  expect(loading).toContain('role="status"');
  expect(loading).not.toMatch(/<(?:button|input|a)(?:\s|>)/);
});

test('a bare group has no card and the heading level of a record section, loading or not', () => {
  const resolved = renderToStaticMarkup(
    createElement(ContextualDocumentsFrame, { title: 'Dokumente', bare: true }),
  );
  const loading = renderToStaticMarkup(createElement(ContextualDocumentsSkeleton, { bare: true }));
  for (const markup of [resolved, loading]) {
    expect(slotClass(markup, 'contextual-documents-frame')).not.toMatch(/(?:^| )(?:border|bg-card|p-4)/);
    expect(markup).toContain('data-pattern-region="heading"');
    expect(markup).toMatch(/<h2[^>]*data-focus-key/);
  }
});

/** The unseen buttons inside the toolbar's placeholders, in order. */
function toolbarPlaceholderClasses(markup: string): string[][] {
  const actions = markup.slice(
    markup.indexOf('data-slot="contextual-documents-actions"'),
    markup.indexOf('<span class="sr-only">Dokumente werden geladen.'),
  );
  return Array.from(actions.matchAll(/<span class="([^"]*)"/g), ([, className = '']) =>
    className.replaceAll('&gt;', '>').split(' '),
  );
}

/** The registry classes that set a `sm` button's height, padding and frame. */
function smButton(variant: 'default' | 'outline'): string[] {
  return [...BUTTON_VARIANTS.size.sm.split(' '), ...BUTTON_VARIANTS.variant[variant].split(' ')];
}

test('loading draws the toolbar buttons with their own registry size and variant', () => {
  const readonly = renderToStaticMarkup(createElement(ContextualDocumentsSkeleton, { description }));
  expect(readonly).not.toContain('data-slot="contextual-documents-actions"');
  const normal = renderToStaticMarkup(
    createElement(ContextualDocumentsSkeleton, {
      description,
      canUpload: true,
      canAttach: true,
      emphasizeUpload: false,
    }),
  );
  // The real toolbar's `sm` buttons, so the toolbar keeps its height and width
  // at every breakpoint when a size changes (audit:wave-2:p1-20).
  const [attach, upload, ...extra] = toolbarPlaceholderClasses(normal);
  expect(extra).toEqual([]);
  expect(attach).toEqual(expect.arrayContaining(smButton('outline')));
  expect(upload).toEqual(expect.arrayContaining(smButton('outline')));
  expect(normal).toContain('Verknüpfen</span>');
  expect(normal).toContain('Hochladen</span>');
  const emphasized = renderToStaticMarkup(
    createElement(ContextualDocumentsSkeleton, {
      description,
      canUpload: true,
    }),
  );
  const [emphasizedUpload, ...emphasizedExtra] = toolbarPlaceholderClasses(emphasized);
  expect(emphasizedExtra).toEqual([]);
  expect(emphasizedUpload).toEqual(expect.arrayContaining(smButton('default')));
  expect(emphasizedUpload).not.toContain('border');
});

test('the real document implementation delegates frame and row layout to the shared owners', () => {
  const syntax = syntaxFor('components/dokumente/contextual-documents-section.tsx');
  expect(componentUses(syntax, 'ContextualDocumentsSection', 'ContextualDocumentsFrame')).toBe(true);
  expect(componentUses(syntax, 'DocumentRow', 'ContextualDocumentRowFrame')).toBe(true);
});

test('loaded and loading upload controls consume the same emphasis default', () => {
  for (const [file, owner] of [
    ['components/dokumente/contextual-documents-section.tsx', 'ContextualDocumentsSection'],
    ['components/dokumente/contextual-documents-layout.tsx', 'ContextualDocumentsSkeleton'],
  ] as const) {
    const syntax = syntaxFor(file);
    const component = syntax.statements.find(
      (node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === owner,
    );
    const parameter = component?.parameters[0]?.name;
    if (!parameter || !ts.isObjectBindingPattern(parameter))
      throw new Error(`Missing component options: ${owner}`);
    const emphasis = parameter.elements.find((binding) => binding.name.getText(syntax) === 'emphasizeUpload');
    expect(emphasis?.initializer?.getText(syntax)).toBe('CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD');
  }
});

test('coverage and both service detail loading states compose the contextual skeleton', () => {
  for (const [file, owner] of [
    ['components/service/maintenance-coverage-documents-dialog.tsx', 'MaintenanceCoverageDocumentsDialog'],
    ['components/loading-states/equipment-detail-skeleton.tsx', 'EquipmentDetailSkeleton'],
    ['components/loading-states/service-case-detail-skeleton.tsx', 'ServiceCaseDetailSkeleton'],
  ] as const)
    expect(componentUses(syntaxFor(file), owner, 'ContextualDocumentsSkeleton')).toBe(true);
});

test('evidence loading and loaded checkbox lists consume the same container and row classes', () => {
  const syntax = syntaxFor('components/service/maintenance-due-action-dialog.tsx');
  const usages = new Map<string, number>();
  function visit(node: ts.Node): void {
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText(syntax) === 'className' &&
      node.initializer &&
      ts.isJsxExpression(node.initializer)
    ) {
      const expression = node.initializer.expression;
      if (expression && ts.isIdentifier(expression))
        usages.set(expression.text, (usages.get(expression.text) ?? 0) + 1);
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  expect(usages.get('EVIDENCE_LIST_CLASS')).toBe(2);
  expect(usages.get('EVIDENCE_ROW_CLASS')).toBe(2);
});
