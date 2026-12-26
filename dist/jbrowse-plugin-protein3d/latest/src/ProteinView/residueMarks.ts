import { proteinColorThemeParams } from './applyColorTheme'
import { colorKeyOf, resolvedColor } from './color/resolve'
import { proteinColorThemeOf } from './color/themeNames'
import loadMolstar from './loadMolstar'
import {
  TEXT_SIZE,
  encodedColor,
  encodedThickness,
  siteTextSize,
} from './markEncoding'
import { markPlacedKey } from './placedValueRegistry'
import { filterColumns, residueKeyTest } from './residueFilter'
import { parseSite, siteExpression } from './residueSpec'
import { serialPerPlugin } from './serialPerPlugin'
import {
  RESIDUE_MARKS_TAG,
  drawnUnder,
  structureRootCell,
} from './structureCells'

import type { FieldPresets } from '../vendor/jbrowse-color/colorScale'
import type { ColorKey } from './color/resolve'
import type { ColorChannel, LookupStep } from './color/setting'
import type {
  FilterTextEncoding,
  FilterTextEncodingInput,
  MarkEncoding,
  MarkEncodingInput,
  TextEncoding,
  TextEncodingInput,
  ThicknessInput,
} from './markEncoding'
import type { FilterPredicate, StructureFilter } from './residueFilter'
import type { ResidueTable } from './residueSelection'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'
import type { Expression } from 'molstar/lib/mol-script/language/expression'
import type { StateObjectCell } from 'molstar/lib/mol-state'

export { RESIDUE_MARKS_TAG } from './structureCells'

/**
 * A site of a structure drawn on its own, whichever chain holds it: a
 * partner peptide's phenylalanine, a ligand, a pocket residue, a partner
 * protein. `site` is a residue (`B:11`), an atom of one (`A:248@NH2`), a
 * component id (`MOV`) or a whole chain (`G:*`); `structure` indexes the
 * view's structures, the first by default. `mark` is the geometry,
 * `encoding.color.value` its color, as in a mark display's `marks`, and
 * `encoding.size.value` a multiple of the geometry's own size. A `cartoon`
 * mark of a chain the structure's `chain` predicates leave out draws that
 * chain's polymer, a partner protein say, in its own color; as spheres or
 * sticks a chain site takes every residue of the chain, its glycans and
 * waters included. `encoding.color.name` names the mark's color in the
 * view's key, as "active site" for red spheres; marks with the same name share one
 * entry. markProblems checks a snapshot's marks.
 */
export interface SiteMark {
  site: string
  structure?: number
  mark?: MarkDef
  encoding?: MarkEncoding
}

/**
 * A mark on every residue its `filter` passes, read over the residue table a
 * structure's filter reads, among the residues the structure draws: on every
 * structure of the view, or on `structures[structure]`. Its color is a
 * constant or the view color's own channel over a field, `{ field, scale,
 * legend }`, which keys it in the view's legend.
 */
export interface FilterGeometryMark {
  filter: FilterPredicate[]
  structure?: number
  mark?: MarkDef
  encoding?: FilterMarkEncoding
}

export interface FilterMarkEncoding {
  color?: ColorChannel | MarkEncoding['color']
  size?: MarkEncoding['size']
}

export type GeometryMark = SiteMark | FilterGeometryMark

/** A mark that writes `encoding.text.value` beside its site, in its color on
 * a white ground, a gene's name on its chain say; `size` scales the text. */
export interface TextMark {
  site: string
  structure?: number
  mark: 'text'
  encoding: TextEncoding
}

/**
 * A text mark on every residue its `filter` passes, among the residues its
 * structure draws, as a filter mark draws: `encoding.text.field` writes the
 * value that field of the residue table or lookup column gives the residue,
 * a number other than a whole one to two significant digits (valueText), and
 * `encoding.text.value` the same text on each. Each label sits where a site
 * text mark at the residue would, in its color on a white ground, a line
 * 1.7 Å high at size 1, beside the first model of an NMR ensemble.
 */
export interface FilterTextMark {
  filter: FilterPredicate[]
  structure?: number
  mark: 'text'
  encoding: FilterTextEncoding
}

/** A mark drawn on the residues a filter passes */
export type FilterMark = FilterGeometryMark | FilterTextMark

export type MarkGeometry = 'sphere' | 'stick' | 'cartoon'

/**
 * Which atoms of each residue an atom mark (sphere, stick) draws: `all`, or
 * `sidechain`, the side chain with the CA it meets the backbone at and
 * proline's N, Mol*'s "Sidechain with Trace", so sticks over a cartoon reach
 * out of it rather than doubling its backbone.
 */
