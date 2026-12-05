import { liftedLegend } from './color/liftColor'
import { isProteinField } from './color/presets'
import { settingRefusals } from './color/setting'
import { equalAndOneOfLines, liftedPredicates } from './fieldPredicates'
import {
  MAX_THICKNESS,
  encodedColor,
  isMarkColor,
  isThickness,
} from './markEncoding'
import {
  drawsChain,
  filterProblems,
  narrowsWithinChains,
  passesNoValueLines,
} from './residueFilter'
import { DEFAULT_MARK_COLOR, MARK_ATOMS } from './residueMarks'
import { parseSite } from './residueSpec'
import { storedFigureOf } from './storedFigure'

import type { FilterPredicate } from './residueFilter'

const MARK_TYPES = ['sphere', 'stick', 'cartoon', 'text']

const ATOM_MARK_TYPES = ['sphere', 'stick']

// the plural names 2.x wrote, which every input lifts
const SINGULAR_MARKS: Readonly<Record<string, string>> = {
  spheres: 'sphere',
  sticks: 'stick',
}

const TEXT_EXAMPLE =
  "{ site: 'A:*', mark: 'text', encoding: { text: { value: 'VHL' } } }"

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function shown(value: unknown) {
  return typeof value === 'number' || value === undefined
    ? String(value)
    : JSON.stringify(value)
}

/** A mark written as the host's mark definition, `{ type }`, or `{ type,
 * atoms: 'all' }` on a sphere or stick, as the type its bare string is
 * shorthand for. One with another member stays, for the check to read or
 * refuse by name. */
function withMarkType(entry: Record<string, unknown>) {
  const { mark } = entry
  const { type, atoms, ...rest } = isRecord(mark) ? mark : {}
  return isRecord(mark) &&
    typeof type === 'string' &&
    (atoms === undefined ||
      (atoms === 'all' && ATOM_MARK_TYPES.includes(type))) &&
    Object.keys(rest).length === 0
    ? { ...entry, mark: type }
    : entry
}

/** The geometry a mark names, written bare or as the host's definition. */
function markTypeName(mark: unknown) {
  return isRecord(mark) ? mark.type : mark
}

function atomsProblems(where: string, type: unknown, atoms: unknown) {
  return atoms === undefined
    ? []
    : typeof type === 'string' && !ATOM_MARK_TYPES.includes(type)
      ? [
          `${where}.mark.atoms is refused on a ${type} mark: atoms picks what a sphere or stick mark draws of each residue`,
        ]
      : !MARK_ATOMS.some(a => a === atoms)
        ? [
            `${where}.mark.atoms is one of ${MARK_ATOMS.join(', ')}, not ${shown(atoms)}`,
          ]
        : []
}

function markTypeProblems(where: string, mark: Record<string, unknown>) {
  const type = mark.mark
  return isRecord(type)
    ? [
        ...unreadMembers(
          type,
          ['type', 'atoms'],
          `${where}.mark`,
          'a member of a mark, which takes type and atoms',
        ),
        ...(typeof type.type === 'string' && MARK_TYPES.includes(type.type)
          ? atomsProblems(where, type.type, type.atoms)
          : [
              `${where}.mark.type is one of ${MARK_TYPES.join(', ')}, not ${shown(type.type)}`,
            ]),
      ]
    : type === 'none'
      ? liftedLabel(mark)
        ? []
        : [
            `${where}.mark is one of ${MARK_TYPES.join(', ')}, not "none": a mark that writes text alone is ${TEXT_EXAMPLE}, and a none mark with no label drew nothing`,
          ]
      : type !== undefined && !MARK_TYPES.some(t => t === type)
        ? [
            `${where}.mark is one of ${MARK_TYPES.join(', ')}, not ${JSON.stringify(type)}`,
          ]
        : []
}

function thicknessProblems(
  where: string,
  name: 'size' | 'strokeWidth',
  channel: unknown,
) {
  const path = `${where}.encoding.${name}`
  return !isRecord(channel)
    ? [
        `${path} is a number such as 0.5, or { value: 0.5 }, not ${shown(channel)}`,
      ]
    : [
        ...unreadMembers(
          channel,
          ['value'],
          path,
          `a member of a ${name}, which takes a value`,
        ),
        ...(isThickness(channel.value)
          ? []
          : [
              `${path}.value is a number above 0 and at most ${MAX_THICKNESS}, a multiple of the default thickness, not ${shown(channel.value)}`,
            ]),
      ]
}

// a mark's constant color names its key entry with `name`, parallel to a
// scale's `names`; a distance's has no key
function colorProblems(where: string, color: unknown, keyed: boolean) {
  const path = `${where}.encoding.color`
  const { legend, ...members } = isRecord(color) ? color : {}
  return !isRecord(color)
    ? [`${path} is an object such as { value: '#2e9e6b' }`]
    : [
        ...unreadMembers(
          keyed ? members : color,
          keyed ? ['value', 'name'] : ['value'],
          path,
          keyed
            ? 'a member of a constant color, which takes a value and a name'
            : 'a member of a constant color, which takes a value',
        ),
        ...(keyed && legend !== undefined
          ? [
              `${path}.legend is refused beside a value: a constant color's key entry is its name, such as { value: '#d62728', name: 'active site' }`,
            ]
          : []),
        ...(isMarkColor(color.value)
          ? []
          : [`${path}.value is a CSS color, not ${shown(color.value)}`]),
        ...(!keyed ||
        color.name === undefined ||
        (typeof color.name === 'string' && color.name.trim() !== '')
          ? []
          : [`${path}.name is the text for the key, not ${shown(color.name)}`]),
      ]
}

