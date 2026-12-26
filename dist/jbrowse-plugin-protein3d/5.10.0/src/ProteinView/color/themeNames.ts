export const PROTEIN_COLOR_THEME = 'protein-color'

/**
 * The theme a field paints through: its own where Mol* must compute a
 * property for it first, so only those fields attach one.
 */
export function proteinColorThemeOf(field: string) {
  return field === 'secondaryStructure'
    ? 'protein-color-secondary-structure'
    : field === 'plddt'
      ? 'protein-color-plddt'
      : PROTEIN_COLOR_THEME
}
