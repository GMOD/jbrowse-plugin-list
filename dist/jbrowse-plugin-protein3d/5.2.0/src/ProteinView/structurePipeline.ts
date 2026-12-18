import {
  isBinaryStructureUrl,
  structureFormatFromContent,
  structureFormatFromName,
} from 'p2s_mapper'

import { CRYSTALLIZATION_ADDITIVES } from './crystallizationAdditives'
import loadMolstar from './loadMolstar'
import { removeWithGhosts } from './removeStructure'
import { drawnTests, tablePredicates } from './residueFilter'
import { serialPerPlugin } from './serialPerPlugin'
import { structureRootCell } from './structureCells'

import type { StructureFilter } from './residueFilter'
import type { ResidueTable } from './residueSelection'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { BuiltInTrajectoryFormat } from 'molstar/lib/mol-plugin-state/formats/trajectory'
import type { RootStructureDefinition } from 'molstar/lib/mol-plugin-state/helpers/root-structure'
import type { PluginStateObject } from 'molstar/lib/mol-plugin-state/objects'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'
import type {
  StateBuilder,
  StateObjectCell,
  StateObjectSelector,
} from 'molstar/lib/mol-state'

type RawStructure = StateObjectSelector<
  PluginStateObject.Data.String | PluginStateObject.Data.Binary
>

// Typed as always resolving to a trajectory, but Mol* reverts a parse that
// fails and resolves with nothing
function parseTrajectory(
  plugin: PluginContext,
  raw: RawStructure,
  format: BuiltInTrajectoryFormat,
): Promise<
  StateObjectSelector<PluginStateObject.Molecule.Trajectory> | undefined
> {
  return plugin.builders.structure.parseTrajectory(raw, format)
}

// Typed as always resolving to a selector, but a commit that reverts resolves
// with nothing
function commitDownload(
  built: StateBuilder.To<
    PluginStateObject.Data.String | PluginStateObject.Data.Binary
  >,
): Promise<RawStructure | undefined> {
  return built.commit({ revertOnError: true })
}

/** Mol*'s download reverts a failed request, as it must: a failed update left
 * in the tree flags any data transaction open beside it, which then rolls
 * back. The revert takes the cell's error with it, so the parse after it said
 * only "Invalid data cell"; the error is read off the cell as it fails. */
async function download(plugin: PluginContext, url: string) {
  const molstar = await loadMolstar()
  const state = plugin.state.data
  const built = state
    .build()
    .toRoot()
    .apply(
      molstar.StateTransforms.Data.Download,
      { url, isBinary: isBinaryStructureUrl(url) },
      { state: { isGhost: true } },
    )
  const failures: string[] = []
  const watch = state.events.cell.stateUpdated.subscribe(({ ref, cell }) => {
    if (ref === built.ref && cell.status === 'error') {
      failures.push(cell.errorText?.replace(/^Error: /, '') ?? 'no data')
    }
  })
  const raw = await commitDownload(built).finally(() => {
    watch.unsubscribe()
  })
  if (!raw?.isOk) {
    throw new Error(
      `Could not download ${url}: ${failures.at(-1) ?? 'no data'}`,
    )
  }
  return raw
}

/** Download or ingest a structure and parse it into a trajectory, with the
 * format sniffed from the content or the url.
 * Needs no renderer, so a headless plugin can run it to read sequences.
 *
 * A parse that fails resolves with no trajectory, and a file read with the
 * wrong parser can yield one with no frames. Both used to reach the user as
 * `Cannot read properties of undefined` from a later call, so they are named
 * here, parser included. */
export async function parseStructureTrajectory({
  plugin,
  data,
  url,
}: {
  plugin: PluginContext
  data?: string
  url?: string
}) {
  let raw: RawStructure
  let parsedAs: BuiltInTrajectoryFormat
  if (data !== undefined) {
    parsedAs = structureFormatFromContent(data)
    raw = await plugin.builders.data.rawData(
      { data },
      { state: { isGhost: true } },
    )
  } else if (url !== undefined) {
    parsedAs = structureFormatFromName(url)
    raw = await download(plugin, url)
  } else {
    throw new Error('a structure needs either data or a url')
  }
  const trajectory = await parseTrajectory(plugin, raw, parsedAs)
  if (!trajectory?.obj?.data.frameCount) {
    // a plugin disposed mid-load fails the removal too, and the parse's own
    // error is the one to report
    await removeWithGhosts(plugin, await loadMolstar(), raw.ref).catch(() => {})
    throw new Error(
      `No model could be read from ${url ?? 'the structure data'} as ${parsedAs}`,
    )
  }
  return trajectory
}

/** The label of a polymer component narrowed to part of the structure, which
 * other drawing (the surface) finds it by in place of its static type. */
export const DRAWN_CHAINS_POLYMER = 'Polymer, drawn chains'

/** Which of a structure's residues are drawn: those every predicate of
 * `filter` passes, the ones read per residue through `residueKeys` once
 * those are known. */
export interface DrawnResidues {
  filter?: StructureFilter
  residueKeys?: ReadonlySet<number>
}

