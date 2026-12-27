import { featureDefaultColor } from '@jbrowse/core/ui/palette'
import { isGeneLikeType } from '@jbrowse/core/util'
import { MISCONFIGURED_COLOR } from '@jbrowse/core/util/color'
import {
  abgrToCssRgba,
  cssColorToABGR,
  featureBedColor,
} from '@jbrowse/core/util/colorBits'
import { universalPresetOf } from '@jbrowse/core/util/colorScale'
import { fieldReader } from '@jbrowse/core/util/fieldReader'
import { valueText } from '@jbrowse/core/util/groupKeys'
import { isJexl } from '@jbrowse/core/util/jexlStrings'
import { NOT_A_NUMBER_LABEL } from '@jbrowse/core/util/thresholdScale'
import {
  FEATURE_FIELD_PRESETS,
  colorFieldOf,
  featureColorEncoding,
  withPreset,
} from '@jbrowse/display-kit/colorConfigSchema'
import { rampEncodingOf, valueRampOf } from '@jbrowse/display-kit/valueRamp'

import type { TrackGene } from './geneFeatures'
import type {
  GeneColumn,
  MarkColorChannel,
} from '@jbrowse/bandage-core/grammar/spec'
import type { Feature } from '@jbrowse/core/util'
import type { JexlInstance } from '@jbrowse/core/util/jexlStrings'
import type { ColorSetting } from '@jbrowse/display-kit/colorConfigSchema'

type ColoredGene = Pick<TrackGene, 'features' | 'name'>

export interface GeneColorSource {
  // what bandage-core draws the genes by, none where they stay gold
  channel?: MarkColorChannel<GeneColumn>
  // a gene's text for the channel's field, null where its boxes are painted
  // several colours or one that can't be known
  textOf?: (gene: ColoredGene) => string | null
  problem?: string
}

// A box a feature track draws, and the feature a field is read off first: a
// part's transcript, or the box itself
interface Box {
  feature: Feature
  level: Feature
}

const CLEAVAGE_PRODUCTS = new Set([
  'mature_protein_region_of_cds',
  'signal_peptide_region_of_cds',
  'propeptide_region_of_cds',
  'mature_protein_region',
  'signal_peptide',
  'mat_peptide',
  'sig_peptide',
  'transit_peptide',
  'propeptide',
])

const typeOf = (f: Feature) => (f.get('type') ?? '').toLowerCase()
const childrenOf = (f: Feature) => f.get('subfeatures') ?? []
const isCds = (f: Feature) => typeOf(f) === 'cds'
const isUtr = (f: Feature) =>
  /(\b[35]?utr|_utr|untranslated[_\s]region)\b/.test(typeOf(f))
const isProduct = (f: Feature) => CLEAVAGE_PRODUCTS.has(typeOf(f))
const isPolyprotein = (f: Feature) => {
  const parts = childrenOf(f)
  return (
    parts.some(isProduct) &&
    (isCds(f) ||
      (parts.some(isCds) && parts.every(p => isCds(p) || isProduct(p))))
  )
}
const isProtein = (f: Feature) =>
  isCds(f) && childrenOf(f).some(isCds) && !isPolyprotein(f)

// JBrowse exports none of this: findGlyph, getSubparts and stackedChildren in
// plugins/features' RenderFeatureDataRPC, every transcript drawn
function boxesOf(feature: Feature, top = true): Box[] {
  const parts = childrenOf(feature)
  const proteins = parts.some(isProtein)
  if (isPolyprotein(feature)) {
    return parts.filter(isProduct).map(p => ({ feature: p, level: p }))
  }
  if (
    proteins ||
    parts.some(isPolyprotein) ||
    (top && parts.some(p => childrenOf(p).length > 0))
  ) {
    return parts
      .filter(
        p =>
          !proteins ||
          childrenOf(p).length > 0 ||
          isCds(p) ||
          isUtr(p) ||
          isGeneLikeType(typeOf(p)),
      )
      .flatMap(p => boxesOf(p, false))
  }
  const drawn = parts.some(isCds)
    ? parts.filter(p => isCds(p) || isUtr(p))
    : isCds(feature)
      ? []
      : parts.filter(p => !typeOf(p).endsWith('intron'))
  return drawn.length > 0
    ? drawn.map(p => ({ feature: p, level: feature }))
    : [{ feature, level: feature }]
}

// The boxes whose colour is the gene's: its UTRs only where it has nothing else
function geneBoxes(gene: Feature) {
  const boxes = boxesOf(gene)
  const solid = boxes.filter(box => !isUtr(box.feature))
  return solid.length > 0 ? solid : boxes
}

// What a field or an expression reads, undefined where it does not compile or
// throws on a feature, as JBrowse paints one
function safeReader(ref: string, jexl: JexlInstance) {
  let read: ((feature: Feature) => unknown) | undefined
  return (feature: Feature) => {
    try {
      read ??= fieldReader(ref, jexl)
      return read(feature)
    } catch {
      return undefined
    }
  }
}

function textReader(field: string, jexl: JexlInstance) {
  const read = safeReader(field, jexl)
  return (feature: Feature) => valueText(read(feature))
}

function nearest(feature: Feature, read: (feature: Feature) => string) {
  let text = ''
  for (
    let cur: Feature | undefined = feature;
    cur && text === '';
    cur = cur.parent?.()
  ) {
    text = read(cur)
  }
  return text
}

type BoxText = (box: Box, gene: ColoredGene) => string

// A field's text for a box: its transcript's, else its gene's, else its own
function boxTextReader(field: string, jexl: JexlInstance): BoxText {
  const read = textReader(field, jexl)
  return ({ feature, level }) => nearest(level, read) || read(feature)
}

