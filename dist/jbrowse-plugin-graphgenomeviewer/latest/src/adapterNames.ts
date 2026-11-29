// The type names these adapters had before the GFA rename, which configs and
// share links written then still carry
const CURRENT_NAMES = new Map([
  ['RgfaTabixAdapter', 'GfaTabixAdapter'],
  ['WalkTabixSyntenyAdapter', 'GfaWalksSyntenyAdapter'],
  ['WalkFormsAdapter', 'GfaWalksFormsAdapter'],
])

export function adapterTypeName<T>(type: T) {
  return typeof type === 'string' ? (CURRENT_NAMES.get(type) ?? type) : type
}
