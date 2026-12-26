import { isRecord } from '../LaunchProteinView/utils/isRecord'
import { isProteinField } from './color/presets'
import { settingRefusals } from './color/setting'
import { equalAndOneOfLines } from './fieldPredicates'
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
import { superposeOnProblems } from './superposeOn'

import type { FilterPredicate } from './residueFilter'

const MARK_TYPES = ['sphere', 'stick', 'cartoon', 'text']

const ATOM_MARK_TYPES = ['sphere', 'stick']

const MARK_MEMBERS = ['site', 'filter', 'structure', 'mark', 'encoding']

const DISTANCE_MEMBERS = ['a', 'b', 'structure', 'encoding']

const TEXT_EXAMPLE =
  "{ site: 'A:*', mark: 'text', encoding: { text: { value: 'VHL' } } }"

const FILTER_TEXT_EXAMPLE =
  "{ mark: 'text', filter: [{ field: 'plddt', lt: 50 }], encoding: { text: { field: 'residueName' } } }"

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
  reading: {
    filtered: boolean
    writes?: boolean
    columns?: readonly string[]
  } = {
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
        ? reading.writes
          ? [
              `${where}.encoding.color.field is refused: a text mark writes in one color, { value }`,
            ]
          : fieldColorProblems(where, color, reading.filtered, reading.columns)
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
    ...(entry.encoding === undefined || isRecord(entry.encoding)
      ? []
      : [
          `${where}.encoding is an object such as { color: { value: '#2e9e6b' } }`,
        ]),
    ...(thickness === 'size' && writes
      ? textProblems(where, text, entry.filter !== undefined, columns)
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
      { filtered: entry.filter !== undefined, writes, columns },
    ),
  ]
}

/**
 * A text mark's text: a constant, `{ value }`, or on a mark with a filter
 * `{ field }`, a field of the view or a lookup column whose value each
 * residue writes, never both, as the color channel takes a value or a field.
 */
