import { genomeToTranscriptSeqMapping as g2p } from 'g2p_mapper'

import type { Feature, SimpleFeatureSerializedNoId } from '@jbrowse/core/util'
import type { Feat } from 'g2p_mapper'

// g2p_mapper names a feature's id as a string, where JBrowse allows a number,
// and reads neither a `cds` nor a transcript with no strand, both of which
// JBrowse translates, the latter as forward
function feat({ id, subfeatures, ...rest }: SimpleFeatureSerializedNoId): Feat {
  return {
    ...rest,
    strand: rest.strand === -1 ? -1 : 1,
    ...(rest.type?.toLowerCase() === 'cds' ? { type: 'CDS' } : {}),
    ...(id === undefined ? {} : { id: String(id) }),
    ...(subfeatures ? { subfeatures: subfeatures.map(feat) } : {}),
  }
}

// The alignment and coordinate machinery this used to hold lives in p2s_mapper;
// what stays is the one step that needs a JBrowse feature. See the similar
// function in the msaview plugin.
export function genomeToTranscriptSeqMapping(feature: Feature) {
  return g2p(feat(feature.toJSON()))
}