/**
 * A filter mark's color: a constant, or the view color's own channel over a
 * field of the residue table or a lookup column, checked as the view's color
 * is. A site mark draws one color.
 */
function fieldColorProblems(
  where: string,
  color: Record<string, unknown>,
  filtered: boolean,
  columns: readonly string[] | undefined,
) {
  const { field, name, ...channel } = color
  return !filtered
    ? [
        `${where}.encoding.color.field is refused: a site mark draws one color, { value }; a mark with a filter colors by a field`,
      ]
    : [
        ...(name === undefined
          ? []
          : [
              `${where}.encoding.color.name is refused beside a field: a field color's key is its legend, such as { field, legend: { title } }`,
            ]),
        ...settingRefusals({ encoding: { color: { ...channel, field } } }).map(
          problem => `${where}.${problem}`,
        ),
        ...(typeof field !== 'string' ||
        isProteinField(field) ||
        columns === undefined ||
        columns.includes(field)
          ? []
          : [
              `${where}.encoding.color.field is a field of the view or a lookup column${columns.length > 0 ? ` (${columns.join(', ')})` : ''}, not ${JSON.stringify(field)}`,
            ]),
      ]
}

function channelProblems(
  where: string,
  encoding: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
  reading: { filtered: boolean; columns?: readonly string[] } = {
    filtered: false,
  },
) {
  const { color } = encoding
  return [
    ...unreadMembers(
      encoding,
      ['color', thickness],
      `${where}.encoding`,
      `a channel of a ${thickness === 'size' ? 'mark' : 'distance'}, which reads color and ${thickness}`,
    ),
    ...(color === undefined
      ? []
      : thickness === 'size' && isRecord(color) && color.field !== undefined
        ? fieldColorProblems(where, color, reading.filtered, reading.columns)
        : colorProblems(where, color, thickness === 'size')),
    ...(encoding[thickness] === undefined
      ? []
      : thicknessProblems(where, thickness, valueChannel(encoding[thickness]))),
  ]
}

function encodingProblems(
  where: string,
  entry: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
  columns?: readonly string[],
) {
  const { text, ...channels } = isRecord(entry.encoding) ? entry.encoding : {}
  const writes = markTypeName(entry.mark) === 'text'
  return [
    ...('color' in entry
      ? [`${where}.color is now encoding: { color: { value: '#2e9e6b' } }`]
      : []),
    ...(entry.encoding === undefined || isRecord(entry.encoding)
      ? []
      : [
          `${where}.encoding is an object such as { color: { value: '#2e9e6b' } }`,
        ]),
    ...(thickness === 'size' && writes
      ? textProblems(where, text)
      : thickness === 'size' && text !== undefined
        ? [
            `${where}.encoding.text is refused: a ${String(markTypeName(entry.mark) ?? 'sphere')} mark writes no text; add a text mark at the same site, such as ${TEXT_EXAMPLE}`,
          ]
        : []),
    ...channelProblems(
      where,
      thickness === 'size' || text === undefined
        ? channels
        : { ...channels, text },
      thickness,
      { filtered: entry.filter !== undefined, columns },
    ),
  ]
}

function textProblems(where: string, text: unknown) {
  const path = `${where}.encoding.text`
  return text === undefined
    ? [
        `${where} is a text mark with no encoding.text: write its text as ${TEXT_EXAMPLE}`,
      ]
    : !isRecord(text)
      ? [`${path} is an object such as { value: 'VHL' }`]
      : [
          ...unreadMembers(
            text,
            ['value'],
            path,
            'a member of a text, which takes a value',
          ),
          ...(typeof text.value === 'string' && text.value.trim() !== ''
            ? []
            : [`${path}.value is the text to write, not ${shown(text.value)}`]),
        ]
}

function siteProblems(where: string, key: string, site: unknown) {
  return typeof site === 'string' && parseSite(site)
    ? []
    : [
        `${where}.${key} is a site such as A:248, A:248@NH2, MOV or G:*, not ${String(site)}`,
      ]
}

function structureProblems(where: string, structure: unknown, count: number) {
  return structure === undefined ||
    (typeof structure === 'number' &&
      Number.isInteger(structure) &&
      structure >= 0 &&
      structure < count)
    ? []
    : [
        `${where}.structure is the index of one of the view's ${count} structures, not ${JSON.stringify(structure)}`,
      ]
}

/** What a structure draws, as the checks read it. */
interface DrawnBy {
  filter?: readonly FilterPredicate[]
}

