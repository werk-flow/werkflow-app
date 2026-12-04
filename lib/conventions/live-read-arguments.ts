import ts from 'typescript';
import { liveOption, liveValueDeclaration } from './live-view-program';

/** Resolve callback parameters at their call sites using TypeScript's binding identity. */
export class LiveReadArguments {
  private sites: Map<ts.Declaration, ts.CallExpression[]> | undefined;
  constructor(
    private readonly program: ts.Program,
    private readonly checker: ts.TypeChecker,
  ) {}

  values(
    identifier: ts.Identifier,
    declaration: ts.Declaration,
    origin: ts.Node,
    seen = new Set<ts.Node>(),
  ): ts.Expression[] {
    if (seen.has(identifier)) return [];
    seen.add(identifier);
    const binding = ts.isBindingElement(declaration) ? declaration : undefined;
    const parameter = binding ? binding.parent.parent : declaration;
    if (!ts.isParameter(parameter)) return [];
    // Data parameters do not introduce a reader. Following them would mix the
    // caller's other regions into this view, for example its initial props.
    if (
      !this.checker.getNonNullableType(this.checker.getTypeAtLocation(identifier)).getCallSignatures().length
    )
      return [];
    const owner = parameter.parent;
    if (!ts.findAncestor(origin, (node) => node === owner)) return [];
    const callable = ts.isFunctionDeclaration(owner)
      ? owner
      : (ts.isArrowFunction(owner) || ts.isFunctionExpression(owner)) &&
          ts.isVariableDeclaration(owner.parent)
        ? owner.parent
        : undefined;
    if (!callable) return [];
    const index = owner.parameters.indexOf(parameter);
    const prop = binding ? (binding.propertyName ?? binding.name).getText() : undefined;
    return this.callsOf(callable).flatMap((call) => {
      const argument = call.arguments[index];
      const value = prop ? liveOption(argument, prop) : argument;
      if (!value) return [];
      const forwarded = ts.isIdentifier(value) ? liveValueDeclaration(this.checker, value) : undefined;
      if (
        ts.isIdentifier(value) &&
        forwarded &&
        (ts.isParameter(forwarded) ||
          (ts.isBindingElement(forwarded) && ts.isParameter(forwarded.parent.parent)))
      )
        return this.values(value, forwarded, value, seen);
      return [value];
    });
  }

  private callsOf(owner: ts.Declaration): ts.CallExpression[] {
    if (!this.sites) {
      this.sites = new Map();
      for (const source of this.program.getSourceFiles()) {
        source.forEachChild((node) => this.indexCalls(node));
      }
    }
    return this.sites.get(owner) ?? [];
  }

  private indexCalls(node: ts.Node): void {
    if (ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node)) {
      const owner = liveValueDeclaration(this.checker, node.expression);
      if (owner && this.sites) this.sites.set(owner, [...(this.sites.get(owner) ?? []), node]);
    }
    ts.forEachChild(node, (child) => this.indexCalls(child));
  }
}