function textProblems(
  where: string,
  text: unknown,
  filtered: boolean,
  columns: readonly string[] | undefined,
) {
  const path = `${where}.encoding.text`
  return text === undefined
    ? [
        `${where} is a text mark with no encoding.text: write its text as ${filtered ? FILTER_TEXT_EXAMPLE : TEXT_EXAMPLE}`,
      ]
    : !isRecord(text)
      ? [
          `${path} is an object such as ${filtered ? "{ field: 'residueName' } or " : ''}{ value: 'VHL' }`,
        ]
      : [
          ...unreadMembers(
            text,
            ['value', 'field'],
            path,
            'a member of a text, which takes a value or a field',
          ),
          ...(text.field !== undefined && text.value !== undefined
            ? [
                `${path} takes a value or a field, not both: a value writes the same text on each residue, a field each residue's own`,
              ]
            : text.field === undefined
              ? typeof text.value === 'string' && text.value.trim() !== ''
                ? []
                : [
                    `${path}.value is the text to write, not ${shown(text.value)}`,
                  ]
              : !filtered
                ? [
                    `${path}.field is refused: a site mark writes one text, { value }; a mark with a filter writes a field's value on each residue it passes, such as ${FILTER_TEXT_EXAMPLE}`,
                  ]
                : typeof text.field === 'string' &&
                    (isProteinField(text.field) ||
                      columns === undefined ||
                      columns.includes(text.field))
                  ? []
                  : [
                      `${path}.field is a field of the view or a lookup column${columns && columns.length > 0 ? ` (${columns.join(', ')})` : ''}, not ${shown(text.field)}`,
                    ]),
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
 */
export interface MarkReading {
  freshlyWritten?: boolean
  columns?: readonly string[]
  valued?: Readonly<Record<string, string>>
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
        : filterProblems(mark.filter, `${where}.filter`, columns, valued)
}

/**
 * Why `marks` would draw something other than what it says: no site or
 * filter, or both, a site, filter or mark type that does not parse, a
 * structure index the view does not have, an encoding channel it does not
 * read, a color that is not a CSS color or, on a filter mark, a color channel
 * that does not read, a text that is neither one value nor, on a filter mark,
 * a field the view reads, a size not above 0 and at most 10, or a cartoon over a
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
    return [
      ...placementProblems(where, mark, reading),
      ...structureProblems(where, mark.structure, structures.length),
      ...markTypeProblems(where, mark),
      ...unreadMembers(
        mark,
        MARK_MEMBERS,
        where,
        `a member of a mark, which takes ${MARK_MEMBERS.join(', ')}`,
      ),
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
  return marks.flatMap(entryProblems)
}

/**
 * The same check for `distances`: two sites, a structure the view has and a
 * constant encoding, whose `strokeWidth` is checked as a mark's `size` is.
 */
export function distanceProblems(
  distances: unknown,
  structures: readonly DrawnBy[],
): string[] {
  if (distances === undefined) {
    return []
  }
  if (!Array.isArray(distances)) {
    return ['distances is a list']
  }
  return distances.flatMap((d, i) => {
    const where = `distances[${i}]`
    return isRecord(d)
      ? [
          ...unreadMembers(
            d,
            DISTANCE_MEMBERS,
            where,
            `a member of a distance, which takes ${DISTANCE_MEMBERS.join(', ')}`,
          ),
          ...siteProblems(where, 'a', d.a),
          ...siteProblems(where, 'b', d.b),
          ...structureProblems(where, d.structure, structures.length),
          ...encodingProblems(where, d, 'strokeWidth'),
        ]
      : [`${where} is an object such as { a: 'A:46@NZ', b: 'A:80@NZ' }`]
  })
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
 * A mark or distance in the host's shorthands, a bare-number channel and a
 * mark definition saying no more than its type, as the view stores it.
 */
function expandedLayer(entry: unknown) {
  if (!isRecord(entry)) {
    return entry
  }
  const given = withMarkType(entry)
  return given.encoding === undefined
    ? given
    : {
        ...given,
        encoding: withValueChannels(given.encoding, ['size', 'strokeWidth']),
      }
}

function expandedList(list: unknown) {
  return Array.isArray(list) ? list.map(expandedLayer) : list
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

/** A surface whose opacity is the host's bare-number shorthand, as the
 * `{ value }` it stands for. */
export function liftSurface(surface: unknown) {
  const encoding = isRecord(surface)
    ? withValueChannels(surface.encoding, ['opacity'])
    : undefined
  return isRecord(surface) && encoding !== surface.encoding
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

function writtenSurfaceProblems(surface: Record<string, unknown>) {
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

/** `surface`: an object whose `encoding.opacity.value`, if given, is 0 to 1. */
export function surfaceProblems(surface: unknown): string[] {
  return surface === undefined
    ? []
    : !isRecord(surface)
      ? [
          'surface is an object such as { encoding: { opacity: { value: 0.5 } } }',
        ]
      : writtenSurfaceProblems({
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
  'superposeOn',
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
 * The figure properties in the host's shorthands expanded, refused with every
 * problem found in any of them, after the caller's own `refused`, and
 * returned as the view stores them.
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
    superposeOn,
    ...rest
  } = snapshot
  const marks = expandedList(writtenMarks)
  const distances = expandedList(writtenDistances)
  const problems = [
    ...refused,
    ...markProblems(marks, structures, reading),
    ...(reading.freshlyWritten === false
      ? []
      : nameClashProblems(writtenMarks)),
    ...distanceProblems(distances, structures),
    ...cameraProblems(camera),
    ...surfaceProblems(surface),
    ...FIGURE_PARTS.flatMap(key => partProblems(key, snapshot[key])),
    ...superposeOnProblems(superposeOn),
  ]
  if (problems.length > 0) {
    throw new Error(problems.join('; '))
  }
  const has = (key: string) => Object.hasOwn(snapshot, key)
  return {
    ...rest,
    ...storedFigureOf({
      ...(has('camera') ? { camera } : {}),
      ...(has('surface') ? { surface: liftSurface(surface) } : {}),
      ...(has('marks') ? { marks } : {}),
      ...(has('distances') ? { distances } : {}),
      ...(has('silhouettes') ? { silhouettes } : {}),
      ...(has('occlusion') ? { occlusion } : {}),
      ...(has('superposeOn') ? { superposeOn } : {}),
    }),
  }
}

/** checkedFigure for a saved session, which draws what fresh input refuses
 * only where `freshlyWritten` says so. */
export function checkedStoredFigure<T extends Record<string, unknown>>(
  snapshot: T,
  structures: readonly DrawnBy[],
  reading: MarkReading = {},
) {
  return checkedFigure(snapshot, structures, {
    ...reading,
    freshlyWritten: false,
  })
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
