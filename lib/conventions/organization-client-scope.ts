import ts from 'typescript';

import { parseProductSource } from './product-sources';

/** Checks the shared boundary for the convention test and historical-offence probes. */
export function organizationScopeViolations(text: string): string[] {
  const source = parseProductSource('app/(app)/layout.tsx', text);
  const providers: ts.JsxElement[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'OrganizationProvider')
      providers.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const [provider] = providers;
  if (!provider || providers.length !== 1) return ['Keep one OrganizationProvider in the app layout.'];
  const children = provider.children.filter((child) => {
    if (ts.isJsxText(child)) return child.text.trim().length > 0;
    return !ts.isJsxExpression(child) || child.expression !== undefined;
  });
  const [scope] = children;
  if (
    children.length !== 1 ||
    !scope ||
    !ts.isJsxElement(scope) ||
    scope.openingElement.tagName.getText(source) !== 'OrganizationClientScope'
  )
    return [
      'Wrap the entire OrganizationProvider subtree, including shell providers, in OrganizationClientScope. See docs/technical/realtime-and-caching.md#organization-switch-confirmation.',
    ];
  const organization = scope.openingElement.attributes.properties.find(
    (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'organizationId',
  );
  if (
    !organization ||
    !ts.isJsxAttribute(organization) ||
    !organization.initializer ||
    !ts.isJsxExpression(organization.initializer) ||
    !organization.initializer.expression ||
    !ts.isIdentifier(organization.initializer.expression) ||
    organization.initializer.expression.text !== 'activeOrgId'
  )
    return ['Key OrganizationClientScope by the server-resolved activeOrgId, never a client selection.'];
  return [];
}
