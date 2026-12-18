import { isAlive } from '@jbrowse/mobx-state-tree'

import { structuresSuperposed } from './structureSuperposer'

import type { KeyedStructure, SuperpositionState } from './structureSuperposer'
import type { IAnyStateTreeNode } from '@jbrowse/mobx-state-tree'

/** A drawing the ready marker waits for, counted while it runs. */
export function countedPaint<T>(
  host: IAnyStateTreeNode & { countPaint: (delta: number) => void },
  run: () => Promise<T>,
) {
  host.countPaint(1)
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (isAlive(host)) {
        host.countPaint(-1)
      }
    })
}

// JBrowse's per-view readiness hook: while a view's `showLoading` is true the
// app-level ready marker, the capture tools and jb.waitReady all report
// "loading", so a wait lands once every structure is drawn, aligned,
// SIFTS-mapped, its color field's values placed and the cartoon painted with
// them, several loaded are superposed, and Mol* has finished the tasks and
// the renderables its toast narrates, rather than on a guessed timer. A camera
// move and a visibility change run outside any Mol* task, so a reader that
// follows one holds for a moment, as capture and jb.waitReady do. The
// view's own `protein-view-ready` test id reads the same value. A structure's
// own `loading` leaves the values out, so a selection and the camera do not
// wait on a slow AlphaMissense or track fetch; a capture does, since a cartoon
// still in Mol*'s chain colors under the right legend is not the picture. A
// minimized view never mounts its body, so its structures never load and it
// must not count; a view that errored is finished, and so is a structure that
// failed, which the superposition leaves out — settled is not the same as
// shown, so a check that a session really came up reads each structure's
// `error` alongside this.
export function showLoading(
  view: SuperpositionState & {
    minimized: boolean
    error: unknown
    paintsPending: number
    molstarBusy: boolean
    structures: (KeyedStructure & {
      loading: boolean
      variantEffectsPending: boolean
    })[]
  },
) {
  return (
    !view.minimized &&
    !view.error &&
    (view.paintsPending > 0 ||
      view.molstarBusy ||
      view.structures.some(s => s.loading || s.variantEffectsPending) ||
      !structuresSuperposed(view))
  )
}
