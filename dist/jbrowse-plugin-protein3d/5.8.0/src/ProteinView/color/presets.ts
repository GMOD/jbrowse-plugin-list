import { presetOf } from '../../vendor/jbrowse-color/colorScale'

import type {
  ColorSlots,
  FieldPresets,
} from '../../vendor/jbrowse-color/colorScale'

/**
 * Mol*'s residue-name, secondary-structure and molecule-type colors and
 * AlphaFold's pLDDT bands, which Mol* paints, as the plugin's presets read
 * them; a test holds them to Mol*'s own tables.
 */
export const MOLSTAR_RESIDUE_NAME_COLORS = {
  ALA: '#8cff8c',
  ARG: '#00007c',
  ASN: '#ff7c70',
  ASP: '#a00042',
  CYS: '#ffff70',
  GLN: '#ff4c4c',
  GLU: '#660000',
  GLY: '#eeeeee',
  HIS: '#7070ff',
  ILE: '#004c00',
  LEU: '#455e45',
  LYS: '#4747b8',
  MET: '#b8a042',
  PHE: '#534c52',
  PRO: '#525252',
  SER: '#ff7042',
  THR: '#b84c00',
  TRP: '#4f4600',
  TYR: '#8c704c',
  VAL: '#ff8cff',
  A: '#dc143c',
  G: '#32cd32',
  I: '#9acd32',
  C: '#ffd700',
  T: '#4169e1',
  U: '#40e0d0',
  DA: '#dc143c',
  DG: '#32cd32',
  DI: '#9acd32',
  DC: '#ffd700',
  DT: '#4169e1',
  DU: '#40e0d0',
  APN: '#dc143c',
  GPN: '#32cd32',
  CPN: '#ffd700',
  TPN: '#4169e1',
} as const

export const MOLSTAR_UNKNOWN_RESIDUE_NAME_COLOR = '#ff00ff'

export const MOLSTAR_SECONDARY_STRUCTURE_COLORS = {
  alphaHelix: '#ff0080',
  threeTenHelix: '#a00080',
  piHelix: '#600080',
  betaStrand: '#ffc800',
  turn: '#00b266',
  bend: '#66d8c9',
  coil: '#ffffff',
  dna: '#ae00fe',
  rna: '#fd0162',
  carbohydrate: '#a6a6fa',
} as const

export const MOLSTAR_MOLECULE_TYPE_COLORS = {
  protein: '#beaed4',
  DNA: '#bf5b17',
  RNA: '#fdc086',
  PNA: '#42a49a',
  saccharide: '#7fc97f',
  water: '#386cb0',
  ion: '#f0027f',
} as const

export const MOLSTAR_DEFAULT_MOLECULE_TYPE_COLOR = '#ffff99'

export const PLDDT_COLORS = ['#ff7d45', '#ffdb13', '#65cbf3', '#0053d6']

export const MOLECULE_TYPE_DOMAIN = [
  ...Object.keys(MOLSTAR_MOLECULE_TYPE_COLORS),
  'lipid',
  'other',
  'unknown',
]

/** One of the view's own fields, the residue table's columns. */
export interface ViewField {
  /** the color menu's name for it */
  label: string
  kind: 'number' | 'string'
  /** why `valid` tests nothing on it */
  valued?: string
  /** its values come through the alignment, so it reads nothing until they
   * arrive */
  placed?: true
  /** why a filter does not read it */
  unfiltered?: string
  /** a launch or a session names it; the color menu lists it not */
  unlisted?: true
}

/**
 * The view's own fields, each a residue or structure property, which the
 * color, a structure's `filter` and a mark's read alike. `residue` is the
 * author residue number (`auth_seq_id`) a paper cites and `marks` address,
 * `chain` the author chain id (`auth_asym_id`), `residueCitation` the residue
 * as a paper cites it, its one-letter code and author number (`R248`), and
 * `position` the 1-based position on the transcript's protein a `values`
 * lookup keys on, missing off the alignment.
 */
export const PROTEIN_FIELDS = {
  plddt: { label: 'pLDDT confidence (AlphaFold)', kind: 'number' },
  chain: { label: 'Chain', kind: 'string', valued: 'chain is never missing' },
  structure: {
    label: 'Structure',
    kind: 'string',
    unfiltered:
      "structure is a color field: a structure's filter reads its own residues, and a mark names its structure with structure",
  },
  secondaryStructure: {
    label: 'Secondary structure',
    kind: 'string',
    valued:
      'secondaryStructure names every residue of a polymer and says nothing of a ligand',
  },
  hydrophobicity: { label: 'Hydrophobicity (Kyte-Doolittle)', kind: 'number' },
  residueName: {
    label: 'Residue type',
    kind: 'string',
    valued: 'residueName is never missing',
  },
  bFactor: { label: 'B-factor / uncertainty', kind: 'number' },
  moleculeType: {
    label: 'Molecule type',
    kind: 'string',
    valued:
      'moleculeType is never missing; a type Mol* cannot tell reads unknown',
  },
  mappedChain: {
    label: 'Mapped chain',
    kind: 'string',
    valued: 'mappedChain is never missing',
  },
  exon: { label: 'Exon', kind: 'number', placed: true },
  residue: {
    label: 'Residue number',
    kind: 'number',
    valued: 'residue is never missing',
    unlisted: true,
  },
  residueCitation: {
    label: 'Residue as cited',
    kind: 'string',
    valued:
      'residueCitation names every protein residue and says nothing of anything else',
    unlisted: true,
  },
  position: {
    label: 'Transcript position',
    kind: 'number',
    placed: true,
    unlisted: true,
  },
} as const satisfies Record<string, ViewField>

export type ProteinField = keyof typeof PROTEIN_FIELDS

