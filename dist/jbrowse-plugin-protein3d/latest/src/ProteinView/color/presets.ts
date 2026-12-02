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

/**
 * The view's own fields, each a residue or structure property, with the
 * name its color menu shows.
 */
export const PROTEIN_FIELDS = {
  plddt: 'pLDDT confidence (AlphaFold)',
  chain: 'Chain',
  structure: 'Structure',
  secondaryStructure: 'Secondary structure',
  hydrophobicity: 'Hydrophobicity (Kyte-Doolittle)',
  residueName: 'Residue type',
  bFactor: 'B-factor / uncertainty',
  moleculeType: 'Molecule type',
  mappedChain: 'Mapped chain',
  alignmentDomain: 'Domains from the alignment',
  exon: 'Exon',
} as const

export type ProteinField = keyof typeof PROTEIN_FIELDS

/** The ends a ramp over a bounded field takes while the color leaves them unset. */
export const FIELD_ENDS: Partial<
  Record<ProteinField, readonly [number, number]>
> = { plddt: [0, 100] }

export function isProteinField(field: unknown): field is ProteinField {
  return typeof field === 'string' && Object.hasOwn(PROTEIN_FIELDS, field)
}

/** The fields the color reads off the residues itself: the menu's, the
 * author residue number and the transcript position, which a launch or a
 * session names. */
export function isColorField(field: unknown) {
  return isProteinField(field) || field === 'residue' || field === 'position'
}

/**
 * Each field's preset in the host's form: the scale it paints through while
 * `scale.type` is unset, and the members that scale and its key read while
 * the color leaves them unwritten. `alignmentDomain`'s values and colors are
 * the connected alignment's, which the view fills in (`viewPresets`).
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
  alignmentDomain: {
    scale: { type: 'ordinal' },
    legend: { title: 'Domains from the alignment' },
  },
  exon: { scale: { type: 'ordinal' }, legend: { title: 'Exon' } },
  residue: { scale: { type: 'linear' }, legend: { title: 'Residue number' } },
  position: {
    scale: { type: 'linear' },
    legend: { title: 'Transcript position' },
  },
} as const satisfies FieldPresets & Record<ProteinField, unknown>

/**
 * `presets` with the color's field's preset `range` left out where the color
 * writes a `scheme` and no `range`: the scheme the reader asked for wins over
 * the preset's default colors, as a written `range` would.
 */
export function presetsUnderScheme(
  color: ColorSlots | undefined,
  presets: FieldPresets,
): FieldPresets {
  const field = color?.field ?? ''
  const preset = presetOf(presets, field)
  const { range, ...scale } = preset.scale
  return range?.length &&
    color?.scale?.scheme !== undefined &&
    !color.scale.range?.length
    ? { ...presets, [field]: { ...preset, scale } }
    : presets
}
