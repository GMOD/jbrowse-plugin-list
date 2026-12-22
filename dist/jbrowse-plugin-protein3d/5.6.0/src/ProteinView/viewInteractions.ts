import { addDisposer, isAlive } from '@jbrowse/mobx-state-tree'
import { autorun } from 'mobx'

import { clickProteinToGenome } from './proteinToGenomeMapping'
import { reportPluginFailure } from './reportPluginFailure'
import subscribeMolstarInteraction from './subscribeMolstarInteraction'

import type { ClickProteinToGenomeModel } from './proteinToGenomeMapping'
import type { MolstarLocationInfo } from './subscribeMolstarInteraction'
import type { IAnyStateTreeNode } from '@jbrowse/mobx-state-tree'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

export type StructureInteractionHost = ClickProteinToGenomeModel & {
  /** the 0-based position this interaction names on this structure, or
   * undefined when it landed on another structure or another chain */
  interactionPosition: (info: MolstarLocationInfo) => number | undefined
  setHoveredPosition: (arg?: {
    structureSeqPos?: number
    chain?: string
  }) => void
  setSelectedFeatureId: (uniqueId?: string) => void
  /** a hover or click on a chain other than the mapped one, such as a
   * heterodimer's partner, which the structure names; anything else clears */
  setPartnerHover: (info?: MolstarLocationInfo) => void
  setClickedPartner: (info?: MolstarLocationInfo) => void
}

export type ViewInteractionHost = IAnyStateTreeNode & {
  readonly molstarPluginContext: PluginContext | undefined
  readonly structures: readonly StructureInteractionHost[]
  addNotice: (notice: unknown) => void
}

function forStructure(
  structure: StructureInteractionHost,
  info?: MolstarLocationInfo,
) {
  const structureSeqPos = info && structure.interactionPosition(info)
  return structureSeqPos === undefined
    ? undefined
    : { ...info, structureSeqPos }
}

function onClick(
  view: ViewInteractionHost,
  structure: StructureInteractionHost,
  info?: MolstarLocationInfo,
) {
  const hit = forStructure(structure, info)
  structure.setSelectedFeatureId(undefined)
  structure.setClickedPartner(info)
  if (hit) {
    structure.setHoveredPosition(hit)
    clickProteinToGenome({
      model: structure,
      ranges: [{ start: hit.structureSeqPos, end: hit.structureSeqPos + 1 }],
    }).catch((e: unknown) => {
      console.error(e)
      view.addNotice(e)
    })
  } else {
    structure.setClickedStructureRanges([])
  }
}

/**
 * Subscribe a view to the Mol* plugin's click and hover, once for all its
 * structures, and resubscribe whenever the plugin changes — a remount
 * installs a fresh PluginContext. The previous subscription is torn down
 * first, and one that resolves after the context has already moved on is
 * disposed immediately rather than left dangling.
 *
 * Every event goes to every structure, since the plugin is shared, and each
 * asks `interactionPosition` whether the event was on it. A structure added
 * later hears the next event with nothing to subscribe.
 *
 * A click is one selection for the whole view, as Mol*'s own is: it selects
 * the residue it lands on and puts down every other structure's selection,
 * a declared one included. The background, another chain and another
 * structure all count as elsewhere.
 */
export function attachViewInteractions(view: ViewInteractionHost) {
  const listen = (
    kind: 'click' | 'hover',
    onUpdate: (info: MolstarLocationInfo | undefined) => void,
  ) => {
    let unsubscribe: (() => void) | undefined
    addDisposer(view, () => {
      unsubscribe?.()
    })
    addDisposer(
      view,
      autorun(() => {
        const { molstarPluginContext } = view
        unsubscribe?.()
        unsubscribe = undefined
        if (molstarPluginContext) {
          subscribeMolstarInteraction({
            plugin: molstarPluginContext,
            kind,
            onUpdate,
          }).then(
            dispose => {
              if (
                isAlive(view) &&
                view.molstarPluginContext === molstarPluginContext
              ) {
                unsubscribe = dispose
              } else {
                dispose()
              }
            },
            reportPluginFailure(view, molstarPluginContext),
          )
        }
      }),
    )
  }

  listen('click', info => {
    for (const structure of view.structures) {
      onClick(view, structure, info)
    }
  })
  listen('hover', info => {
    for (const structure of view.structures) {
      structure.setHoveredPosition(forStructure(structure, info))
      structure.setPartnerHover(info)
    }
  })
}
