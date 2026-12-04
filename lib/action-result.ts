

/**
 * The failure arm of every Server Action and reader result: a stable error
 * code, never a message. A failure that carries more than the code (a
 * warning's evaluation, partial data) intersects this type with its extra
 * fields instead of declaring its own `success: false` literal
 * (lib/conventions/action-failure-shape.test.ts).
 */
export type ActionFailure<Code extends string = string> = { success: false; error: Code };

/**
 * The result of a Server Action. `Data` names the fields a success carries
 * beside the discriminant, so a caller narrows on `success` before reading them.
 */
export type ActionResult<Data = object, Code extends string = string> =
  | ({ success: true } & Data)
  | ActionFailure<Code>;