/** Whether a structure draws `chain` whole, which a cartoon of the chain
 * would only cover: its filter tests nothing but chains, and passes this one. */
function drawsWhole(structure: DrawnBy | undefined, chain: string) {
  return (
    structure !== undefined &&
    !narrowsWithinChains(structure.filter) &&
    drawsChain(structure.filter)(chain)
  )
}

/**
 * How a check reads the marks: `freshlyWritten`, false only where a saved
 * session or `setColor` reads the view's marks again, refuses what a saved
 * session draws as 2.x did: a cartoon over a chain the structure already
 * draws whole, an `encoding.color.name` naming two colors, and a filter
 * predicate's `equal` beside `oneOf`. `columns` and
 * `valued` are the view's lookup columns a mark's filter reads, unknown before
 * the view lifts its color, when a name that is no field of the view reads as
 * a column.
 * `drops`
 * names the entries a saved session or a launch leaves out, which are checked
 * for nothing, so every problem names a mark by the index it was written at.
 */
export interface MarkReading {
  freshlyWritten?: boolean
  columns?: readonly string[]
  valued?: Readonly<Record<string, string>>
  drops?: (entry: unknown) => boolean
}

const CARTOON_OFF_CHAIN =
  "a cartoon mark draws a whole chain, a site such as G:*, beside the structure's own cartoon, and over the residues the structure draws it doubles that cartoon; mark residues with a sphere or stick mark"

/** A cartoon mark at a residue, a component or a filter's residues, all of
 * them residues the structure's own cartoon draws. */
function cartoonOffChain(entry: unknown) {
  const { mark, site, filter } = isRecord(entry) ? entry : {}
  const placed = typeof site === 'string' ? parseSite(site) : undefined
  return (
    markTypeName(mark) === 'cartoon' &&
    (filter !== undefined || (placed !== undefined && placed.kind !== 'chain'))
  )
}

const FILTER_EXAMPLE = "{ mark: 'stick', filter: [{ field: 'plddt', lt: 50 }] }"

function placementProblems(
  where: string,
  mark: Record<string, unknown>,
  { columns, valued = {}, freshlyWritten = true }: MarkReading,
) {
  return [
    ...filterPlacementProblems(where, mark, { columns, valued }),
    ...(freshlyWritten
      ? [
          ...equalAndOneOfLines(mark.filter, `${where}.filter`),
          ...passesNoValueLines(mark.filter, `${where}.filter`),
        ]
      : []),
  ]
}

function filterPlacementProblems(
  where: string,
  mark: Record<string, unknown>,
  { columns, valued = {} }: MarkReading,
) {
  return mark.site === undefined && mark.filter === undefined
    ? [
        `${where} names no site or filter: a mark draws at a site such as { site: 'A:248' }, or on the residues a filter passes, such as ${FILTER_EXAMPLE}`,
      ]
    : mark.filter === undefined
      ? siteProblems(where, 'site', mark.site)
      : mark.site !== undefined
        ? [
            `${where} names both a site and a filter: a mark draws at a site, or on the residues a filter passes, not both`,
          ]
        : mark.mark === 'text'
          ? [
              `${where} is a text mark with a filter: text on each residue a filter passes needs encoding.text.field, which the view does not read yet; write a text mark at each site`,
            ]
          : filterProblems(mark.filter, `${where}.filter`, columns, valued)
}

/**
 * Why `marks` would draw something other than what it says: no site or
 * filter, or both, a site, filter or mark type that does not parse, a
 * structure index the view does not have, an encoding channel it does not
 * read, a color that is not a CSS color or, on a filter mark, a color channel
 * that does not read, a size not above 0 and at most 10, or a cartoon over a
 * chain the structure already draws whole. `structures` are the view's, whose
 * `filter` says what is drawn.
 */