const DRAWN_KIND_TAGS = {
  polymer: 'jbrowse-drawn-polymer',
  all: 'jbrowse-drawn-all',
  ligand: 'jbrowse-drawn-ligand',
} as const

function drawnKind(cell: StateObjectCell) {
  const { type } = cell.transform.params ?? {}
  return type?.name === 'static'
    ? type.params === 'polymer'
      ? 'polymer'
      : type.params === 'all'
        ? 'all'
        : 'ligand'
    : (['polymer', 'all', 'ligand'] as const).find(kind =>
        cell.transform.tags?.includes(DRAWN_KIND_TAGS[kind]),
      )
}

function drawsPart({ filter }: DrawnResidues) {
  return !!filter?.length
}

/** The `assembly` value that builds the deposited model, every chain the file
 * holds, rather than one of the entry's biological assemblies. */
export const DEPOSITED_MODEL = 'deposited'

function rootStructure(
  assembly: string | undefined,
): RootStructureDefinition.Params | undefined {
  return assembly === undefined
    ? undefined
    : assembly === DEPOSITED_MODEL
      ? { name: 'model', params: {} }
      : { name: 'assembly', params: { id: assembly } }
}

type ModelSelector = StateObjectSelector<PluginStateObject.Molecule.Model>

interface StructureSelector {
  readonly ref: string
  readonly obj?: { data: Structure }
}

// The 'all-models' preset hands back { model, structure } through the default
// preset for a single-model trajectory, { models, structures } for an
// ensemble, and {} if the trajectory vanished.
function presetOutput(
  preset:
    | { model: ModelSelector; structure: StructureSelector }
    | { models?: ModelSelector[]; structures?: StructureSelector[] }
    | undefined,
) {
  return preset && 'structure' in preset
    ? { models: [preset.model], structures: [preset.structure] }
    : { models: preset?.models ?? [], structures: preset?.structures ?? [] }
}

/**
 * Drop the preset's water component. A crystal's ordered waters draw as a
 * cloud of dots over the cartoon and every highlight, and nothing the view
 * shows reads them.
 */
async function removeWater(
  plugin: PluginContext,
  structures: readonly StructureSelector[],
) {
  const { StateSelection, StateTransforms } = await loadMolstar()
  const update = plugin.state.data.build()
  for (const { ref } of structures) {
    for (const cell of plugin.state.data.select(
      StateSelection.Generators.byRef(ref)
        .subtree()
        .withTransformer(StateTransforms.Model.StructureComponent),
    )) {
      const { type } = cell.transform.params ?? {}
      if (type?.name === 'static' && type.params === 'water') {
        update.delete(cell.transform.ref)
      }
    }
  }
  await update.commit()
}

/**
 * Build the trajectory's models, structures and representations. One load is
 * one Mol* structure per model, so an NMR ensemble is twenty of them, and the
 * load returns every one: a color, a highlight or a superposition that
 * addresses only the first leaves the other nineteen behind. They come from
 * the preset rather than `hierarchy.current.structures`, which also holds every
 * other load's.
 *
 * A single-model file falls through to Mol*'s default preset, which takes the
 * `structure` param: absent, it builds the first assembly. An ensemble builds
 * each model whole and ignores it.
 */
async function applyStructurePreset(
  plugin: PluginContext,
  trajectory: StateObjectSelector,
  source: string,
  assembly: string | undefined,
  drawn: DrawnResidues,
) {
  const params: {
    useDefaultIfSingleModel: boolean
    structure?: RootStructureDefinition.Params
  } = { useDefaultIfSingleModel: true, structure: rootStructure(assembly) }
  return collectPreset(
    plugin,
    source,
    await plugin.builders.structure.hierarchy.applyPreset(
      trajectory,
      'all-models',
      params,
    ),
    drawn,
  )
}

/**
 * Narrow the preset's polymer and ligand components to the residues the spec
 * draws. The structure itself stays whole, so mapping, highlights and colors
 * address it as before; only what is drawn shrinks.
 *
 * A `filter` narrows the ligand component too: a bound ligand is numbered in
 * the same author series as the polymer, well above its last residue, so a
 * residue bound leaves the ligand out as well.
 *
 * Mol*'s atomic-detail preset, which it picks for a peptide, a fibril or a
 * chain with a gap for every three residues or fewer, draws one `all`
 * component, which keeps both the polymer and the ligands.
 */
