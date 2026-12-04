import {
  LINK_PX,
  isDepthLinear,
  nodeThickness,
} from '@jbrowse/bandage-core/grammar/channels'
import { graphSpecOf } from '@jbrowse/bandage-core/grammar/read'
import { UNIFORM_COLOR } from '@jbrowse/bandage-core/grammar/scale'
import { BOX_MODES } from '@jbrowse/bandage-core/grammar/spec'

import { overlaid } from './specPath'

import type {
  ColorChannel,
  FoldStep,
  GraphSpec,
  NodeNumberField,
  NumberChannel,
  SiteSpan,
  TransformStep,
} from '@jbrowse/bandage-core/grammar/spec'

export const THREADS: FoldStep = { type: 'fold', threshold: 'auto' }
export const MERGE: TransformStep = { type: 'merge' }

export const isBoxMode = (mode: string | undefined) =>
  BOX_MODES.some(box => box === mode)

export const foldOf = (spec: GraphSpec) =>
  spec.transform?.find((step): step is FoldStep => step.type === 'fold')

// The transform with its fold step replaced, or dropped where `fold` is
// undefined, the other steps kept in their order
export function transformWith(
  transform: readonly TransformStep[] | undefined,
  fold: FoldStep | undefined,
) {
  const rest = (transform ?? []).filter(step => step.type !== 'fold')
  return fold ? [fold, ...rest] : rest
}

const STEP_ORDER: readonly TransformStep['type'][] = [
  'fold',
  'merge',
  'unstrand',
]

// the steps in the order the grammar runs them
export const stepsInOrder = (steps: readonly TransformStep[]) =>
  steps.toSorted(
    (a, b) => STEP_ORDER.indexOf(a.type) - STEP_ORDER.indexOf(b.type),
  )

// Bandage's thick nodes, every one as wide, and its thin links
const BANDAGE_NODES: NumberChannel<NodeNumberField> = { value: 12 }
const BANDAGE_LINKS = { value: LINK_PX }

// What a GGV track or view draws where it has not been told otherwise, which
// it states in the spec it keeps and shares, so the spec draws the same in
// any host: a walk file's haplotypes folded to threads, which core draws thick
// where there are walks to count, or under no fold Bandage's 12 px nodes, a
// tube map's chains merged, and a track's drawing framed by the view
export function ggvDefaults(mode: string | undefined, bandage: boolean) {
  const spec: GraphSpec = isBoxMode(mode)
    ? { transform: [MERGE], frame: 'view' }
    : bandage
      ? {
          transform: [],
          frame: 'view',
          nodes: { encoding: { strokeWidth: BANDAGE_NODES } },
          links: { encoding: { strokeWidth: BANDAGE_LINKS } },
        }
      : { transform: [THREADS], frame: 'view' }
  return spec
}

// `stated` with GGV's defaults where it states none, whole
export function ggvSpec(stated: GraphSpec) {
  const bandage = stated.transform !== undefined && !foldOf(stated)
  return graphSpecOf(
    overlaid(ggvDefaults(stated.layout?.mode, bandage), stated),
  )
}

export const isAutoColor = (color: ColorChannel | undefined) =>
  color?.field === undefined && color?.value === undefined

export const sitesOpen = (spec: GraphSpec) => foldOf(spec)?.sites === 'open'

export function openSitesOf(spec: GraphSpec): readonly SiteSpan[] {
  const sites = foldOf(spec)?.sites
  return typeof sites === 'object' ? sites : []
}

// the bp a stated fold folds under, where it states one
export function foldBpOf(spec: GraphSpec) {
  const threshold = foldOf(spec)?.threshold
  return typeof threshold === 'number' ? threshold : undefined
}

// the thickness the spec states for nodes
export const statedThickness = (spec: GraphSpec) =>
  nodeThickness(spec.nodes?.encoding?.strokeWidth)

// The spec as GGV draws it on a graph, before core fills its defaults: a
// tube map's boxes left clear beside reads, the ramp's region, and only the
// width channel the layout's marks take
export function drawnSpec(
  spec: GraphSpec,
  { clearBoxes, region }: { clearBoxes: boolean; region?: string },
): GraphSpec {
  const boxes = isBoxMode(spec.layout?.mode)
  const encoding = spec.nodes?.encoding
  return {
    ...spec,
    ...(region && !spec.data?.region ? { data: { ...spec.data, region } } : {}),
    nodes: {
      ...spec.nodes,
      encoding: {
        ...encoding,
        ...(clearBoxes ? { color: { value: UNIFORM_COLOR } } : {}),
        strokeWidth: boxes ? undefined : encoding?.strokeWidth,
        width: boxes ? encoding?.width : undefined,
      },
    },
  }
}

// whether node widths, as drawn, count the haplotypes through each node
export const widthsCountHaplotypes = (spec: GraphSpec) =>
  isDepthLinear(spec.nodes?.encoding?.strokeWidth)