export function markProblems(
  marks: unknown,
  structures: readonly DrawnBy[],
  reading: MarkReading = {},
): string[] {
  const { freshlyWritten = true } = reading
  if (marks === undefined) {
    return []
  }
  if (!Array.isArray(marks)) {
    return ['marks is a list']
  }
  const entryProblems = (written: unknown, i: number): string[] => {
    const where = `marks[${i}]`
    if (!isRecord(written)) {
      return [`${where} is an object such as { site: 'A:12', mark: 'sphere' }`]
    }
    const mark = withMarkType(written)
    const site =
      typeof mark.site === 'string' ? parseSite(mark.site) : undefined
    const structure =
      structures[typeof mark.structure === 'number' ? mark.structure : 0]
    const fieldColored =
      isRecord(mark.encoding) &&
      isRecord(mark.encoding.color) &&
      mark.encoding.color.field !== undefined
    return [
      ...placementProblems(where, mark, reading),
      ...structureProblems(where, mark.structure, structures.length),
      ...markTypeProblems(where, mark),
      ...(mark.label === undefined || liftedLabel(mark)
        ? []
        : mark.filter !== undefined
          ? [
              `${where}.label is refused on a mark with a filter: text on each residue a filter passes needs encoding.text.field, which the view does not read yet`,
            ]
          : [
              `${where}.label is now a text mark at the same site, such as ${TEXT_EXAMPLE}, not ${JSON.stringify(mark.label)}`,
            ]),
      ...(mark.legend === undefined
        ? []
        : fieldColored
          ? [
              `${where}.legend is refused beside a color field, whose key encoding.color.legend titles`,
            ]
          : [
              `${where}.legend is now encoding.color.name, the text for the key, such as { value: '#d62728', name: 'active site' }, not ${JSON.stringify(mark.legend)}`,
            ]),
      ...encodingProblems(where, mark, 'size', reading.columns),
      ...(cartoonOffChain(mark)
        ? [`${where} is refused: ${CARTOON_OFF_CHAIN}`]
        : []),
      ...(freshlyWritten &&
      mark.filter === undefined &&
      mark.mark === 'cartoon' &&
      site?.kind === 'chain' &&
      drawsWhole(structure, site.chain)
        ? [
            `${where} draws chain ${site.chain} as a cartoon over the one the structure draws; leave ${site.chain} out of the structure's chain predicate, such as { field: 'chain', oneOf: ['A'] }`,
          ]
        : []),
    ]
  }
  return marks.flatMap((mark, i) =>
    reading.drops?.(mark) ? [] : entryProblems(mark, i),
  )
}

/**
 * The same check for `distances`: two sites, a structure the view has and a
 * constant encoding, whose `strokeWidth` is checked as a mark's `size` is.
 */
export function distanceProblems(
  distances: unknown,
  structures: readonly DrawnBy[],
  drops?: (entry: unknown) => boolean,
): string[] {
  if (distances === undefined) {
    return []
  }
  if (!Array.isArray(distances)) {
    return ['distances is a list']
  }
  return distances.flatMap((d, i) => {
    const where = `distances[${i}]`
    return drops?.(d)
      ? []
      : isRecord(d)
        ? [
            ...siteProblems(where, 'a', d.a),
            ...siteProblems(where, 'b', d.b),
            ...structureProblems(where, d.structure, structures.length),
            ...encodingProblems(where, d, 'strokeWidth'),
          ]
        : [`${where} is an object such as { a: 'A:46@NZ', b: 'A:80@NZ' }`]
  })
}

function joinsEncoding(encoding: unknown) {
  return (
    encoding === undefined ||
    (isRecord(encoding) && encoding.color === undefined)
  )
}

/**
 * A channel written in the host's shorthand, a bare number, as the
 * `{ value }` it stands for. A bare string is the host's shorthand for a
 * field, which a constant does not take, so it stays for the check to refuse.
 */
function valueChannel(channel: unknown) {
  return typeof channel === 'number' ? { value: channel } : channel
}

function withValueChannels(encoding: unknown, channels: readonly string[]) {
  return isRecord(encoding) &&
    channels.some(channel => typeof encoding[channel] === 'number')
    ? Object.fromEntries(
        Object.entries(encoding).map(([key, channel]) => [
          key,
          channels.includes(key) ? valueChannel(channel) : channel,
        ]),
      )
    : encoding
}

/**
 * A mark or distance written the way 1.23 and 1.24 read it, `style` and a
 * string `color`, in the encoding spelling, the string joining an `encoding`
 * that has no color of its own; any other entry as it is, so a `color` beside
 * an encoding color is refused.
 */
function migratedLayer(entry: unknown) {
  if (!isRecord(entry)) {
    return entry
  }
  const { style, color, ...given } = withMarkType(entry)
  const rest =
    given.encoding === undefined
      ? given
      : {
          ...given,
          encoding: withValueChannels(given.encoding, ['size', 'strokeWidth']),
        }
  return {
    ...rest,
    ...(rest.mark === undefined && style !== undefined ? { mark: style } : {}),
    ...(typeof color === 'string' && joinsEncoding(rest.encoding)
      ? {
          encoding: {
            ...(isRecord(rest.encoding) ? rest.encoding : {}),
            color: { value: color },
          },
        }
      : color === undefined
        ? {}
        : { color }),
  }
}

function migratedList(list: unknown) {
  return Array.isArray(list) ? list.map(migratedLayer) : list
}

// only a mark at a site: a text mark is written at one
function liftedLabel(mark: unknown) {
  return isRecord(mark) &&
    mark.mark !== 'text' &&
    typeof mark.site === 'string' &&
    mark.filter === undefined &&
    typeof mark.label === 'string' &&
    mark.label.trim() !== ''
    ? { mark, label: mark.label }
    : undefined
}

function isNoneMark(mark: Record<string, unknown>) {
  return (mark.mark ?? mark.style) === 'none'
}

function colorOf({ encoding, color }: Record<string, unknown>) {
  return isRecord(encoding) && encoding.color !== undefined
    ? encoding.color
    : typeof color === 'string'
      ? { value: color }
      : undefined
}

