// The React Compiler's options, shared by next.config.ts and the component
// contracts' bundle (tests/ui-contracts/bundle.ts), so a contract renders what the
// app ships. Annotation mode compiles only a component or hook whose body
// declares 'use memo', as the WerkFlow KI chat's do (werk-flow/werkflow-planning#537).
// Compiling the whole app is its own measured change
// (lib/conventions/react-compiler-scope.test.ts).
export const REACT_COMPILER_OPTIONS = { compilationMode: 'annotation' } as const;
