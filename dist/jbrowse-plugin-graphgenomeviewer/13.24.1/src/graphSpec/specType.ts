import { graphSpecOf } from '@jbrowse/bandage-core/grammar/read'
import { types } from '@jbrowse/mobx-state-tree'

import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'

// A graph spec held as a model's prop, read through core's reader where the
// model's snapshot comes in (specRead), since MST swallows what a prop's own
// processor throws and names only the prop
export const GraphSpecType = types.frozen<GraphSpec>()

// A snapshot's spec read through core's reader: a key the grammar does not
// have or a value outside its table is refused with every problem named
export const specRead = <S extends { spec?: GraphSpec }>(snap: S) =>
  snap.spec === undefined ? snap : { ...snap, spec: graphSpecOf(snap.spec) }

// A model's snapshot refusing a key the model does not declare, which MST
// would drop in silence, naming each. A snapshot of another type is left
// alone, since a union of models hands each member every snapshot it holds.
export function declaredOnly<S extends object>(
  name: string,
  declared: readonly string[],
  snap: S,
) {
  const unknown =
    'type' in snap && snap.type === name
      ? Object.keys(snap).filter(key => !declared.includes(key))
      : []
  if (unknown.length > 0) {
    throw new Error(
      `${name} has no ${unknown.map(key => `"${key}"`).join(', ')}: it takes ${declared.join(', ')}`,
    )
  }
  return snap
}
