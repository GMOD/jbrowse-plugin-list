export const PLANTED_SHIFTS = (ownBp: number) => [1, -1, 37, ownBp]

/**
 * A RepeatMasker .out line as a BED4 row, `contig start end family#class`,
 * and the contig's length the line states (its end plus its "(left)"); none
 * for a header or blank line, wherever in the file it comes
 */
export function outRow(line: string) {
  const fields = line.trim().split(/\s+/)
  const begin = Number(fields[5])
  const end = Number(fields[6])
  const left = Number((fields[7] ?? '').replace(/[()]/g, ''))
  const contig = fields[4] ?? ''
  const family = fields[9] ?? ''
  const className = fields[10] ?? ''
  return /^\d+$/.test(fields[0] ?? '') &&
    Number.isInteger(begin) &&
    Number.isInteger(end) &&
    Number.isInteger(left) &&
    begin >= 1 &&
    begin <= end &&
    contig !== '' &&
    family !== '' &&
    className !== ''
    ? {
        contig,
        length: end + left,
        bed: `${contig}\t${begin - 1}\t${end}\t${family}#${className}`,
      }
    : undefined
}

/** Each sequence's name and length in a FASTA's .fai */
export function faiLengths(fai: string) {
  return new Map(
    fai
      .split('\n')
      .map(line => line.split('\t'))
      .filter(([name, length]) => name && /^\d+$/.test(length ?? ''))
      .map(([name = '', length]) => [name, Number(length)]),
  )
}

/** The W lines' pieces of each haplotype's contigs, by PanSN path name */
export function walkContigs(wLines: string) {
  const byHaplotype = new Map<string, Map<string, number>>()
  for (const line of wLines.split('\n')) {
    const [kind, sample, haplotype, contig, , end] = line.split('\t')
    if (kind === 'W' && contig !== undefined) {
      const key = `${sample}#${haplotype}`
      const path = `${key}#${contig}`
      const held = byHaplotype.get(key) ?? new Map<string, number>()
      held.set(path, Math.max(held.get(path) ?? 0, Number(end)))
      byHaplotype.set(key, held)
    }
  }
  return byHaplotype
}

/**
 * Whether a haplotype's RepeatMasker file describes the contigs its walks
 * are on: every walk contig its assembly's .fai names must be in the .out by
 * name, of the .fai's length, its walks inside it; a walk contig the .fai
 * does not name by that name is not of the annotated assembly, so it is
 * listed, and a read on it finds no rows
 */
export function contigsCheck(
  walked: ReadonlyMap<string, number>,
  outLengths: ReadonlyMap<string, number>,
  fai: ReadonlyMap<string, number>,
) {
  const unannotated = [...walked.keys()].filter(
    path => !fai.has(path) && !outLengths.has(path),
  )
  const problems = [...walked].flatMap(([path, walkEnd]) => {
    const length = outLengths.get(path)
    return unannotated.includes(path)
      ? []
      : length === undefined
        ? [`${path} is in the assembly and not in it`]
        : length !== fai.get(path)
          ? [
              `${path} is ${length} bp in it and ${fai.get(path)} bp in the assembly`,
            ]
          : walkEnd > length
            ? [`${path} is walked to ${walkEnd}, past its ${length} bp`]
            : []
  })
  return {
    unannotated,
    problem:
      walked.size === unannotated.length
        ? 'the walk file has no contigs of it in its assembly'
        : problems.length > 0
          ? `${problems.length} of ${walked.size} walk contigs: ${problems.slice(0, 3).join('; ')}`
          : undefined,
  }
}

const sameBases = (own: string, contig: string | undefined) =>
  own.length === contig?.length && own.toUpperCase() === contig.toUpperCase()

export function basesVerdict(
  own: string,
  contigAt: (shift: number) => string | undefined,
) {
  const planted = PLANTED_SHIFTS(own.length).filter(shift =>
    sameBases(own, contigAt(shift)),
  )
  return !sameBases(own, contigAt(0))
    ? { refusal: 'its own bases differ from its contig at their start' }
    : planted.length > 0
      ? {
          refusal: `its contig is the same at the planted shift ${planted.join(', ')}`,
        }
      : { trusted: true }
}
