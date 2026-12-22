import { regionLabel } from '@jbrowse/bandage-core/hoverText'
import CompareArrowsIcon from '@mui/icons-material/CompareArrows'
import HighlightAltIcon from '@mui/icons-material/HighlightAlt'
import LineStyleIcon from '@mui/icons-material/LineStyle'

import type { Contributor, GraphLocation } from './contributors'
import type { LaunchableSyntenyTrack } from './syntenyTracks'
import type { MenuItem } from '@jbrowse/core/ui'

const LINEAR_LABEL = 'Linear genome view'
const SYNTENY_LABEL = 'Linear synteny view'
const NO_SYNTENY_TRACK =
  'No synteny track in this session aligns these assemblies'

export interface LinearTarget {
  location: GraphLocation
  assembly: string
}

// One flat item when there is one thing to open, a submenu when there is a
// choice. Same shape as subgraphMenuItems uses in the other direction, so the
// two ends of the graph <-> linear trip read the same way.
function oneOrMany<T>({
  label,
  icon,
  entries,
  entryLabel,
  onSelect,
  disabledHelpText,
  nameTheOnlyEntry = true,
}: {
  label: string
  icon: React.ElementType
  entries: T[]
  entryLabel: (entry: T) => string
  onSelect: (entry: T) => () => void
  disabledHelpText?: string
  // Whether a lone entry's name is worth appending to the item. It is when the
  // entry is where you land (`GRCh38 chr6:31,980,000-32,050,000`) and not when
  // it is the ingredient used to get there — a synteny track's name says
  // nothing the item does not already say, and reading it costs the width of
  // `pggb graph: all-vs-all synteny (wfmash)`.
  nameTheOnlyEntry?: boolean
}): MenuItem[] {
  const [first] = entries
  // Nothing to open: a *disabled* item with the reason in its tooltip, when
  // there is a reason worth reading. An item that vanishes teaches nobody that
  // the session is one synteny track short of a multi-genome view.
  const empty: MenuItem[] = disabledHelpText
    ? [{ label, icon, disabled: true, disabledHelpText, onClick: () => {} }]
    : []
  return entries.length === 0
    ? empty
    : entries.length === 1 && first
      ? [
          {
            label: nameTheOnlyEntry ? `${label} — ${entryLabel(first)}` : label,
            icon,
            onClick: onSelect(first),
          },
        ]
      : [
          {
            label,
            icon,
            type: 'subMenu',
            subMenu: entries.map(entry => ({
              label: entryLabel(entry),
              onClick: onSelect(entry),
            })),
          },
        ]
}

// The graph's way out: a linear view of any assembly the graph names here, and a
// synteny view of all of them at once. Until this existed the triangle had two
// edges — a linear view could open a graph or a synteny view of a locus, and the
// graph could open nothing at all.
//
// `contributors` are already resolved against the session's assemblies. On an
// E. coli pangenome every strain is its own assembly, so all of them appear and
// the synteny item is the interesting one; on an HPRC graph the 400-odd
// contributing haplotypes are not loaded assemblies and only the reference
// appears, which is the honest answer rather than a missing feature.
export function graphLaunchMenuItems({
  contributors,
  linearContributors = contributors,
  syntenyTracks,
  onShowLinear,
  onShowSynteny,
}: {
  contributors: Contributor[]
  // the ones a linear view launch would not just scroll the view already
  // hosting the graph
  linearContributors?: Contributor[]
  syntenyTracks: LaunchableSyntenyTrack[]
  onShowLinear: (target: LinearTarget) => void
  onShowSynteny: (trackId: string) => void
}): MenuItem[] {
  // sorted widest first
  const widest = syntenyTracks[0]?.coverage ?? contributors.length
  return [
    ...oneOrMany({
      label: LINEAR_LABEL,
      icon: LineStyleIcon,
      entries: linearContributors,
      entryLabel: c => `${c.sample} ${regionLabel(c)}`,
      onSelect: c => () => {
        onShowLinear({ location: c, assembly: c.sample })
      },
    }),
    ...(contributors.length >= 2
      ? oneOrMany({
          // the count the launch opens, which is what the widest track aligns
          // and not always every contributor; see launchSyntenyView
          label: `${SYNTENY_LABEL} (${widest} assemblies)`,
          icon: CompareArrowsIcon,
          entries: syntenyTracks,
          entryLabel: track =>
            track.coverage < widest
              ? `${track.name} (${track.coverage} of ${widest})`
              : track.name,
          nameTheOnlyEntry: false,
          disabledHelpText: NO_SYNTENY_TRACK,
          onSelect: track => () => {
            onShowSynteny(track.trackId)
          },
        })
      : []),
  ]
}

