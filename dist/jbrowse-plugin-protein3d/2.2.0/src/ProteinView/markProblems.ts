import { MAX_THICKNESS, isMarkColor, isThickness } from './markEncoding'
import { narrowsChains } from './residueFilter'
import { parseSite } from './residueSpec'

const MARK_TYPES = ['spheres', 'sticks', 'cartoon', 'none']

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function shown(value: unknown) {
  return typeof value === 'number' || value === undefined
    ? String(value)
    : JSON.stringify(value)
}

function thicknessProblems(
  where: string,
  name: 'size' | 'strokeWidth',
  channel: unknown,
) {
  const path = `${where}.encoding.${name}`
  return !isRecord(channel)
    ? [`${path} is an object such as { value: 0.5 }`]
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

function colorProblems(where: string, color: unknown) {
  const path = `${where}.encoding.color`
  return !isRecord(color)
    ? [`${path} is an object such as { value: '#2e9e6b' }`]
    : [
        ...unreadMembers(
          color,
          ['value'],
          path,
          'a member of a constant color, which takes a value',
        ),
        ...(isMarkColor(color.value)
          ? []
          : [`${path}.value is a CSS color, not ${shown(color.value)}`]),
      ]
}

function channelProblems(
  where: string,
  encoding: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
) {
  return [
    ...unreadMembers(
      encoding,
      ['color', thickness],
      `${where}.encoding`,
      `a channel of a ${thickness === 'size' ? 'mark' : 'distance'}, which reads color and ${thickness}`,
    ),
    ...(encoding.color === undefined
      ? []
      : colorProblems(where, encoding.color)),
    ...(encoding[thickness] === undefined
      ? []
      : thicknessProblems(where, thickness, encoding[thickness])),
  ]
}

function encodingProblems(
  where: string,
  entry: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
) {
  return [
    ...('color' in entry
      ? [`${where}.color is now encoding: { color: { value: '#2e9e6b' } }`]
      : []),
    ...(entry.encoding === undefined
      ? []
      : isRecord(entry.encoding)
        ? channelProblems(where, entry.encoding, thickness)
        : [
            `${where}.encoding is an object such as { color: { value: '#2e9e6b' } }`,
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
  chains?: string[]
  filter?: unknown
}

/**
 * Why `marks` would draw something other than what it says: a site or mark
 * type that does not parse, a structure index the view does not have, an
 * encoding channel it does not read, a color that is not a CSS color, a size
 * not above 0 and at most 10, or a size on a none mark, or a cartoon over a
 * chain the structure already draws whole. `structures` are the view's, whose `chains`
 * and `filter` say what is drawn.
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
      ...(mark.mark !== undefined && !MARK_TYPES.some(t => t === mark.mark)
        ? [
            `${where}.mark is one of ${MARK_TYPES.join(', ')}, not ${JSON.stringify(mark.mark)}`,
          ]
        : []),
      ...((mark.mark ?? mark.style) === 'none' &&
      isRecord(mark.encoding) &&
      mark.encoding.size !== undefined
        ? [
            `${where}.encoding.size is refused: a none mark draws no geometry to size`,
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
      ...encodingProblems(where, mark, 'size'),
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
 * A mark or distance written the way 1.23 and 1.24 read it, `style` and a
 * string `color`, in the encoding spelling, the string joining an `encoding`
 * that has no color of its own; any other entry as it is, so a `color` beside
 * an encoding color is refused.
 */
function migratedLayer(entry: unknown) {
  if (!isRecord(entry)) {
    return entry
  }
  const { style, color, ...rest } = entry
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
    : [`${where} is a number from 0 to 1, not ${shown(value)}`]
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

function storedColor(color: unknown) {
  return isRecord(color) && color.value !== undefined
    ? { color: { value: color.value } }
    : {}
}

function storedThickness(
  encoding: Record<string, unknown>,
  thickness: 'size' | 'strokeWidth',
) {
  const channel = encoding[thickness]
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
  const { encoding, color, ...rest } = entry
  const read = isRecord(encoding)
    ? {
        ...storedColor(encoding.color),
        ...((rest.mark ?? rest.style) === 'none'
          ? {}
          : storedThickness(encoding, thickness)),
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
  const problemsOf = key === 'marks' ? markProblems : distanceProblems
  const readable = list.map(entry => storedLayer(entry, thickness))
  const left = new Set(problemsOf(readable, []))
  return {
    readable,
    dropped: problemsOf(list, []).filter(problem => !left.has(problem)),
  }
}

function storedList(
  list: unknown,
  count: number,
  thickness: 'size' | 'strokeWidth',
) {
  const within = withinStructures(list, count)
  return Array.isArray(within)
    ? within.map(entry => storedLayer(entry, thickness))
    : within
}

/**
 * checkedFigure for a saved session, less each mark or distance whose
 * structure index is past the view's structures, and less what an earlier
 * release ignored in their encodings (`storedLayer`): before 1.26.1 removing
 * a structure left the later ones' indices as they were, so a session saved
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
        : { marks: storedList(snapshot.marks, structures.length, 'size') }),
      ...(snapshot.distances === undefined
        ? {}
        : {
            distances: storedList(
              snapshot.distances,
              structures.length,
              'strokeWidth',
            ),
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