// in the geometry mark's color, whose key entry the geometry mark keeps
function textMark(mark: Record<string, unknown>, label: string) {
  const color = colorOf(mark)
  const value = isRecord(color) ? color.value : undefined
  return {
    site: mark.site,
    ...(mark.structure === undefined ? {} : { structure: mark.structure }),
    mark: 'text',
    encoding: {
      text: { value: label },
      ...(value === undefined ? {} : { color: { value } }),
    },
  }
}

function withoutLabel({ label: _label, ...rest }: Record<string, unknown>) {
  return rest
}

// a none mark drew no geometry, so 2.x read no size on it
function noneAsText(
  {
    style: _style,
    color: _color,
    encoding: _encoding,
    ...rest
  }: Record<string, unknown>,
  label: string,
  color: unknown,
) {
  return {
    ...withoutLabel(rest),
    mark: 'text',
    encoding: {
      text: { value: label },
      ...(color === undefined ? {} : { color }),
    },
  }
}

/**
 * 2.x marks' `label` as the text marks they are. A `none` mark with a label
 * is the text mark, in its place, color and legend kept. A geometry mark with
 * a label keeps its place without it, and a text mark at its site and
 * structure, in its color, joins the end of the list, so every mark keeps the
 * index it was written at and a problem names the mark as written. A label
 * that is not text, or beside a text mark, stays for the check to refuse.
 */
function liftedLabels(list: unknown) {
  return Array.isArray(list)
    ? [
        ...list.map(mark => {
          const lifted = liftedLabel(mark)
          return !lifted
            ? mark
            : isNoneMark(lifted.mark)
              ? noneAsText(lifted.mark, lifted.label, colorOf(lifted.mark))
              : withoutLabel(lifted.mark)
        }),
        ...list.flatMap(mark => {
          const lifted = liftedLabel(mark)
          return lifted && !isNoneMark(lifted.mark)
            ? [textMark(lifted.mark, lifted.label)]
            : []
        }),
      ]
    : list
}

function singularMark(mark: unknown) {
  return isRecord(mark) &&
    typeof mark.mark === 'string' &&
    Object.hasOwn(SINGULAR_MARKS, mark.mark)
    ? { ...mark, mark: SINGULAR_MARKS[mark.mark] }
    : mark
}

/**
 * A 2.x mark's string `legend` as the name of its constant color's key entry,
 * in the default color where the mark named none. One beside a field color, a
 * color that names its entry already, or one that is not text, stays for the
 * check to refuse.
 */
function namedLegend(mark: unknown) {
  const { legend, encoding, ...rest } = isRecord(mark) ? mark : {}
  const color = isRecord(encoding) ? encoding.color : undefined
  return typeof legend !== 'string' ||
    legend.trim() === '' ||
    (color !== undefined && !isRecord(color)) ||
    (isRecord(color) && (color.field !== undefined || color.name !== undefined))
    ? mark
    : {
        ...rest,
        encoding: {
          ...(isRecord(encoding) ? encoding : {}),
          color: {
            ...(isRecord(color) ? color : { value: DEFAULT_MARK_COLOR }),
            name: legend,
          },
        },
      }
}

function withLiftedLegend(mark: unknown) {
  return isRecord(mark) &&
    isRecord(mark.encoding) &&
    mark.encoding.color !== undefined
    ? {
        ...mark,
        encoding: {
          ...mark.encoding,
          color: liftedLegend(mark.encoding.color),
        },
      }
    : mark
}

function withLiftedFilter(mark: unknown) {
  return isRecord(mark) && mark.filter !== undefined
    ? { ...mark, filter: liftedPredicates(mark.filter) }
    : mark
}

function migratedMarks(list: unknown) {
  const migrated = migratedList(list)
  return Array.isArray(migrated)
    ? migrated.map(mark =>
        withLiftedFilter(withLiftedLegend(namedLegend(singularMark(mark)))),
      )
    : migrated
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x)
}

function isTriple(x: unknown): x is [number, number, number] {
  return Array.isArray(x) && x.length === 3 && x.every(isFiniteNumber)
}

function samePoint(a: unknown, b: unknown) {
  return isTriple(a) && isTriple(b) && a.every((v, i) => v === b[i])
}

function tripleProblems(where: string, value: unknown) {
  return isTriple(value)
    ? []
    : [
        `${where} is three numbers such as [0, 1, 0], not ${JSON.stringify(value)}`,
      ]
}

const CAMERA_MODES: readonly unknown[] = ['perspective', 'orthographic']

/**
 * Why `camera` would not place the eye: a point that is not three numbers, an
 * eye on its own target, no up direction, a radius that clips everything, or
 * an unknown projection.
 */
export function cameraProblems(camera: unknown): string[] {
  return camera === undefined
    ? []
    : isRecord(camera)
      ? [
          ...tripleProblems('camera.position', camera.position),
          ...tripleProblems('camera.target', camera.target),
          ...tripleProblems('camera.up', camera.up),
          ...(samePoint(camera.position, camera.target)
            ? ['camera.position is camera.target, so the eye looks nowhere']
            : []),
          ...(isTriple(camera.up) && camera.up.every(v => v === 0)
            ? ['camera.up is [0, 0, 0], which points nowhere']
            : []),
          ...(camera.radius === undefined ||
          (isFiniteNumber(camera.radius) && camera.radius > 0)
            ? []
            : [
                `camera.radius is a positive number, not ${JSON.stringify(camera.radius)}`,
              ]),
          ...(camera.mode === undefined || CAMERA_MODES.includes(camera.mode)
            ? []
            : [
                `camera.mode is perspective or orthographic, not ${JSON.stringify(camera.mode)}`,
              ]),
        ]
      : ['camera is an object such as { position, target, up }']
}

