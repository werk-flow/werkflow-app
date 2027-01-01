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

test('a bare group keeps its focusable record heading while loading and loaded', () => {
  const resolved = renderToStaticMarkup(
    createElement(ContextualDocumentsFrame, { title: 'Dokumente', bare: true }),
  );
  const loading = renderToStaticMarkup(createElement(ContextualDocumentsSkeleton, { bare: true }));
  for (const markup of [resolved, loading]) {
    expect(markup).toContain('data-pattern-region="heading"');
    expect(markup).toMatch(/<h2[^>]*data-focus-key/);
  }
});

test('the real document implementation delegates frame and row layout to the shared owners', () => {
  const syntax = syntaxFor('components/dokumente/contextual-documents-section.tsx');
  expect(componentUses(syntax, 'ContextualDocumentsSection', 'ContextualDocumentsFrame')).toBe(true);
  expect(componentUses(syntax, 'DocumentRow', 'ContextualDocumentRowFrame')).toBe(true);
});

test('coverage and both service detail loading states compose the contextual skeleton', () => {
  for (const [file, owner] of [
    ['components/service/maintenance-coverage-documents-dialog.tsx', 'MaintenanceCoverageDocumentsDialog'],
    ['components/loading-states/equipment-detail-skeleton.tsx', 'EquipmentDetailSkeleton'],
    ['components/loading-states/service-case-detail-skeleton.tsx', 'ServiceCaseDetailSkeleton'],
  ] as const)
    expect(componentUses(syntaxFor(file), owner, 'ContextualDocumentsSkeleton')).toBe(true);
});
