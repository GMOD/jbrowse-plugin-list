import { isRecord } from '../LaunchProteinView/utils/isRecord'
import { DEFAULT_MARK_COLOR } from './residueMarks'

// Every spelling a saved session of an older release writes, rewritten in the
// current one before the view checks it. Only a saved session reads this; a
// launch and applyFigure take the current spelling alone.

const SCHEME_FIELDS: Readonly<Record<string, string>> = {
  'plddt-confidence': 'plddt',
  'chain-id': 'chain',
  'secondary-structure': 'secondaryStructure',
  hydrophobicity: 'hydrophobicity',
  'residue-name': 'residueName',
  uncertainty: 'bFactor',
  'molecule-type': 'moleculeType',
  'mapped-chain': 'mappedChain',
  alphamissense: 'alphaMissense',
  clinvar: 'clinvarPathogenicCount',
  'alignment-domains': 'alignmentDomain',
}

const SINGULAR_MARKS: Readonly<Record<string, string>> = {
  spheres: 'sphere',
  sticks: 'stick',
}

type Entry = Record<string, unknown>

function stricter(
  bound: unknown,
  end: number,
  pick: (a: number, b: number) => number,
) {
  return typeof bound === 'number' ? pick(bound, end) : end
}

// 3.x `range: [low, high]`
function upgradedPredicate(predicate: unknown) {
  if (!isRecord(predicate) || !Array.isArray(predicate.range)) {
    return predicate
  }
  const { range, ...rest } = predicate
  const [low, high]: unknown[] = range
  return typeof low === 'number' && typeof high === 'number'
    ? {
        ...rest,
        gte: stricter(rest.gte, low, Math.max),
        lte: stricter(rest.lte, high, Math.min),
      }
    : predicate
}

function upgradedFilter(filter: unknown) {
  return Array.isArray(filter) ? filter.map(upgradedPredicate) : filter
}

// 2.x `legend.missingLabel`
function upgradedChannel(color: unknown) {
  if (!isRecord(color) || !isRecord(color.legend)) {
    return color
  }
  const { missingLabel, ...legend } = color.legend
  return missingLabel === undefined
    ? color
    : { ...color, legend: { invalid: missingLabel, ...legend } }
}

function withChannel(encoding: unknown, color: unknown): Entry | undefined {
  const rest = isRecord(encoding) ? encoding : {}
  return color === undefined && !isRecord(encoding)
    ? undefined
    : { ...rest, ...(color === undefined ? {} : { color }) }
}

/** A banner line for each `members` entry of a layer that is no text, which is
 * all any release wrote there; the upgrade drops it */
function strayMembers(
  list: 'marks' | 'distances',
  layers: unknown,
  members: readonly string[],
) {
  return (Array.isArray(layers) ? layers : []).flatMap((layer: unknown, i) =>
    isRecord(layer)
      ? members
          .filter(m => layer[m] !== undefined && typeof layer[m] !== 'string')
          .map(
            m =>
              `${list}[${i}] was saved with a ${m} the view does not read, and opens without it`,
          )
      : [],
  )
}

// 1.24 `style` and string `color`, 2.x string `legend` and plural types
function upgradedLayer({ style, color, legend, ...rest }: Entry): Entry {
  const written = isRecord(rest.encoding) ? rest.encoding.color : undefined
  const base =
    written ?? (typeof color === 'string' ? { value: color } : undefined)
  const named =
    typeof legend !== 'string'
      ? base
      : base === undefined
        ? { value: DEFAULT_MARK_COLOR, name: legend }
        : isRecord(base) && base.field === undefined
          ? { ...base, name: legend }
          : base
  const mark = rest.mark ?? style
  const encoding = withChannel(rest.encoding, upgradedChannel(named))
  return {
    ...rest,
    ...(mark === undefined
      ? {}
      : {
          mark:
            typeof mark === 'string' ? (SINGULAR_MARKS[mark] ?? mark) : mark,
        }),
    ...(encoding ? { encoding } : {}),
    ...(rest.filter === undefined
      ? {}
      : { filter: upgradedFilter(rest.filter) }),
  }
}