export const MARK_ATOMS = ['all', 'sidechain'] as const

export type MarkAtoms = (typeof MARK_ATOMS)[number]

/** A mark's geometry as stored: the type, or the host's mark definition
 * where it says more than the type. */
export type MarkDef =
  | MarkGeometry
  | { type: 'sphere' | 'stick'; atoms: 'sidechain' }

export type ResidueMark = GeometryMark | TextMark | FilterTextMark

/** A mark type as written: the type, or the host's mark definition
 * `{ type }`, whose bare string is the shorthand. */
export type MarkTypeInput<T extends string> = T | { type: T }

export type MarkDefInput =
  | MarkGeometry
  | { type: 'sphere' | 'stick'; atoms?: MarkAtoms }
  | { type: 'cartoon' }

export interface SiteMarkInput extends Omit<SiteMark, 'mark' | 'encoding'> {
  mark?: MarkDefInput
  encoding?: MarkEncodingInput
}

export interface FilterMarkInput extends Omit<
  FilterGeometryMark,
  'mark' | 'encoding'
> {
  mark?: MarkDefInput
  encoding?: { color?: FilterMarkEncoding['color']; size?: ThicknessInput }
}

export interface TextMarkInput extends Omit<TextMark, 'mark' | 'encoding'> {
  mark: MarkTypeInput<'text'>
  encoding: TextEncodingInput
}

export interface FilterTextMarkInput extends Omit<
  FilterTextMark,
  'mark' | 'encoding'
> {
  mark: MarkTypeInput<'text'>
  encoding: FilterTextEncodingInput
}

/** A mark as a launch or applyFigure takes it, with the 3.0 shorthands the
 * view stores in their full spelling. */
export type ResidueMarkInput =
  | SiteMarkInput
  | FilterMarkInput
  | TextMarkInput
  | FilterTextMarkInput

/** The geometry a mark draws */
export function geometryOf(mark: MarkDef | undefined) {
  return typeof mark === 'object' ? mark.type : mark
}

export function isFilterMark(mark: ResidueMark): mark is FilterMark {
  return 'filter' in mark
}

/** The lookup columns a filter mark's filter tests, its color reads or its
 * text writes, and any other name it reads that is no column, which the
 * caller looks up. */
export function markColumns(mark: FilterMark) {
  return [
    ...filterColumns(mark.filter),
    ...[colorFieldOf(mark), textFieldOf(mark)].filter(
      (field): field is string => field !== undefined,
    ),
  ]
}

function markRepresentation(mark: MarkGeometry | undefined, size: number) {
  return mark === 'stick'
    ? {
        type: 'ball-and-stick' as const,
        typeParams: { sizeFactor: 0.35 * size, sizeAspectRatio: 0.7 },
      }
    : // as thick as the cartoon drawOnlyChains gives the chains beside it
      mark === 'cartoon'
      ? { type: 'cartoon' as const, typeParams: { sizeFactor: 0.45 * size } }
      : { type: 'spacefill' as const, typeParams: { sizeFactor: size } }
}
export const DEFAULT_MARK_COLOR = '#f28e2b'

// the white ground a text mark is written on, the same at a site and on each
// residue a filter passes
const TEXT_LOOK = {
  borderWidth: 0,
  offsetZ: 4,
  background: true,
  backgroundOpacity: 0.85,
  backgroundMargin: 0.2,
}

/** What a filter mark reads on one structure: its residue table once every
 * field the mark and the structure's filter read is known, or why a field of
 * the mark's cannot be read. */
export interface MarkTable {
  pending: boolean
  table?: ResidueTable
  failure?: string
  /** why the column the mark's color reads cannot be read, which draws the
   * mark in the no-value grey */
  colorFailure?: string
  /** the columns its filter tests that are empty as a matter of course, so
   * drawing nothing for want of them alone is no news */
  quietFields?: readonly string[]
}

/** A view structure as its marks read it: its Mol* structures, one per model
 * of an NMR ensemble, what it draws, and each filter mark's table on it, by
 * the mark's index, absent for a mark that does not draw on it. */
export interface MarkedStructure {
  molstarStructures: readonly Structure[]
  filter?: StructureFilter
  /** false for one hidden, whose site text is not written: Mol* draws it off
   * the structure, where hiding the structure would not reach it */
  show: boolean
  tables?: readonly (MarkTable | undefined)[]
}

/** The key of a filter mark colored by a field. */
export interface MarkColorKey {
  index: number
  key: ColorKey
}

/** What a filter mark's color resolves through: the view's lookups and its
 * fields' presets, as the view color's does. */
