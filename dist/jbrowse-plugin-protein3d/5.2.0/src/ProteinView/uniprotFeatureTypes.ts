import type { ColorSlots } from '../vendor/jbrowse-color/colorScale'

/**
 * UniProt's feature types in its entry page's order (function, topology,
 * processing, PTMs, family, sequence, structure), each with its color. The 3D
 * view's feature bars and the 1D view's UniProt features track both paint
 * through this object, and the 1D view stacks its sections in `domain` order.
 * Signal, Calcium binding and Nucleotide binding are types older entries
 * still carry. A feature a few residues wide (a site, a modified residue)
 * takes a saturated hue and a span (Region, Chain, Compositional bias) a pale
 * one, since a 6 px bar in a pale hue is lost against the track.
 */
export const UNIPROT_FEATURE_COLOR = {
  field: 'type',
  scale: {
    type: 'ordinal',
    domain: [
      'Domain',
      'Repeat',
      'Zinc finger',
      'DNA binding',
      'Calcium binding',
      'Nucleotide binding',
      'Region',
      'Coiled coil',
      'Motif',
      'Compositional bias',
      'Active site',
      'Binding site',
      'Site',
      'Topological domain',
      'Transmembrane',
      'Intramembrane',
      'Signal',
      'Signal peptide',
      'Transit peptide',
      'Propeptide',
      'Peptide',
      'Initiator methionine',
      'Chain',
      'Modified residue',
      'Lipidation',
      'Glycosylation',
      'Disulfide bond',
      'Cross-link',
      'Natural variant',
      'Mutagenesis',
      'Alternative sequence',
      'Sequence conflict',
      'Helix',
      'Beta strand',
      'Turn',
    ],
    range: [
      '#1f77b4',
      '#7f7f7f',
      '#e377c2',
      '#ff7f0e',
      '#fd8d3c',
      '#74c476',
      '#aec7e8',
      '#c5b0d5',
      '#bcbd22',
      '#f7b6d2',
      '#d62728',
      '#9467bd',
      '#8c564b',
      '#dbdb8d',
      '#2ca02c',
      '#9edae5',
      '#ffbb78',
      '#ffbb78',
      '#ff9896',
      '#98df8a',
      '#6baed6',
      '#ce6dbd',
      '#c7c7c7',
      '#17becf',
      '#637939',
      '#393b79',
      '#c49c94',
      '#8c6d31',
      '#de9ed6',
      '#ad494a',
      '#e7969c',
      '#b5cf6b',
      '#e7ba52',
      '#6b6ecf',
      '#d6616b',
    ],
    unknown: '#999999',
  },
  legend: { title: 'UniProt feature type' },
} as const satisfies ColorSlots

/**
 * Every feature type UniProt's GFF writes: the colored ones, and the four it
 * writes that the strip leaves uncolored. A `uniprot` lookup's `type`
 * predicate is checked against it, so `Active Site` is refused as a typo while
 * SELENOP's `Non-standard residue` passes.
 */
export const UNIPROT_FEATURE_TYPES = [
  ...UNIPROT_FEATURE_COLOR.scale.domain,
  'Non-standard residue',
  'Non-terminal residue',
  'Non-adjacent residues',
  'Sequence uncertainty',
] as const