const ownLabel = (target: LinearTarget) =>
  `${target.assembly} — ${regionLabel(target.location)}`

// A single node's way out, for the node context menu. Two different questions,
// both worth offering:
//
//   - the node's own coordinates, on each loaded assembly the file places it
//     on: the contributing one, from the node's SN/SO, and every haplotype
//     whose walk passes it. One is an item, several a submenu, none picked.
//   - where the node sits on the reference the graph was cut against. Always
//     openable, and off the backbone it is the flanking projection rather than
//     an exact span (see nodeReferenceSpan), so it is labelled as the region
//     around the node rather than as the node.
//
// Labels are verbs. Review: "the lineargenomeview menu item should say launch
// if that is what it does" — a bare `Linear genome view — hg38 chr6:…` names a
// place and leaves the reader to guess whether clicking scrolls the view beside
// the graph or opens a new one. It does the first when there is one to scroll
// (see showInLinearView), so "Open in" covers both without claiming a launch.
//
// Verb, assembly, and where — nothing else. Every word here is read inside a
// menu opened on a node, so "this node in the hg38 view" and "in linear view"
// restate the context they are already in; what a coordinate opens in is not in
// question, and the assembly name is.
//
// Flat, not under a "Launch view" submenu: this menu is a handful of items and
// every one is contextual to the node just clicked.
export function nodeLaunchMenuItems({
  own,
  reference,
  highlight,
  onShowLinear,
  onHighlight,
}: {
  own: LinearTarget[]
  reference: LinearTarget | undefined
  // the node's exact reference span, where `reference` is padded to open on
  highlight: LinearTarget | undefined
  onShowLinear: (target: LinearTarget) => void
  // absent when no linear view in the session is this graph's to mark
  onHighlight?: (target: LinearTarget) => void
}): MenuItem[] {
  // Only when it says something the items above don't. A backbone segment on
  // a loaded reference answers both questions with the same assembly and
  // nearly the same span, and offering that twice reads as two different
  // places to go.
  const [only] = own
  const onReference =
    reference && !own.some(target => target.assembly === reference.assembly)
      ? [
          {
            label: `Open in ${reference.assembly} — around this node`,
            icon: LineStyleIcon,
            onClick: () => {
              onShowLinear(reference)
            },
          },
        ]
      : []

  // The reference projection, not the node's own coordinates: a highlight is
  // drawn in the linear view already on screen, and that view is on the
  // reference the subgraph was cut from.
  return [
    ...(onHighlight && highlight
      ? [
          {
            label: `Highlight in ${highlight.assembly}`,
            icon: HighlightAltIcon,
            onClick: () => {
              onHighlight(highlight)
            },
          },
        ]
      : []),
    ...(only && own.length === 1
      ? [
          {
            label: `Open in ${ownLabel(only)}`,
            icon: LineStyleIcon,
            onClick: () => {
              onShowLinear(only)
            },
          },
        ]
      : oneOrMany({
          label: 'Open in',
          icon: LineStyleIcon,
          entries: own,
          entryLabel: ownLabel,
          onSelect: target => () => {
            onShowLinear(target)
          },
        })),
    ...onReference,
  ]
}
