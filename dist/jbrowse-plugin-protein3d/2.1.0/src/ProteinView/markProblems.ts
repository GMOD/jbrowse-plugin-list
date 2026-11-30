import { narrowsChains } from './residueFilter'
import { parseSite } from './residueSpec'

const MARK_TYPES = ['spheres', 'sticks', 'cartoon', 'none']
const HEX_COLOR = /^#[0-9a-f]{6}$/i

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function encodingProblems(where: string, entry: Record<string, unknown>) {
  const value = isRecord(entry.encoding)
    ? isRecord(entry.encoding.color)
      ? entry.encoding.color.value
      : undefined
    : undefined
  return [
    ...('color' in entry
      ? [`${where}.color is now encoding: { color: { value: '#rrggbb' } }`]
      : []),
    ...(value !== undefined &&
    (typeof value !== 'string' || !HEX_COLOR.test(value))
      ? [
          `${where}.encoding.color.value is a #rrggbb color, not ${JSON.stringify(value)}`,
        ]
      : []),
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
  chains?: string[]
  filter?: unknown
}

/**
 * Why `marks` would draw something other than what it says: a site or mark
 * type that does not parse, a structure index the view does not have, a color
 * that is not #rrggbb, or a cartoon over a chain the structure already draws
 * whole. `structures` are the view's, whose `chains` and `filter` say what is
 * drawn.
 */
export function markProblems(
  marks: unknown,
  structures: readonly DrawnBy[],
): string[] {
  if (marks === undefined) {
    return []
  }
  if (!Array.isArray(marks)) {
    return ['marks is a list']
  }
  return marks.flatMap((mark, i) => {
    const where = `marks[${i}]`
    if (!isRecord(mark)) {
      return [`${where} is an object such as { site: 'A:12', mark: 'spheres' }`]
    }
    const site =
      typeof mark.site === 'string' ? parseSite(mark.site) : undefined
    const structure =
      structures[typeof mark.structure === 'number' ? mark.structure : 0]
    const drawn = structure?.chains
    return [
      ...siteProblems(where, 'site', mark.site),
      ...structureProblems(where, mark.structure, structures.length),
      ...(mark.mark !== undefined && !MARK_TYPES.includes(mark.mark as string)
        ? [
            `${where}.mark is one of ${MARK_TYPES.join(', ')}, not ${JSON.stringify(mark.mark)}`,
          ]
        : []),
      ...(mark.label !== undefined &&
      (typeof mark.label !== 'string' || mark.label.trim() === '')
        ? [
            `${where}.label is the text to write, not ${JSON.stringify(mark.label)}`,
          ]
        : []),
      ...(mark.legend !== undefined &&
      (typeof mark.legend !== 'string' || mark.legend.trim() === '')
        ? [
            `${where}.legend is the text for the key, not ${JSON.stringify(mark.legend)}`,
          ]
        : []),
      ...encodingProblems(where, mark),
      ...(mark.mark === 'cartoon' &&
      site?.kind === 'chain' &&
      !narrowsChains(structure) &&
      (!drawn || drawn.includes(site.chain))
        ? [
            `${where} draws chain ${site.chain} as a cartoon over the one the structure draws; list the other chains in chains`,
          ]
        : []),
    ]
  })
}

/**
 * The same check for `distances`: two sites, a structure the view has and a
 * constant encoding.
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
          ...siteProblems(where, 'a', d.a),
          ...siteProblems(where, 'b', d.b),
          ...structureProblems(where, d.structure, structures.length),
          ...encodingProblems(where, d),
        ]
      : [`${where} is an object such as { a: 'A:46@NZ', b: 'A:80@NZ' }`]
  })
}

/**
 * A mark or distance written the way 1.23 and 1.24 read it, `style` and a
 * string `color`, in the encoding spelling; any other entry as it is.
 */
function migratedLayer(entry: unknown) {
  if (!isRecord(entry)) {
    return entry
  }
  const { style, color, ...rest } = entry
  return {
    ...rest,
    ...(rest.mark === undefined && style !== undefined ? { mark: style } : {}),
    ...(typeof color === 'string'
      ? rest.encoding === undefined
        ? { encoding: { color: { value: color } } }
        : {}
      : color === undefined
        ? {}
        : { color }),
  }
}

function migratedList(list: unknown) {
  return Array.isArray(list) ? list.map(migratedLayer) : list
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
  return legacy
    ? { ...legacy.others, encoding: { opacity: { value: legacy.opacity } } }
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
    : [`${where} is a number from 0 to 1, not ${JSON.stringify(value)}`]
}

function opacityProblems(opacity: unknown) {
  return !isRecord(opacity)
    ? ['surface.encoding.opacity is an object such as { value: 0.5 }']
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
      ['encoding'],
      'surface',
      'a member of a surface, which takes an encoding',
    ),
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
        : liftedSurfaceProblems(surface)
}

