import { PLAIN_SITE, STEPPED_SITE } from '@jbrowse/bandage-core/siteEncoding'

import type { SiteEncoding } from '@jbrowse/bandage-core/siteEncoding'

export const SITES_LABEL = 'Sites'

// the fold's sites drawn open, or each collapsed to one band
export const SITE_OPENINGS: { value: boolean; label: string }[] = [
  { value: false, label: 'collapsed: one band per site' },
  { value: true, label: 'open: a node for each run of similar lengths' },
]

// what a collapsed site's band is as wide as: every haplotype, pale past
// the shortest, or at each point those reaching so far
export type SiteWidthField = 'haplotypes' | 'reaching'

export const BAND_LABEL = 'Collapsed site band'

// the band menu's presets, each a site encoding by its width field
export const BANDS: {
  value: SiteWidthField
  label: string
  site: SiteEncoding
}[] = [
  {
    value: 'haplotypes',
    label: 'by haplotypes: pale where not every haplotype reaches',
    site: PLAIN_SITE,
  },
  {
    value: 'reaching',
    label: 'by reaching: as thick as the haplotypes at least so long',
    site: STEPPED_SITE,
  },
]

export const siteWidthOf = (site: SiteEncoding): SiteWidthField =>
  site.strokeWidth?.field === 'reaching' ? 'reaching' : 'haplotypes'

export const TICKS_LABEL = 'Length ticks'