function textMark({ site, structure, encoding }: Entry, label: string) {
  const color =
    isRecord(encoding) && isRecord(encoding.color) ? encoding.color : undefined
  return {
    site,
    ...(structure === undefined ? {} : { structure }),
    mark: 'text',
    encoding: {
      text: { value: label },
      ...(typeof color?.value === 'string'
        ? { color: { value: color.value } }
        : {}),
    },
  }
}

// 2.x `label` as the text mark it is, a `none` mark as that text alone
function upgradedMarks(marks: unknown) {
  if (!Array.isArray(marks)) {
    return marks
  }
  const layers = marks.map(m => (isRecord(m) ? upgradedLayer(m) : m))
  return [
    ...layers.flatMap(m => {
      if (!isRecord(m)) {
        return [m]
      }
      const { label, ...mark } = m
      return mark.mark === 'none'
        ? typeof label === 'string' && label.trim() !== ''
          ? [textMark(mark, label)]
          : []
        : [mark]
    }),
    ...layers.flatMap(m =>
      isRecord(m) &&
      m.mark !== 'none' &&
      typeof m.label === 'string' &&
      m.label.trim() !== ''
        ? [textMark(m, m.label)]
        : [],
    ),
  ]
}

// 1.x `surface: { opacity }`
function upgradedSurface(surface: unknown) {
  if (!isRecord(surface) || surface.opacity === undefined) {
    return surface
  }
  const { opacity, ...rest } = surface
  return { ...rest, encoding: { opacity: { value: opacity } } }
}

// 2.x `hidden`
function upgradedStructure(structure: unknown) {
  if (!isRecord(structure)) {
    return structure
  }
  const { hidden, ...rest } = structure
  return {
    ...rest,
    ...(hidden === true && rest.show === undefined ? { show: false } : {}),
    ...(rest.filter === undefined
      ? {}
      : { filter: upgradedFilter(rest.filter) }),
  }
}

function upgradedStep(step: unknown) {
  return isRecord(step) && isRecord(step.from) && step.from.filter !== undefined
    ? {
        ...step,
        from: { ...step.from, filter: upgradedFilter(step.from.filter) },
      }
    : step
}

// 2.x `colorScheme`; a 1.36 flat `color` is named for the banner, not read
function upgradedColor({ color, colorScheme, encoding, transform }: Entry) {
  const field =
    typeof colorScheme === 'string' && Object.hasOwn(SCHEME_FIELDS, colorScheme)
      ? SCHEME_FIELDS[colorScheme]
      : undefined
  const given = isRecord(encoding) ? encoding : undefined
  return {
    encoding:
      given === undefined && field !== undefined
        ? { color: { field } }
        : given === undefined
          ? encoding
          : { ...given, color: upgradedChannel(given.color) },
    transform: Array.isArray(transform)
      ? transform.map(upgradedStep)
      : transform,
    notices:
      color !== undefined && encoding === undefined
        ? [
            'The color this view was saved with is a 1.36 spelling the view no longer reads; choose a color again',
          ]
        : [],
  }
}

/** A saved ProteinView in the current spelling, with a banner line for what
 * could not be carried over. */
export function upgradeSnapshot({
  color,
  colorScheme,
  encoding,
  transform,
  ...snapshot
}: Entry) {
  const upgraded = upgradedColor({ color, colorScheme, encoding, transform })
  return {
    snapshot: {
      ...snapshot,
      ...(upgraded.encoding === undefined
        ? {}
        : { encoding: upgraded.encoding }),
      ...(upgraded.transform === undefined
        ? {}
        : { transform: upgraded.transform }),
      ...(Array.isArray(snapshot.structures)
        ? { structures: snapshot.structures.map(upgradedStructure) }
        : {}),
      ...(snapshot.marks === undefined
        ? {}
        : { marks: upgradedMarks(snapshot.marks) }),
      ...(Array.isArray(snapshot.distances)
        ? {
            distances: snapshot.distances.map(d =>
              isRecord(d) ? upgradedLayer(d) : d,
            ),
          }
        : {}),
      ...(snapshot.surface === undefined
        ? {}
        : { surface: upgradedSurface(snapshot.surface) }),
    },
    notices: [
      ...upgraded.notices,
      ...strayMembers('marks', snapshot.marks, ['color', 'legend', 'label']),
      ...strayMembers('distances', snapshot.distances, ['color', 'legend']),
    ],
  }
}