function flagProblems(figure: Record<string, unknown>) {
  return (['silhouettes', 'occlusion'] as const).flatMap(key =>
    figure[key] === undefined || typeof figure[key] === 'boolean'
      ? []
      : [`${key} is true or false, not ${JSON.stringify(figure[key])}`],
  )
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

/**
 * The figure properties migrated from the 1.24 spelling of `marks` and
 * `distances`, then refused with every problem found in any of them.
 */
export function checkedFigure<T extends Record<string, unknown>>(
  snapshot: T,
  structures: readonly DrawnBy[],
): T {
  const migrated = {
    ...snapshot,
    ...(snapshot.surface === undefined
      ? {}
      : { surface: liftSurface(snapshot.surface) }),
    ...(snapshot.marks === undefined
      ? {}
      : { marks: migratedList(snapshot.marks) }),
    ...(snapshot.distances === undefined
      ? {}
      : { distances: migratedList(snapshot.distances) }),
  }
  const problems = [
    ...markProblems(migrated.marks, structures),
    ...distanceProblems(migrated.distances, structures),
    ...cameraProblems(migrated.camera),
    ...surfaceProblems(snapshot.surface),
    ...flagProblems(migrated),
  ]
  if (problems.length > 0) {
    throw new Error(problems.join('; '))
  }
  return migrated
}

function pastStructures(entry: unknown, count: number) {
  return (
    isRecord(entry) &&
    typeof entry.structure === 'number' &&
    Number.isInteger(entry.structure) &&
    (entry.structure < 0 || entry.structure >= count)
  )
}

function withinStructures(list: unknown, count: number) {
  return Array.isArray(list)
    ? list.filter(entry => !pastStructures(entry, count))
    : list
}

/**
 * checkedFigure for a saved session, less each mark or distance whose
 * structure index is past the view's structures: before 1.26.1 removing a
 * structure left the later ones' indices as they were, so a session saved
 * then may carry one, and a view that refused it would not open at all.
 */
export function checkedStoredFigure<T extends Record<string, unknown>>(
  snapshot: T,
  structures: readonly DrawnBy[],
): T {
  return checkedFigure(
    {
      ...snapshot,
      ...(snapshot.marks === undefined
        ? {}
        : { marks: withinStructures(snapshot.marks, structures.length) }),
      ...(snapshot.distances === undefined
        ? {}
        : {
            distances: withinStructures(snapshot.distances, structures.length),
          }),
    },
    structures,
  )
}

/**
 * checkedFigure for a change made at runtime, which also refuses a key that is
 * not a figure property rather than ignoring it.
 */
export function checkedFigureChange<T extends Record<string, unknown>>(
  change: T,
  structures: readonly DrawnBy[],
): T {
  const unknownKeys = Object.keys(change).filter(
    key => !FIGURE_KEY_SET.has(key),
  )
  if (unknownKeys.length > 0) {
    throw new Error(
      `a figure sets ${FIGURE_KEYS.join(', ')}, not ${unknownKeys.join(', ')}`,
    )
  }
  return checkedFigure(change, structures)
}