function splitOpacity({ opacity, ...others }: Record<string, unknown>) {
  return { opacity, others }
}

function legacyOpacity(surface: unknown) {
  return isRecord(surface) &&
    Object.hasOwn(surface, 'opacity') &&
    !Object.hasOwn(surface, 'encoding')
    ? splitOpacity(surface)
    : undefined
}

/**
 * The 1.x spelling of a surface's opacity, `surface: { opacity }`, as the
 * channel it is written as now. A surface that also writes an `encoding`
 * is not lifted, so the check refuses `opacity` beside it.
 */
export function liftSurface(surface: unknown) {
  const legacy = legacyOpacity(surface)
  const encoding = isRecord(surface)
    ? withValueChannels(surface.encoding, ['opacity'])
    : undefined
  return legacy
    ? { ...legacy.others, encoding: { opacity: { value: legacy.opacity } } }
    : isRecord(surface) && encoding !== surface.encoding
      ? { ...surface, encoding }
      : surface
}

function unreadMembers(
  object: Record<string, unknown>,
  read: readonly string[],
  where: string,
  what: string,
) {
  return Object.keys(object)
    .filter(key => !read.includes(key))
    .map(key => `${where}.${key} is not ${what}`)
}

function opacityValueProblems(value: unknown, where: string) {
  return isFiniteNumber(value) && value >= 0 && value <= 1
    ? []
    : [`${where} is a number from 0 to 1, not ${shown(value)}`]
}

function opacityProblems(opacity: unknown) {
  return !isRecord(opacity)
    ? ['surface.encoding.opacity is a number such as 0.5, or { value: 0.5 }']
    : [
        ...unreadMembers(
          opacity,
          ['value'],
          'surface.encoding.opacity',
          'a member of an opacity, which takes a value',
        ),
        ...opacityValueProblems(
          opacity.value,
          'surface.encoding.opacity.value',
        ),
      ]
}

function surfaceEncodingProblems(encoding: unknown) {
  return !isRecord(encoding)
    ? ['surface.encoding is an object such as { opacity: { value: 0.5 } }']
    : [
        ...unreadMembers(
          encoding,
          ['opacity'],
          'surface.encoding',
          'a channel of a surface, which reads opacity',
        ),
        ...(encoding.opacity === undefined
          ? []
          : opacityProblems(encoding.opacity)),
      ]
}

function liftedSurfaceProblems(surface: Record<string, unknown>) {
  return [
    ...unreadMembers(
      surface,
      ['show', 'encoding'],
      'surface',
      'a member of a surface, which takes show and an encoding',
    ),
    ...(surface.show === undefined || typeof surface.show === 'boolean'
      ? []
      : [`surface.show is true or false, not ${shown(surface.show)}`]),
    ...(surface.encoding === undefined
      ? []
      : surfaceEncodingProblems(surface.encoding)),
  ]
}

/**
 * `surface`: an object whose `encoding.opacity.value`, if given, is 0 to 1,
 * as the view stores it or in the 1.x spelling `liftSurface` reads, where
 * `opacity` is the path a problem names.
 */
export function surfaceProblems(surface: unknown): string[] {
  const legacy = legacyOpacity(surface)
  return surface === undefined
    ? []
    : !isRecord(surface)
      ? [
          'surface is an object such as { encoding: { opacity: { value: 0.5 } } }',
        ]
      : legacy
        ? [
            ...opacityValueProblems(legacy.opacity, 'surface.opacity'),
            ...liftedSurfaceProblems(legacy.others),
          ]
        : liftedSurfaceProblems({
            ...surface,
            encoding: withValueChannels(surface.encoding, ['opacity']),
          })
}

/** A part of the figure the view draws or not, spelled as a host display's
 * part is (`legend: { show }`) and as `surface` is: present and not
 * `show: false` draws it. */
export interface FigurePart {
  show?: boolean
}

export const FIGURE_PARTS = ['silhouettes', 'occlusion'] as const

/** A boolean part, the shorthand every figure link writes, as the part it
 * stands for: `true` is `{ show: true }` and `false` `{ show: false }`. */
export function liftPart(value: unknown) {
  return typeof value === 'boolean' ? { show: value } : value
}

export function partProblems(key: string, written: unknown): string[] {
  const part = liftPart(written)
  return part === undefined
    ? []
    : !isRecord(part)
      ? [`${key} is an object such as { show: true }, not ${shown(part)}`]
      : [
          ...unreadMembers(
            part,
            ['show'],
            key,
            'a member of a part, which takes show',
          ),
          ...(part.show === undefined || typeof part.show === 'boolean'
            ? []
            : [`${key}.show is true or false, not ${shown(part.show)}`]),
        ]
}