export function isProteinField(field: unknown): field is ProteinField {
  return typeof field === 'string' && Object.hasOwn(PROTEIN_FIELDS, field)
}

export function viewField(field: ProteinField) {
  const spec: ViewField = PROTEIN_FIELDS[field]
  return spec
}

/** The fields the color menu lists, in its order. */
export const MENU_FIELDS = Object.keys(PROTEIN_FIELDS)
  .filter(isProteinField)
  .filter(field => !viewField(field).unlisted)

/** The ends a ramp over a bounded field takes while the color leaves them unset. */
export const FIELD_ENDS: Partial<
  Record<ProteinField, readonly [number, number]>
> = { plddt: [0, 100], hydrophobicity: [-4.5, 4.5] }

/**
 * Each field's preset in the host's form: the scale it paints through while
 * `scale.type` is unset, and the members that scale and its key read while
 * the color leaves them unwritten.
 */
export const PROTEIN_FIELD_PRESETS = {
  plddt: {
    scale: {
      type: 'threshold',
      domain: ['50', '70', '90'],
      range: PLDDT_COLORS,
      names: [
        'Very low (< 50)',
        'Low (50–70)',
        'Confident (70–90)',
        'Very high (≥ 90)',
      ],
    },
    legend: { title: 'AlphaFold per-residue confidence (pLDDT)' },
  },
  chain: { scale: { type: 'ordinal' }, legend: { title: 'Chain' } },
  structure: { scale: { type: 'ordinal' }, legend: { title: 'Structure' } },
  secondaryStructure: {
    scale: {
      type: 'ordinal',
      domain: Object.keys(MOLSTAR_SECONDARY_STRUCTURE_COLORS),
      range: Object.values(MOLSTAR_SECONDARY_STRUCTURE_COLORS),
      names: [
        'α-helix',
        '3₁₀-helix',
        'π-helix',
        'β-strand',
        'Turn',
        'Bend',
        'Coil',
        'DNA',
        'RNA',
        'Carbohydrate',
      ],
    },
    legend: { title: 'Secondary structure' },
    closed: true,
  },
  hydrophobicity: {
    scale: {
      type: 'linear',
      domainMin: -4.5,
      domainMax: 4.5,
      domainMid: 0,
      range: ['#3366cc', '#f7f7f7', '#e68c28'],
      names: ['Hydrophilic', 'Hydrophobic'],
    },
    legend: { title: 'Kyte-Doolittle hydrophobicity' },
  },
  residueName: {
    scale: {
      type: 'ordinal',
      domain: Object.keys(MOLSTAR_RESIDUE_NAME_COLORS),
      range: Object.values(MOLSTAR_RESIDUE_NAME_COLORS),
      unknown: MOLSTAR_UNKNOWN_RESIDUE_NAME_COLOR,
    },
    legend: { title: 'Residue type' },
  },
  bFactor: { scale: { type: 'linear' }, legend: { title: 'B-factor' } },
  moleculeType: {
    scale: {
      type: 'ordinal',
      domain: MOLECULE_TYPE_DOMAIN,
      range: MOLECULE_TYPE_DOMAIN.map(
        type =>
          Object.entries(MOLSTAR_MOLECULE_TYPE_COLORS).find(
            ([name]) => name === type,
          )?.[1] ?? MOLSTAR_DEFAULT_MOLECULE_TYPE_COLOR,
      ),
      names: [
        'Protein',
        'DNA',
        'RNA',
        'PNA',
        'Saccharide',
        'Water',
        'Ion',
        'Lipid',
        'Other',
        'Unknown',
      ],
    },
    legend: { title: 'Molecule type' },
    missing: 'unknown',
    closed: true,
  },
  mappedChain: {
    scale: {
      type: 'ordinal',
      domain: ['mapped', 'ligand', 'other'],
      range: ['#377eb8', '#f28e2b', '#cccccc'],
      names: ['Mapped chain', 'Ligand', 'Other'],
    },
    legend: { title: 'Mapped chain' },
    closed: true,
  },
  exon: { scale: { type: 'ordinal' }, legend: { title: 'Exon' } },
  residue: { scale: { type: 'linear' }, legend: { title: 'Residue number' } },
  residueCitation: {
    scale: { type: 'ordinal' },
    legend: { title: 'Residue as cited' },
  },
  position: {
    scale: { type: 'linear' },
    legend: { title: 'Transcript position' },
  },
} as const satisfies FieldPresets & Record<ProteinField, unknown>

/** The values a field of names takes where its preset names them all, so a
 * predicate naming another passes no residue. */
export function fieldLevels(field: string) {
  const preset = isProteinField(field)
    ? PROTEIN_FIELD_PRESETS[field]
    : undefined
  return preset && 'closed' in preset ? preset.scale.domain : undefined
}

/**
 * `presets` with the color's field's preset `range` and `unknown` left out
 * where the color writes a `scheme` and no `range`: the scheme the reader
 * asked for wins over the preset's default colors, as a written `range`
 * would.
 */
export function presetsUnderScheme(
  color: ColorSlots | undefined,
  presets: FieldPresets,
): FieldPresets {
  const field = color?.field ?? ''
  const preset = presetOf(presets, field)
  const { range, unknown: _unknown, ...scale } = preset.scale
  return range?.length &&
    color?.scale?.scheme !== undefined &&
    !color.scale.range?.length
    ? { ...presets, [field]: { ...preset, scale } }
    : presets
}

/** The AlphaFold confidence band a pLDDT falls in, as the pLDDT key names it */
export function plddtBand(plddt: number) {
  const { domain, names } = PROTEIN_FIELD_PRESETS.plddt.scale
  const band = domain.filter(cut => plddt >= Number(cut)).length
  return names[band] ?? ''
}
