import { PLAIN_SITE, STEPPED_SITE } from '@jbrowse/bandage-core/siteEncoding'

import type { SiteEncoding } from '@jbrowse/bandage-core/siteEncoding'
import type { Sites } from '@jbrowse/bandage-core/types'

export const DEFAULT_SITES: Sites = 'collapsed'

export const SITES_LABEL = 'Sites'

export const SITES: { value: Sites; label: string }[] = [
  { value: 'collapsed', label: 'collapsed: one band per site' },
  { value: 'open', label: 'open: a node for each run of similar lengths' },
]

export const SITES_VALUES = SITES.map(option => option.value)

export type Band = 'stepped' | 'plain'

export const BAND_LABEL = 'Collapsed site band'

// the band menu's presets: each writes a site encoding's thickness and
// lightness, keeping its ticks; plain is what a track gets stating none
export const BANDS: { value: Band; label: string; site: SiteEncoding }[] = [
  {
    value: 'plain',
    label: 'plain: pale where not every haplotype reaches',
    site: PLAIN_SITE,
  },
  {
    value: 'stepped',
    label: 'stepped: as thick as the haplotypes at least so long',
    site: STEPPED_SITE,
  },
]

export const bandOf = (site: SiteEncoding): Band =>
  site.thickness.field === 'haplotypes' ? 'plain' : 'stepped'

export const TICKS_LABEL = 'Length ticks'