async function drawOnlyPart(
  plugin: PluginContext,
  structures: readonly StructureSelector[],
  drawn: DrawnResidues,
) {
  const {
    MolScriptBuilder: MS,
    StateSelection,
    StateTransforms,
  } = await loadMolstar()
  const { chainTest, residueTest } = drawnTests(MS, drawn)
  const polymerTest = MS.core.rel.eq([MS.ammp('entityType'), 'polymer'])
  const ligandTest = MS.core.logic.and([
    MS.core.rel.neq([MS.ammp('entityType'), 'polymer']),
    MS.core.rel.neq([MS.ammp('entityType'), 'water']),
    MS.core.logic.not([
      MS.core.set.has([
        MS.set(...CRYSTALLIZATION_ADDITIVES),
        MS.ammp('label_comp_id'),
      ]),
    ]),
  ])
  const entityTest = (kind: keyof typeof DRAWN_KIND_TAGS) =>
    kind === 'polymer'
      ? polymerTest
      : kind === 'all'
        ? MS.core.logic.or([polymerTest, ligandTest])
        : ligandTest
  const update = plugin.state.data.build()
  for (const { ref } of structures) {
    for (const cell of plugin.state.data.select(
      StateSelection.Generators.byRef(ref)
        .subtree()
        .withTransformer(StateTransforms.Model.StructureComponent),
    )) {
      const kind = drawnKind(cell)
      if (kind) {
        update.to(cell).tag(DRAWN_KIND_TAGS[kind])
        update.to(cell).update(prev => ({
          ...prev,
          ...(kind === 'polymer' ? { label: DRAWN_CHAINS_POLYMER } : {}),
          type: {
            name: 'expression',
            params: MS.struct.generator.atomGroups({
              ...(chainTest ? { 'chain-test': chainTest } : {}),
              ...(residueTest ? { 'residue-test': residueTest } : {}),
              'entity-test': entityTest(kind),
            }),
          },
        }))
      }
    }
  }
  // a lone rung of a filament has no strand partners, so Mol* draws it as
  // thin coil; drawn thicker it reads at figure size
  for (const { ref } of structures) {
    for (const cell of plugin.state.data.select(
      StateSelection.Generators.byRef(ref)
        .subtree()
        .withTransformer(
          StateTransforms.Representation.StructureRepresentation3D,
        ),
    )) {
      if (cell.transform.params?.type.name === 'cartoon') {
        update.to(cell).update(prev => ({
          ...prev,
          type: {
            ...prev.type,
            params: { ...prev.type.params, sizeFactor: 0.45 },
          },
        }))
      }
    }
  }
  await update.commit()
}

// the residues each structure was last narrowed to: Mol* rebuilds a component
// whose expression is a new object, so a recolor that passes the same
// residues leaves the components as they are
const narrowedTo = new WeakMap<Structure, ReadonlySet<number>>()

function sameKeys(
  drawn: ReadonlySet<number> | undefined,
  keys: ReadonlySet<number>,
) {
  return (
    drawn !== undefined &&
    drawn.size === keys.size &&
    [...keys].every(key => drawn.has(key))
  )
}

/**
 * Narrow each structure to the residues its whole filter passes, once what
 * the predicates read per residue is known, and resolve to those residues'
 * Mol* indices by structure, which highlights and marks then keep to.
 */
export function drawOnlyTableResidues({
  plugin,
  structures,
}: {
  plugin: PluginContext
  structures: readonly {
    molstarStructure: Structure
    filter?: StructureFilter
    table: ResidueTable
  }[]
}) {
  return serialPerPlugin(plugin, async () => {
    const molstar = await loadMolstar()
    const keys = new Map<Structure, ReadonlySet<number>>()
    for (const { molstarStructure, filter, table } of structures) {
      const root = structureRootCell(plugin, molstar, molstarStructure)
      if (root) {
        const residueKeys = await molstar.residuesPassing(
          molstarStructure,
          tablePredicates(filter),
          table,
        )
        keys.set(molstarStructure, residueKeys)
        if (!sameKeys(narrowedTo.get(molstarStructure), residueKeys)) {
          await drawOnlyPart(plugin, [{ ref: root.transform.ref }], {
            filter,
            residueKeys,
          })
          narrowedTo.set(molstarStructure, residueKeys)
        }
      }
    }
    return keys
  })
}

async function collectPreset(
  plugin: PluginContext,
  source: string,
  preset: Parameters<typeof presetOutput>[0],
  drawn: DrawnResidues,
) {
  const { models, structures } = presetOutput(preset)
  await removeWater(plugin, structures)
  if (drawsPart(drawn)) {
    await drawOnlyPart(plugin, structures, drawn)
  }
  const loaded = structures.flatMap(s => (s.obj ? [s.obj.data] : []))
  if (loaded.length === 0) {
    throw new Error(
      `No structure could be built from ${source} by Mol*'s all-models preset`,
    )
  }
  return { model: models[0], structures: loaded }
}

/**
 * Load a structure from its text or its url, as the view shows one. A load
 * that fails after parsing takes its trajectory back out, or Mol* would draw a
 * structure no model of the view owns and none can remove.
 */
export function loadStructure({
  plugin,
  data,
  url,
  assembly,
  filter,
}: {
  plugin: PluginContext
  data?: string
  url?: string
  assembly?: string
} & DrawnResidues) {
  return serialPerPlugin(plugin, async () => {
    const trajectory = await parseStructureTrajectory({ plugin, data, url })
    const source = url ?? 'the structure data'
    try {
      return await applyStructurePreset(plugin, trajectory, source, assembly, {
        filter,
      })
    } catch (e) {
      // a plugin disposed mid-load fails the removal too, and the load's
      // own error is the one to report
      await removeWithGhosts(plugin, await loadMolstar(), trajectory.ref).catch(
        () => {},
      )
      throw e
    }
  })
}