export interface MarkColorContext {
  transform: readonly LookupStep[]
  presets: FieldPresets
}

/** A site mark whose site selects nothing in its loaded structure, by the
 * index it has among the view's marks. */
export interface UnmatchedMark {
  index: number
  site: string
  structure?: number
}

/**
 * One line for each site mark whose site selects nothing in its loaded
 * structure, naming the mark by its index and the structure as
 * `structures[i]` in a view of `structureCount` > 1.
 */
export function unmatchedMarkNotices(
  unmatched: readonly UnmatchedMark[],
  structureCount: number,
) {
  return unmatched.map(
    ({ index, site, structure = 0 }) =>
      `marks[${index}] at ${site} is not in ${onWhich(structure, structureCount)}`,
  )
}

function onWhich(j: number, structureCount: number) {
  return structureCount > 1 ? `structures[${j}]` : 'the structure'
}

/** Whether a filter mark draws on `structures[j]`: every structure of the
 * view, unless it names one. */
export function drawsOn(mark: FilterMark, j: number) {
  return mark.structure === undefined || mark.structure === j
}

/** The field a filter mark's color reads, undefined for a constant. */
export function colorFieldOf(mark: FilterMark) {
  const channel = mark.encoding?.color
  return channel && 'field' in channel ? channel.field : undefined
}

/** The field a filter text mark writes, undefined for a constant text or
 * any other mark. */
export function textFieldOf(mark: FilterMark) {
  const text = mark.mark === 'text' ? mark.encoding.text : undefined
  return text && 'field' in text ? text.field : undefined
}

function fieldColorOf(mark: FilterGeometryMark) {
  const channel = mark.encoding?.color
  const field = colorFieldOf(mark)
  return channel && 'field' in channel && field !== undefined
    ? { channel, field }
    : undefined
}

let revision = 0

interface Marked {
  root: StateObjectCell
  structure: Structure
  keys: ReadonlySet<number>
  table: ResidueTable
}

/**
 * Draws `marks` in place of the ones drawn before. Resolves to the site marks
 * whose site selects nothing in a structure that has loaded, the figure
 * notices of the filter marks, and the keys of those colored by a field.
 * Each entry of `structures` holds a view structure's Mol* structures, one per
 * model of an NMR ensemble: a mark draws on every model, its text beside the
 * first. A filter mark draws once its table on a structure is known, on the
 * residues the structure's filter and its own both pass; a filter text mark
 * writes on each of them that has a text, as one representation.
 */
