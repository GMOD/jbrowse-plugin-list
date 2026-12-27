import { isRecord } from '../LaunchProteinView/utils/isRecord'
import { settingRefusals } from './color/setting'
import { isFieldPredicate } from './fieldPredicates'
import { isSuperposeOn } from './superposeOn'

import type { ColorChannel } from './color/setting'
import type { FigurePart } from './markProblems'
import type { DistanceMeasurement } from './measurements'
import type { MarkDef, ResidueMark } from './residueMarks'
import type { SavedCamera } from './savedCamera'
import type { SuperposeOn } from './superposeOn'
import type { ProteinSurface } from './surface'

/** The figure properties as the view stores them. */
// a type, not an interface, so it reads as a Record of its keys
export type StoredFigure = {
  camera?: SavedCamera
  surface?: ProteinSurface
  marks?: ResidueMark[]
  distances?: DistanceMeasurement[]
  silhouettes?: FigurePart
  occlusion?: FigurePart
  superposeOn?: SuperposeOn
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x)
}

function valueOf(channel: unknown) {
  const value = isRecord(channel) ? channel.value : channel
  return isFiniteNumber(value) ? { value } : undefined
}

function constantColor(color: unknown) {
  return isRecord(color) && typeof color.value === 'string'
    ? {
        value: color.value,
        ...(typeof color.name === 'string' ? { name: color.name } : {}),
      }
    : undefined
}

function isFieldColor(color: unknown): color is ColorChannel {
  return (
    isRecord(color) &&
    color.field !== undefined &&
    settingRefusals({ encoding: { color } }).length === 0
  )
}

function markDef(mark: unknown): MarkDef | undefined {
  const type = isRecord(mark) ? mark.type : mark
  const atoms = isRecord(mark) ? mark.atoms : undefined
  return type === 'sphere' || type === 'stick'
    ? atoms === 'sidechain'
      ? { type, atoms }
      : type
    : type === 'cartoon'
      ? type
      : undefined
}

function withEncoding<E extends object>(encoding: E) {
  return Object.keys(encoding).length > 0 ? { encoding } : {}
}

function storedMarkOf(entry: Record<string, unknown>): ResidueMark[] {
  const encoding = isRecord(entry.encoding) ? entry.encoding : {}
  const color = constantColor(encoding.color)
  const size = valueOf(encoding.size)
  const constant = {
    ...(color ? { color } : {}),
    ...(size ? { size } : {}),
  }
  const placed = {
    ...(isFiniteNumber(entry.structure) ? { structure: entry.structure } : {}),
  }
  const mark = markDef(entry.mark)
  const geometry = mark === undefined ? {} : { mark }
  const text = isRecord(encoding.text) ? encoding.text.value : undefined
  const field = isRecord(encoding.text) ? encoding.text.field : undefined
  // a mark with a filter writes a field or a value, a site mark a value
  const written =
    typeof field === 'string'
      ? { field }
      : typeof text === 'string'
        ? { value: text }
        : undefined
  const filter =
    Array.isArray(entry.filter) && entry.filter.every(isFieldPredicate)
      ? entry.filter
      : undefined
  return filter && entry.mark === 'text'
    ? written
      ? [
          {
            filter,
            ...placed,
            mark: 'text',
            encoding: { text: written, ...constant },
          },
        ]
      : []
    : filter
      ? [
          {
            filter,
            ...placed,
            ...geometry,
            ...withEncoding({
              ...(isFieldColor(encoding.color)
                ? { color: encoding.color }
                : color
                  ? { color }
                  : {}),
              ...(size ? { size } : {}),
            }),
          },
        ]
      : typeof entry.site !== 'string'
        ? []
        : entry.mark === 'text'
          ? typeof text === 'string'
            ? [
                {
                  site: entry.site,
                  ...placed,
                  mark: 'text',
                  encoding: { text: { value: text }, ...constant },
                },
              ]
            : []
          : [
              {
                site: entry.site,
                ...placed,
                ...geometry,
                ...withEncoding(constant),
              },
            ]
}

function storedDistanceOf(
  entry: Record<string, unknown>,
): DistanceMeasurement[] {
  const encoding = isRecord(entry.encoding) ? entry.encoding : {}
  const color = constantColor(encoding.color)
  const strokeWidth = valueOf(encoding.strokeWidth)
  return typeof entry.a === 'string' && typeof entry.b === 'string'
    ? [
        {
          a: entry.a,
          b: entry.b,
          ...(isFiniteNumber(entry.structure)
            ? { structure: entry.structure }
            : {}),
          ...withEncoding({
            ...(color ? { color: { value: color.value } } : {}),
            ...(strokeWidth ? { strokeWidth } : {}),
          }),
        },
      ]
    : []
}

function storedSurfaceOf(surface: unknown): ProteinSurface | undefined {
  const encoding =
    isRecord(surface) && isRecord(surface.encoding) ? surface.encoding : {}
  const opacity = valueOf(encoding.opacity)
  return isRecord(surface)
    ? {
        ...(typeof surface.show === 'boolean' ? { show: surface.show } : {}),
        ...(opacity ? { encoding: { opacity } } : {}),
      }
    : undefined
}

function triple(x: unknown): [number, number, number] | undefined {
  const [a, b, c]: unknown[] = Array.isArray(x) ? x : []
  return isFiniteNumber(a) && isFiniteNumber(b) && isFiniteNumber(c)
    ? [a, b, c]
    : undefined
}

function storedCameraOf(camera: unknown): SavedCamera | undefined {
  const { position, target, up, radius, mode } = isRecord(camera) ? camera : {}
  const [p, t, u] = [triple(position), triple(target), triple(up)]
  return p && t && u
    ? {
        position: p,
        target: t,
        up: u,
        ...(isFiniteNumber(radius) ? { radius } : {}),
        ...(mode === 'perspective' || mode === 'orthographic' ? { mode } : {}),
      }
    : undefined
}

function storedPartOf(part: unknown): FigurePart | undefined {
  return typeof part === 'boolean'
    ? { show: part }
    : isRecord(part)
      ? typeof part.show === 'boolean'
        ? { show: part.show }
        : {}
      : undefined
}

function listOf<T>(
  list: unknown,
  stored: (entry: Record<string, unknown>) => T[],
) {
  return Array.isArray(list)
    ? list.flatMap(entry => (isRecord(entry) ? stored(entry) : []))
    : undefined
}

/**
 * The figure properties a check passed, in the spelling the view stores:
 * each key `figure` holds, one given as undefined included, so a change that
 * clears a property says so. The check leaves the shorthands as written:
 * `occlusion: false` stored as it is would draw, since `partDrawn` reads `show`.
 */
export function storedFigureOf(figure: Record<string, unknown>): StoredFigure {
  const has = (key: string) => Object.hasOwn(figure, key)
  return {
    ...(has('camera') ? { camera: storedCameraOf(figure.camera) } : {}),
    ...(has('surface') ? { surface: storedSurfaceOf(figure.surface) } : {}),
    ...(has('marks') ? { marks: listOf(figure.marks, storedMarkOf) } : {}),
    ...(has('distances')
      ? { distances: listOf(figure.distances, storedDistanceOf) }
      : {}),
    ...(has('silhouettes')
      ? { silhouettes: storedPartOf(figure.silhouettes) }
      : {}),
    ...(has('occlusion') ? { occlusion: storedPartOf(figure.occlusion) } : {}),
    ...(has('superposeOn')
      ? {
          superposeOn: isSuperposeOn(figure.superposeOn)
            ? figure.superposeOn
            : undefined,
        }
      : {}),
  }
}