export function isFigurePart(value: unknown): value is FigurePart {
  return value !== undefined && partProblems('part', value).length === 0
}

export function partDrawn(part: FigurePart | undefined) {
  return part !== undefined && part.show !== false
}

/**
 * The figure properties a snapshot, a launch and applyFigure set, by the
 * names the view model gives them.
 */
export const FIGURE_KEYS = [
  'camera',
  'surface',
  'marks',
  'distances',
  'silhouettes',
  'occlusion',
] as const

const FIGURE_KEY_SET: ReadonlySet<string> = new Set(FIGURE_KEYS)

function keyEntryOf(entry: unknown) {
  const color =
    isRecord(entry) && isRecord(entry.encoding)
      ? entry.encoding.color
      : undefined
  return isRecord(color) &&
    typeof color.name === 'string' &&
    color.field === undefined
    ? {
        name: color.name,
        color: encodedColor(
          {
            color: {
              value: typeof color.value === 'string' ? color.value : undefined,
            },
          },
          DEFAULT_MARK_COLOR,
        ),
      }
    : undefined
}

/**
 * The host's name-two-colors: marks whose constant colors share a written
 * `name` in different colors, which the key's one entry shows in the first's.
 */
function nameClashProblems(marks: unknown) {
  const first = new Map<string, { mark: number; color: string }>()
  return (Array.isArray(marks) ? marks : []).flatMap((entry, i) => {
    const own = keyEntryOf(entry)
    const earlier = own && first.get(own.name)
    if (own && !earlier) {
      first.set(own.name, { mark: i, color: own.color })
    }
    return own && earlier && earlier.color !== own.color
      ? [
          `marks[${i}].encoding.color.name ${JSON.stringify(own.name)} also names the color of marks[${earlier.mark}], and the key draws one entry, in that mark's color; give each color a name of its own`,
        ]
      : []
  })
}

/**
 * The figure properties migrated from every older spelling of `marks` and
 * `distances`, then refused with every problem found in any of them, after
 * the caller's own `refused`, and returned as the view stores them.
 */
export function checkedFigure<T extends Record<string, unknown>>(
  snapshot: T,
  structures: readonly DrawnBy[],
  reading: MarkReading = {},
  refused: readonly string[] = [],
) {
  const {
    camera,
    surface,
    marks: writtenMarks,
    distances: writtenDistances,
    silhouettes,
    occlusion,
    ...rest
  } = snapshot
  const marks = migratedMarks(writtenMarks)
  const distances = migratedList(writtenDistances)
  const problems = [
    ...refused,
    ...markProblems(marks, structures, reading),
    ...(reading.freshlyWritten === false
      ? []
      : nameClashProblems(writtenMarks)),
    ...distanceProblems(distances, structures, reading.drops),
    ...cameraProblems(camera),
    ...surfaceProblems(surface),
    ...FIGURE_PARTS.flatMap(key => partProblems(key, snapshot[key])),
  ]
  if (problems.length > 0) {
    throw new Error(problems.join('; '))
  }
  const kept = (list: unknown) =>
    Array.isArray(list) && reading.drops
      ? list.filter(entry => !reading.drops?.(entry))
      : list
  const has = (key: string) => Object.hasOwn(snapshot, key)
  return {
    ...rest,
    ...storedFigureOf({
      ...(has('camera') ? { camera } : {}),
      ...(has('surface') ? { surface: liftSurface(surface) } : {}),
      ...(has('marks') ? { marks: liftedLabels(kept(marks)) } : {}),
      ...(has('distances') ? { distances: kept(distances) } : {}),
      ...(has('silhouettes') ? { silhouettes } : {}),
      ...(has('occlusion') ? { occlusion } : {}),
    }),
  }
}

function pastStructures(entry: unknown, count: number) {
  return (
    isRecord(entry) &&
    typeof entry.structure === 'number' &&
    Number.isInteger(entry.structure) &&
    (entry.structure < 0 || entry.structure >= count)
  )
}

function storedColor(color: unknown) {
  return isRecord(color) && color.value !== undefined
    ? {
        color: {
          value: color.value,
          ...(typeof color.name === 'string' ? { name: color.name } : {}),
        },
      }
    : {}
}

function storedThickness(
  encoding: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
) {
  const channel = valueChannel(encoding[thickness])
  return isRecord(channel) && isThickness(channel.value)
    ? { [thickness]: { value: channel.value } }
    : {}
}

/**
 * A stored mark or distance with only the encoding the view reads: 2.1 and
 * earlier ignored any other channel or member, an out-of-range or misplaced
 * size, and a 1.24 `color` beside an encoding color, so a session saved then
 * opens as it drew.
 */