export function syncResidueMarks({
  plugin,
  structures,
  marks,
  color = { transform: [], presets: {} },
  labels = true,
}: {
  plugin: PluginContext
  structures: readonly MarkedStructure[]
  marks: readonly ResidueMark[]
  color?: MarkColorContext
  /** the text of each text mark; Node has no canvas to draw it in tests */
  labels?: boolean
}) {
  return serialPerPlugin(plugin, async () => {
    const molstar = await loadMolstar()
    const {
      Color,
      Loci,
      MolScriptBuilder: MS,
      Script,
      StateSelection,
      StructureSelection,
      StateTransforms,
      ProteinBackboneAtoms,
      createStructureColorThemeParams,
      createStructureRepresentationParams,
      registerPlacedValues,
      registerResidueText,
      residueColorValues,
      residueTexts,
      residuesPassing,
      ResidueTextRepresentationProvider,
    } = molstar
    revision++
    registerResidueText(plugin)
    const emptiedByQuietColumns = async (
      molstarStructures: readonly Structure[],
      filter: readonly FilterPredicate[],
      { quietFields = [], table }: MarkTable,
    ) => {
      const rest = filter.filter(p => !quietFields.includes(p.field))
      return table && rest.length < filter.length
        ? (
            await Promise.all(
              molstarStructures.map(s => residuesPassing(s, rest, table)),
            )
          ).some(passing => passing.size > 0)
        : false
    }
    const atom = (name: string) =>
      MS.core.rel.eq([MS.ammp('label_atom_id'), name])
    const sidechain = MS.core.logic.or([
      MS.core.logic.not([
        MS.core.set.has([
          MS.set(...ProteinBackboneAtoms),
          MS.ammp('label_atom_id'),
        ]),
      ]),
      atom('CA'),
      MS.core.logic.and([
        MS.core.rel.eq([MS.ammp('auth_comp_id'), 'PRO']),
        atom('N'),
      ]),
    ])
    const atomsOf = (mark: GeometryMark) =>
      typeof mark.mark === 'object' ? { 'atom-test': sidechain } : {}
    const update = plugin.state.data.build()
    for (const cell of plugin.state.data.select(
      StateSelection.Generators.root.subtree().withTag(RESIDUE_MARKS_TAG),
    )) {
      update.delete(cell.transform.ref)
    }
    const unmatched: UnmatchedMark[] = []
    const notices: string[] = []
    const keys: MarkColorKey[] = []
    const drawMark = (
      mark: GeometryMark,
      root: StateObjectCell,
      structure: Structure,
      component: { expression: Expression; label: string },
      theme?: ReturnType<typeof createStructureColorThemeParams>,
    ) => {
      const shape = markRepresentation(
        geometryOf(mark.mark),
        encodedThickness(mark.encoding?.size),
      )
      const params = createStructureRepresentationParams(plugin, structure, {
        ...shape,
        color: 'uniform',
        colorParams: {
          value: Color.fromHexStyle(
            encodedColor(mark.encoding, DEFAULT_MARK_COLOR),
          ),
        },
      })
      update
        .to(root)
        .apply(
          StateTransforms.Model.StructureComponent,
          {
            type: { name: 'expression', params: component.expression },
            nullIfEmpty: true,
            label: component.label,
          },
          drawnUnder(root, RESIDUE_MARKS_TAG),
        )
        .apply(
          StateTransforms.Representation.StructureRepresentation3D,
          theme ? { ...params, colorTheme: theme } : params,
          drawnUnder(root, RESIDUE_MARKS_TAG),
        )
    }
    // a filter text mark's text on each residue it passes that has one, a
    // structure's all in one representation
    const writeTexts = async (
      index: number,
      mark: FilterTextMark,
      marked: readonly Marked[],
    ) => {
      const channel = mark.encoding.text
      let written = 0
      for (const { root, structure, keys: passing, table } of marked) {
        const texts =
          'field' in channel
            ? await residueTexts(structure, passing, channel.field, table)
            : [...passing].map((key): [number, string] => [key, channel.value])
        written += texts.length
        if (texts.length > 0) {
          const component = update.to(root).apply(
            StateTransforms.Model.StructureComponent,
            {
              type: {
                name: 'expression',
                params: MS.struct.generator.atomGroups({
                  'residue-test': residueKeyTest(
                    MS,
                    new Set(texts.map(([key]) => key)),
                  ),
                }),
              },
              nullIfEmpty: true,
              label: `marks[${index}]`,
            },
            drawnUnder(root, RESIDUE_MARKS_TAG),
          )
          if (labels) {
            component.apply(
              StateTransforms.Representation.StructureRepresentation3D,
              createStructureRepresentationParams(plugin, structure, {
                type: ResidueTextRepresentationProvider,
                typeParams: {
                  texts,
                  ...TEXT_LOOK,
                  backgroundColor: Color.fromHexStyle('#ffffff'),
                },
                colorParams: {
                  value: Color.fromHexStyle(
                    encodedColor(mark.encoding, DEFAULT_MARK_COLOR),
                  ),
                },
                sizeParams: {
                  value: TEXT_SIZE * encodedThickness(mark.encoding.size),
                },
              }),
              drawnUnder(root, RESIDUE_MARKS_TAG),
            )
          }
        }
      }
      if (marked.length > 0 && written === 0 && 'field' in channel) {
        notices.push(
          `marks[${index}] writes no text: no residue its filter passes has a value of ${channel.field}`,
        )
      }
    }
    for (const [index, mark] of marks.entries()) {
      if (isFilterMark(mark)) {
        const marked: Marked[] = []
        let ready = false
        let loud = false
        for (const [
          j,
          { molstarStructures, filter, tables },
        ] of structures.entries()) {
          const read = tables?.[index]
          const loaded = drawsOn(mark, j) && molstarStructures.length > 0
          if (loaded && read?.failure !== undefined) {
            notices.push(
              `marks[${index}] draws nothing on ${onWhich(j, structures.length)}: ${read.failure}`,
            )
          } else if (loaded && read?.table) {
            ready = true
            const drawn = marked.length
            const predicates = [...(filter ?? []), ...mark.filter]
            if (read.colorFailure !== undefined) {
              notices.push(
                `marks[${index}] colors by ${String(colorFieldOf(mark))}, which draws ${read.table.placed[colorFieldOf(mark) ?? ''] ? 'its no-value color' : 'grey'} on ${onWhich(j, structures.length)}: ${read.colorFailure}`,
              )
            }
            // text beside the first model of an ensemble, as a site's
            for (const structure of mark.mark === 'text'
              ? molstarStructures.slice(0, 1)
              : molstarStructures) {
              const root = structureRootCell(plugin, molstar, structure)
              const passing = root
                ? await residuesPassing(structure, predicates, read.table)
                : new Set<number>()
              if (root && passing.size > 0) {
                marked.push({
                  root,
                  structure,
                  keys: passing,
                  table: read.table,
                })
              }
            }
            loud ||=
              marked.length === drawn &&
              !(await emptiedByQuietColumns(
                molstarStructures,
                predicates,
                read,
              ))
          }
        }
        if (ready && loud && marked.length === 0) {
          notices.push(
            `marks[${index}]'s filter passes no residue ${structures.length > 1 ? 'the structures draw' : 'the structure draws'}`,
          )
        }
        if (mark.mark === 'text') {
          await writeTexts(index, mark, marked)
          continue
        }
        const colored = fieldColorOf(mark)
        const values = colored
          ? await Promise.all(
              marked.map(m =>
                residueColorValues(m.structure, m.keys, colored.field, m.table),
              ),
            )
          : []
        const resolved = colored
          ? resolvedColor(
              {
                encoding: { color: colored.channel },
                transform: color.transform,
              },
              color.presets,
              {
                observed: [...new Set(values.flatMap(v => v.observed))],
                numbers: values.flatMap(v => v.numbers),
              },
            )
          : undefined
        if (resolved?.kind === 'field' && marked.length > 0) {
          keys.push({
            index,
            key: colorKeyOf(resolved, { noValue: values.some(v => v.missing) }),
          })
        }
        for (const { root, structure, keys: passing, table } of marked) {
          const field = resolved?.kind === 'field' ? resolved.field : undefined
          registerPlacedValues(
            markPlacedKey(index),
            structure,
            field === undefined ? undefined : table.placed[field],
          )
          drawMark(
            mark,
            root,
            structure,
            {
              expression: MS.struct.generator.atomGroups({
                'residue-test': residueKeyTest(MS, passing),
                ...atomsOf(mark),
              }),
              label: `marks[${index}]`,
            },
            resolved && field !== undefined
              ? createStructureColorThemeParams(
                  plugin,
                  structure,
                  markRepresentation(geometryOf(mark.mark), 1).type,
                  proteinColorThemeOf(field),
                  proteinColorThemeParams(resolved, {
                    revision,
                    entityId: table.entityId,
                    placed: markPlacedKey(index),
                    confidence: table.confidence ? 'yes' : 'no',
                    structureId: table.structureId,
                  }),
                )
              : undefined,
          )
        }
      } else {
        // Marks stay on the view with a `structure` index, not under
        // `structures[i]`, so a one-structure figure writes no index at all.
        const models = structures[mark.structure ?? 0]?.molstarStructures ?? []
        const site = parseSite(mark.site)
        const first = models[0]
        if (first && site) {
          if (
            StructureSelection.isEmpty(
              Script.getStructureSelection(siteExpression(MS, site), first),
            )
          ) {
            unmatched.push({
              index,
              site: mark.site,
              structure: mark.structure,
            })
          } else if (mark.mark !== 'text') {
            for (const structure of models) {
              const root = structureRootCell(plugin, molstar, structure)
              if (root) {
                drawMark(mark, root, structure, {
                  expression:
                    typeof mark.mark === 'object'
                      ? MS.struct.modifier.intersectBy({
                          0: siteExpression(MS, site),
                          by: MS.struct.generator.atomGroups(atomsOf(mark)),
                        })
                      : siteExpression(MS, site),
                  label: mark.site,
                })
              }
            }
          }
        }
      }
    }
    await update.commit()
    const texts = marks.filter(
      (mark): mark is TextMark => !isFilterMark(mark) && mark.mark === 'text',
    )
    for (const mark of labels ? texts : []) {
      const marked = structures[mark.structure ?? 0]
      const structure = marked?.molstarStructures[0]
      const site = parseSite(mark.site)
      if (structure && marked.show && site) {
        const loci = StructureSelection.toLociWithSourceUnits(
          Script.getStructureSelection(siteExpression(MS, site), structure),
        )
        await plugin.managers.structure.measurement.addLabel(loci, {
          selectionTags: [RESIDUE_MARKS_TAG],
          reprTags: [RESIDUE_MARKS_TAG],
          labelParams: {
            customText: mark.encoding.text.value,
            textColor: Color.fromHexStyle(
              encodedColor(mark.encoding, DEFAULT_MARK_COLOR),
            ),
            textSize:
              siteTextSize(Loci.getBoundingSphere(loci)?.radius ?? 0) *
              encodedThickness(mark.encoding.size),
            ...TEXT_LOOK,
            backgroundColor: Color.fromHexStyle('#ffffff'),
          },
        })
      }
    }
    return { unmatched, notices, keys }
  })
}
