import { observable } from 'mobx'

import type { HollowHaplotype, WalkApp } from '../hollowWalks'

// What a hollow stretch's details ask of the pane that drew it
export interface HollowPane {
  loadingInFull: string | undefined
  walkApp: WalkApp
  hollowKnown: boolean
  readsInFull: (haplotype: string) => boolean
  hollowHaplotype: (walk: string) => HollowHaplotype | undefined
  unreadError: (walk: string) => string
  loadInFull: (haplotype: string) => void
}

// The panes alive in this window, by the id each hands its details, which a
// saved session keeps for both
export const hollowPanes = observable.map<string, HollowPane>(
  {},
  { deep: false },
)
