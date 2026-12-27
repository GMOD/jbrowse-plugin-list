import { openLocation } from '@jbrowse/core/util/io'

import {
  BaseProteinAnnotationAdapter,
  type ProteinAnnotationRow,
} from '../BaseProteinAnnotationAdapter'
import { isRecord } from '../LaunchProteinView/utils/isRecord'

export interface AlphaFoldConfidenceRow extends ProteinAnnotationRow {
  score: number
}

function numbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(n => typeof n === 'number')
}

/**
 * Converts AlphaFold confidence JSON to features. residueNumber is 1-based, so
 * residue n becomes the 0-based half-open interval [n-1, n) to line up with the
 * interbase protein reference sequence. A file of another shape fails by name.
 */
export function parseAlphaFoldConfidence(
  json: unknown,
): AlphaFoldConfidenceRow[] {
  const { residueNumber, confidenceScore } = isRecord(json) ? json : {}
  if (
    !numbers(residueNumber) ||
    !numbers(confidenceScore) ||
    residueNumber.length !== confidenceScore.length
  ) {
    throw new Error(
      'not an AlphaFold confidence file: expected residueNumber and confidenceScore, two lists of numbers of one length',
    )
  }
  return residueNumber.map((residue, idx) => ({
    uniqueId: `feat-${idx}`,
    start: residue - 1,
    end: residue,
    score: confidenceScore[idx]!,
  }))
}

export default class AlphaFoldConfidenceAdapter extends BaseProteinAnnotationAdapter<AlphaFoldConfidenceRow> {
  protected async loadFeatures() {
    return parseAlphaFoldConfidence(
      JSON.parse(await openLocation(this.getConf('location')).readFile('utf8')),
    )
  }
}
