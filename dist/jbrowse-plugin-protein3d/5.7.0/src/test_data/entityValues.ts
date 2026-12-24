import type { ColumnValues } from '../ProteinView/variantEffects'

/** The values a column places on an entity by label_seq_id; throws on ones
 * keyed by site, which a test of the alignment's never expects. */
export function entityValues<V>(column: ColumnValues<V> | undefined) {
  if (column && 'bySite' in column) {
    throw new Error('expected values placed on an entity, got values by site')
  }
  return column
}
