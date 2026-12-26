// https://www.uniprot.org/help/accession_numbers, with the `-2` suffix that
// names an isoform
const UNIPROT_ACCESSION =
  /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-\d+)?$/

export function isUniProtAccession(text: string) {
  return UNIPROT_ACCESSION.test(text)
}

export const UNIPROT_ACCESSION_HINT =
  'A UniProt accession is six or ten characters, like P04637 or A0A024R1R8'

/**
 * The entry an accession belongs to. UniProt publishes features for the entry,
 * not for `P04637-7`, whose GFF is a header alone, and AlphaFold DB files an
 * isoform's complexes under it.
 */
export function uniProtEntry(accession: string) {
  return accession.replace(/-\d+$/, '')
}