function storedRecord(
  entry: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
) {
  const { encoding, color, ...rest } = withMarkType(entry)
  const read = isRecord(encoding)
    ? {
        ...(rest.filter !== undefined &&
        isRecord(encoding.color) &&
        encoding.color.field !== undefined
          ? { color: encoding.color }
          : storedColor(encoding.color)),
        ...((rest.mark ?? rest.style) === 'none'
          ? {}
          : storedThickness(encoding, thickness)),
        ...(rest.mark === 'text' ? { text: encoding.text } : {}),
      }
    : undefined
  return {
    ...rest,
    ...(color === undefined ||
    read?.color !== undefined ||
    (read !== undefined && typeof color === 'string' && !isMarkColor(color))
      ? {}
      : { color }),
    ...(read && Object.keys(read).length > 0 ? { encoding: read } : {}),
  }
}

function storedLayer(entry: unknown, thickness: 'size' | 'strokeWidth') {
  return isRecord(entry) ? storedRecord(entry, thickness) : entry
}

/**
 * A launched list of marks or distances less what the view does not read in
 * their encodings, as a saved session reads it, with the refusals that
 * leaves out: a launch link written for 2.1 opens and says what was dropped.
 */
export function readableLayers(key: 'marks' | 'distances', list: unknown[]) {
  const thickness = key === 'marks' ? 'size' : 'strokeWidth'
  const problemsOf = (entry: unknown, i: number) =>
    (key === 'marks' ? markProblems : distanceProblems)([entry], []).map(
      problem => problem.replace(`${key}[0]`, `${key}[${i}]`),
    )
  return {
    readable: list.map(entry => storedLayer(entry, thickness)),
    dropped: list.flatMap((entry, i) => {
      const left = new Set(problemsOf(storedLayer(entry, thickness), i))
      return drawsNothing(entry)
        ? [`${key}[${i}] is a none mark with no label, which draws nothing`]
        : problemsOf(entry, i).filter(problem => !left.has(problem))
    }),
  }
}

/** A 2.x `none` mark with no label, which drew nothing, and which a saved
 * session and a launch drop. */
export function drawsNothing(entry: unknown) {
  return (
    isRecord(entry) &&
    (entry.mark ?? entry.style) === 'none' &&
    !liftedLabel(entry)
  )
}

function dropReason(entry: unknown, count: number) {
  return drawsNothing(entry)
    ? 'a none mark with no label, which draws nothing'
    : isRecord(entry) && pastStructures(entry, count)
      ? `its structure ${String(entry.structure)} is past the view's ${count}`
      : cartoonOffChain(entry)
        ? CARTOON_OFF_CHAIN
        : undefined
}

/**
 * A line for each mark and distance a saved session drops (see
 * checkedStoredFigure), so the notices that name the rest by the index the
 * view stores them at read against the list as it was written.
 */
export function droppedOnLoad(
  snapshot: { marks?: unknown; distances?: unknown },
  count: number,
) {
  return (['marks', 'distances'] as const).flatMap(key => {
    const list = snapshot[key]
    return Array.isArray(list)
      ? list.flatMap((entry, i) => {
          const reason = dropReason(entry, count)
          return reason === undefined
            ? []
            : [
                `${key}[${i}] was dropped on load, ${reason}; the ${key} after it are numbered one place lower`,
              ]
        })
      : []
  })
}

function storedList(list: unknown, thickness: 'size' | 'strokeWidth') {
  return Array.isArray(list)
    ? list.map(entry => storedLayer(entry, thickness))
    : list
}

/**
 * checkedFigure for a saved session, less each mark or distance whose
 * structure index is past the view's structures, and less what an earlier
 * release ignored in their encodings (`storedLayer`): before 1.26.1 removing
 * a structure left the later ones' indices as they were, so a session saved
 * then may carry one, and a view that refused it would not open at all. Nor
 * is a cartoon over a chain the structure draws whole refused: 2.x refused
 * it only beside `chains`, and a `chain` predicate of a 2.x filter, which
 * reads the same now, let it draw.
 */
export function checkedStoredFigure<T extends Record<string, unknown>>(
  snapshot: T,
  structures: readonly DrawnBy[],
  reading: MarkReading = {},
) {
  return checkedFigure(
    {
      ...snapshot,
      ...(snapshot.marks === undefined
        ? {}
        : { marks: storedList(snapshot.marks, 'size') }),
      ...(snapshot.distances === undefined
        ? {}
        : { distances: storedList(snapshot.distances, 'strokeWidth') }),
    },
    structures,
    {
      ...reading,
      freshlyWritten: false,
      drops: entry => dropReason(entry, structures.length) !== undefined,
    },
  )
}

/**
 * checkedFigure for a change made at runtime, which also refuses a key that is
 * not a figure property rather than ignoring it.
 */
export function checkedFigureChange<T extends Record<string, unknown>>(
  change: T,
  structures: readonly DrawnBy[],
  reading: MarkReading = {},
) {
  const unknownKeys = Object.keys(change).filter(
    key => !FIGURE_KEY_SET.has(key),
  )
  if (unknownKeys.length > 0) {
    throw new Error(
      `a figure sets ${FIGURE_KEYS.join(', ')}, not ${unknownKeys.join(', ')}`,
    )
  }
  return checkedFigure(change, structures, reading)
}