// The text the first box gives, where every box's text paints one colour or is
// one text, whose colour the key says is not known
const oneColor =
  (textOf: BoxText, paint: (text: string) => number | string | undefined) =>
  (gene: ColoredGene) => {
    const texts = new Set(
      gene.features.flatMap(geneBoxes).map(box => textOf(box, gene)),
    )
    const [first = ''] = texts
    const colors = new Set(Array.from(texts, paint))
    return texts.size > 1 && (colors.size > 1 || colors.has(undefined))
      ? null
      : first
  }

// a key names what an expression reads only as its title says
const keyLegend = (field: string, title: string | undefined, other: string) =>
  isJexl(field)
    ? { title: title ?? other, invalid: 'no value' }
    : title
      ? { title }
      : {}

const coreColor = (css: string) => abgrToCssRgba(cssColorToABGR(css))

/**
 * A feature track's colour setting as JBrowse paints it on genes, or undefined
 * where it sets none or its colours follow the values the track has loaded.
 * `title` heads the key where no plain field names it.
 */
export function geneColor(
  setting: ColorSetting,
  title: string,
  jexl: JexlInstance,
  textOf = boxTextReader(setting.field, jexl),
): GeneColorSource | undefined {
  const { field, scale } = setting
  const { legend } = withPreset(setting, FEATURE_FIELD_PRESETS)
  const encoding = featureColorEncoding(setting)
  const classes = colorFieldOf(encoding)
  const ramp = rampEncodingOf(encoding)
  const painted = (cssOf: BoxText): GeneColorSource => ({
    channel: {
      field: 'color',
      scale: { type: 'identity' },
      legend: { title: legend.title ?? title },
    },
    textOf: oneColor(
      (box, gene) => coreColor(cssOf(box, gene)),
      css => css,
    ),
  })
  if (classes) {
    // a preset's levels keep their colours where the written domain omits them
    const domain = [
      ...new Set([
        ...classes.domain,
        ...(classes.closed
          ? [NOT_A_NUMBER_LABEL]
          : (universalPresetOf(field)?.scale.domain ?? [])),
      ]),
    ].filter(key => key !== '' && !classes.unknown?.paints(key))
    const known = new Set(['', ...domain])
    return domain.length === 0
      ? undefined
      : {
          channel: {
            field,
            scale: {
              type: 'ordinal',
              domain,
              range: domain.map(key => coreColor(classes.color(key))),
              names: domain.map(classes.label),
              ...(classes.unknown
                ? { unknown: coreColor(classes.unknown.color) }
                : {}),
              invalid: coreColor(classes.color('')),
            },
            legend: keyLegend(field, legend.title, title),
          },
          textOf: oneColor(
            (box, gene) => classes.key(textOf(box, gene)),
            key =>
              known.has(key) || classes.unknown
                ? cssColorToABGR(classes.color(key))
                : undefined,
          ),
        }
  }
  if (ramp) {
    const { domainMin, domainMax } = ramp
    const { colorOf } = valueRampOf(ramp, [])
    return domainMin === undefined || domainMax === undefined
      ? undefined
      : painted((box, gene) => colorOf(textOf(box, gene)))
  }
  if (typeof encoding === 'string') {
    if (!isJexl(encoding)) {
      return { channel: { value: coreColor(encoding) } }
    }
    const read = safeReader(encoding, jexl)
    return painted(
      ({ feature }) => (read(feature) ?? MISCONFIGURED_COLOR) as string,
    )
  }
  const own = field
    ? textReader(field, jexl)
    : (f: Feature) => featureBedColor(f, true) ?? ''
  return scale.type === 'identity'
    ? painted(({ feature }) => nearest(feature, own) || featureDefaultColor)
    : undefined
}

function compileError({ field, value }: ColorSetting, jexl: JexlInstance) {
  try {
    fieldReader(field || (value ?? ''), jexl)
    return undefined
  } catch (e) {
    return String(e)
  }
}

/**
 * `genes.encoding.color` as the graph's own spec states it: a feature track's
 * colour setting, but `gene` is a gene's name where it has no such attribute,
 * and a field with no scale takes hues hashed from its values. Undefined where
 * it states nothing that paints.
 */
export function statedGeneColor(
  setting: ColorSetting,
  jexl: JexlInstance,
): GeneColorSource | undefined {
  const { field, scale, legend } = setting
  const error = compileError(setting, jexl)
  if (error) {
    return {
      problem: `genes.encoding.color does not compile, so the genes are outlined in gold: ${error}`,
    }
  }
  const read = boxTextReader(field, jexl)
  const textOf: BoxText =
    field === 'gene' ? (box, gene) => read(box, gene) || gene.name : read
  const source = geneColor(setting, 'gene colors', jexl, textOf)
  const listsColors = scale.range.length > 0 || scale.scheme !== undefined
  return source || !field
    ? source
    : listsColors || rampEncodingOf(featureColorEncoding(setting))
      ? {
          problem:
            'genes.encoding.color states no scale.domain, or domainMin and domainMax for a ramp, so its colours would follow the genes loaded: they are outlined in gold',
        }
      : {
          channel: {
            field,
            legend: keyLegend(field, legend.title, 'gene colors'),
          },
          textOf: oneColor(textOf, text => text),
        }
}

export function withColorValue(
  genes: TrackGene[],
  source: GeneColorSource | undefined,
): TrackGene[] {
  const field = source?.channel?.field
  const textOf = source?.textOf
  return field === undefined || !textOf
    ? genes
    : genes.map(gene => ({ ...gene, fields: { [field]: textOf(gene) } }))
}
