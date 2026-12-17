import { FACET_FIELDS } from '@jbrowse/bandage-core/facetGrid'
import { NODE_COLOR_PRESETS } from '@jbrowse/bandage-core/grammar/presets'
import { LAYOUT_ENGINES } from '@jbrowse/bandage-core/layoutEngines'
import {
  LAYOUT_MODES,
  layoutModeByValue,
} from '@jbrowse/bandage-core/layoutModes'
import { getEnv, getSession } from '@jbrowse/core/util'
import HubIcon from '@mui/icons-material/Hub'
import LinkIcon from '@mui/icons-material/Link'
import PaletteIcon from '@mui/icons-material/Palette'
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera'
import VisibilityIcon from '@mui/icons-material/Visibility'

import {
  GRAPH_DRAWINGS,
  GRAPH_DRAWING_LABEL,
  graphDrawingName,
} from '../../graphDrawing'
import { walkIndexed } from '../../graphTrackConfig'
import { graphLaunchMenuItems } from '../../launchFromGraph/graphMenuItems'
import {
  canonicalAssemblyName,
  highlightInLinearView,
  launchSyntenyView,
  showInLinearView,
} from '../../launchFromGraph/launchFromGraph'
import { pushLaunchItem } from '../../launchFromGraph/pushLaunchItem'
import { launchableSyntenyTracks } from '../../launchFromGraph/syntenyTracks'
import { LINKS_DRAWN, LINKS_DRAWN_LABEL } from '../../linksDrawn'
import { REPEAT_NAMES_LABEL } from '../../repeatNames/repeatNames'
import {
  BANDS,
  BAND_LABEL,
  SITES_LABEL,
  SITE_OPENINGS,
  TICKS_LABEL,
} from '../../sitesDrawn'
import { downloadText } from '../download'
import { GENE_ADAPTER_TYPES } from '../genes/geneFeatures'
import { HOVER_HIGHLIGHT_VALUES } from '../hoverHighlight'
import { TUBE_MAP_PANELS, tubeMapPanelGroups } from '../tubeMapPanels'
import { routesNote } from '../unloadedWalks'
import {
  ChooseSamplesDialog,
  ChooseWalksDialog,
  HighlightColorDialog,
  TUBE_MAP_FOLDS,
  TUBE_MAP_MODES,
  TUBE_ROUTES,
  WALK_MENU_ITEMS,
} from './paneBase'
import { withRenderingActions } from './renderingActions'

import type { SpecPath } from '../../graphSpec/specPath'
import type { GraphLocation } from '../../launchFromGraph/contributors'
import type { TubeMapPanelSplit } from '../tubeMapPanels'
import type { LayoutEngineKind } from '@jbrowse/bandage-core/layoutEngines'
import type { Graph } from '@jbrowse/bandage-core/types'
import type { MenuItem } from '@jbrowse/core/ui'

const ENGINE_NAMES: readonly (readonly [LayoutEngineKind, string])[] = [
  ['fmmm', 'FMMM'],
  ['stress', 'stress'],
]

const layoutMenuLabel = (mode: { label: string }) =>
  mode.label.replace(/ layout$/, '')

const layoutRow = (
  mode: (typeof LAYOUT_MODES)[number],
  graph: Graph | undefined,
) => ({
  type: 'radio' as const,
  disabled: graph ? !mode.available(graph) : false,
  disabledHelpText: mode.description,
})

function radioItems<T>(
  options: readonly { value: T; label: string; disabled?: boolean }[],
  current: T | undefined,
  onPick: (value: T) => void,
): MenuItem[] {
  return options.map(({ value, label, disabled }) => ({
    type: 'radio',
    label,
    disabled,
    checked: value === current,
    onClick: () => {
      onPick(value)
    },
  }))
}

export const withLaunchActions = withRenderingActions
  .actions(self => ({
    // Move the linear view already on screen, or open one if there is none,
    // and pair with whichever it was. A view being created gets the graph's
    // own track when the launch is on the reference, plus the one gene track
    // the graph reads for that assembly: a hub config can hold hundreds of
    // FeatureTracks per assembly, and a launch is a jump to a locus.
    //
    // Only a view on the reference is paired with. A node's hover band is on
    // that assembly, so paired with a view on another the band fails that
    // view's assembly check and the reference view's id check, and is drawn
    // nowhere.
    showInLinearView(target: { location: GraphLocation; assembly: string }) {
      const session = getSession(self)
      const onReference = target.assembly === self.graphRegion?.assemblyName
      const assembly = canonicalAssemblyName(session, target.assembly)
      // an assembly whose annotation nothing names as genes, a strain's BED,
      // still opens on its first feature track rather than on none
      const geneTrack =
        (onReference
          ? self.geneTrack
          : self.geneTracksByAssembly.get(assembly)) ??
        self.sessionTracks.find(
          t =>
            t.assemblies.includes(assembly) &&
            GENE_ADAPTER_TYPES.has(t.adapterType),
        )
      const viewId = showInLinearView({
        session,
        location: target.location,
        assembly: target.assembly,
        connectedViewId: self.pairedViewId,
        tracks: [
          ...new Set(
            [
              onReference ? self.sourceTrackId : undefined,
              geneTrack?.trackId,
            ].filter(id => id !== undefined),
          ),
        ],
      })
      if (onReference) {
        self.pairWithLinearView(viewId)
      }
    },
    // Mark the node's reference interval in the linear view beside the graph.
    // Not an action that opens anything: with no view to mark, the menu does
    // not offer it (see nodeLaunchMenuItems).
    highlightInLinearView(target: {
      location: GraphLocation
      assembly: string
    }) {
      highlightInLinearView({
        session: getSession(self),
        location: target.location,
        assembly: target.assembly,
        connectedViewId: self.pairedViewId,
      })
    },
    showSyntenyView(trackId: string) {
      launchSyntenyView({
        session: getSession(self),
        contributors: self.launchableAssemblies,
        trackId,
        graphTrackId: self.sourceTrackId,
      })
    },
  }))
  .views(self => ({
    // Synteny datasets that could fill the panels of a multi-genome launch.
    // Below two openable contributors there is nothing to compare, so the scan
    // is skipped rather than run and discarded.
    get syntenyLaunchTracks() {
      const samples = self.launchableAssemblies.map(c => c.sample)
      return samples.length >= 2
        ? launchableSyntenyTracks(
            getSession(self),
            samples,
            getEnv(self).pluginManager,
          )
        : []
    },
  }))
  .views(self => ({
    // Which samples' walks walk rows show: every one, those whose walk and
    // the picked repeat's call disagree, or a set picked by name
    walkRowSampleMenuItems(): MenuItem[] {
      const { disagreeing } = self.walkRowSampleChoices
      const shown = self.walkRowSamples
      const following = self.walkRowsFollowLift
      const same = (a: string[]) => a.join('\n') === shown?.join('\n')
      return [
        {
          type: 'radio',
          label: 'Every sample',
          checked: shown === undefined && !following,
          onClick: () => {
            self.setWalkRowSamples(undefined)
          },
        },
        ...(following || self.drawnWalks.length > 0
          ? [
              {
                type: 'radio' as const,
                label: 'Haplotypes of the lifted walks',
                checked: following,
                onClick: () => {
                  self.setWalkRowSamples('lifted')
                },
              },
            ]
          : []),
        ...(disagreeing.length > 0
          ? [
              {
                type: 'radio' as const,
                label: 'Where walk and call disagree',
                checked: same(disagreeing),
                onClick: () => {
                  self.setWalkRowSamples(disagreeing)
                },
              },
            ]
          : []),
        {
          type: 'radio',
          label: 'Choose samples...',
          checked: shown !== undefined && !same(disagreeing),
          onClick: () => {
            getSession(self).queueDialog(onClose => [
              ChooseSamplesDialog,
              { model: self, onClose },
            ])
          },
        },
      ]
    },
    // Which sample table column walk rows stack into sections by
    walkRowGroupMenuItems(): MenuItem[] {
      const field = self.walkRowGroups ? self.walkRowGroupBy?.field : undefined
      return radioItems(
        [
          { value: undefined, label: 'None' },
          ...self.walkRowGroupFields.map(c => ({ value: c, label: c })),
        ],
        field,
        c => {
          self.setWalkRowGroupBy(c === undefined ? undefined : { field: c })
        },
      )
    },
    // A tube map's panels: none, a sample's or a walk's each, or a group of
    // samples' each by a column of the source track's sample table
    tubeMapPanelMenuItems(): MenuItem[] {
      const { graph, walkRowSampleTable: table } = self
      const { field } = self.facetSetting
      const column = field === '' ? self.walkRowGroupBy?.field : undefined
      const splits = (split: TubeMapPanelSplit) =>
        !!graph && tubeMapPanelGroups(graph, split).length > 1
      return [
        ...radioItems(
          TUBE_MAP_PANELS.map(item => ({
            value: item.field,
            label: item.label,
            disabled: item.field !== '' && !splits({ by: item.field }),
          })),
          column ? undefined : field,
          by => {
            self.setFacet(by)
            if (by === '') {
              self.setWalkRowGroupBy(undefined)
            }
          },
        ),
        ...radioItems(
          self.walkRowGroupFields.map(c => ({
            value: c,
            label: `By ${c}`,
            disabled: !table || !splits({ by: 'column', field: c, table }),
          })),
          column,
          c => {
            self.setFacet('')
            self.setWalkRowGroupBy({ field: c })
          },
        ),
      ]
    },
    // `repeat` false where a toolbar already picks the repeat
    layoutOptionMenuItems({ repeat = true } = {}): MenuItem[] {
      return [
        ...(TUBE_MAP_MODES.has(self.chosenLayoutMode)
          ? [
              {
                label: 'Fold variants',
                // reads are placed by the cut's names, which a fold renames
                subMenu: radioItems(
                  TUBE_MAP_FOLDS.map(({ bp, label }) => ({
                    value: bp,
                    label,
                    disabled: bp !== 0 && self.graph?.reads !== undefined,
                  })),
                  self.graph?.reads ? 0 : self.tubeMapFold,
                  self.setTubeMapFold,
                ),
              },
              {
                label: 'Panels',
                subMenu: this.tubeMapPanelMenuItems(),
              },
              {
                label: 'Routes',
                subMenu: TUBE_ROUTES.map(({ label, tubes }) => ({
                  type: 'radio' as const,
                  label,
                  checked:
                    self.tubes?.stat === tubes.stat &&
                    self.tubes?.sort === tubes.sort,
                  onClick: () => {
                    self.setTubeRoutes(tubes)
                  },
                })),
              },
              {
                type: 'checkbox' as const,
                label: 'Arrows where a walk runs backwards',
                checked: self.tubeArrows,
                onClick: () => {
                  self.setTubeArrows(!self.tubeArrows)
                },
              },
              ...(self.walkRowGroupFields.length > 0
                ? [
                    {
                      label: 'Tube color',
                      subMenu: radioItems(
                        ['', ...self.walkRowGroupFields].map(field => ({
                          value: field,
                          label: field ? `By ${field}` : 'By role',
                        })),
                        self.tubeMapColorBy,
                        self.setTubeMapColorBy,
                      ),
                    },
                  ]
                : []),
            ]
          : []),
        ...(repeat &&
        self.chosenLayoutMode === 'walkrows' &&
        self.repeatChoices.length > 0
          ? [
              {
                label: 'Repeat',
                subMenu: radioItems(
                  self.repeatOptions,
                  self.selectedRepeat?.key ?? '',
                  self.setRepeatKey,
                ),
              },
            ]
          : []),
        ...((self.chosenLayoutMode === 'walkrows' && self.walkRowBars) ||
        self.walkStripShown
          ? [{ label: 'Samples', subMenu: this.walkRowSampleMenuItems() }]
          : []),
        ...(self.chosenLayoutMode === 'walkrows' && self.walkRowBars
          ? [
              {
                type: 'checkbox' as const,
                label: 'Ribbons between rows',
                checked: self.walkRibbons,
                helpText: routesNote(self.comparedRows),
                onClick: () => {
                  self.setShown(['rows', 'ribbons'], !self.walkRibbons)
                },
              },
              {
                type: 'checkbox' as const,
                label: 'Letter shared blocks',
                checked: self.walkBlocks,
                helpText: routesNote(self.comparedRows),
                onClick: () => {
                  self.setShown(['rows', 'blocks'], !self.walkBlocks)
                },
              },
              {
                type: 'checkbox' as const,
                label: 'Order rows by shared sequence',
                checked: self.walkRowOrder === 'shared',
                helpText: routesNote(self.comparedRows),
                onClick: () => {
                  self.setWalkRowOrder(
                    self.walkRowOrder === 'shared' ? undefined : 'shared',
                  )
                },
              },
            ]
          : []),
        ...(self.chosenLayoutMode === 'walkrows' &&
        self.walkRowBars &&
        self.walkRowGroupFields.length > 0
          ? [{ label: 'Group by...', subMenu: this.walkRowGroupMenuItems() }]
          : []),
      ]
    },
    showMenuItems(): MenuItem[] {
      const layerItem = (label: string, part: SpecPath, shown: boolean) => ({
        type: 'checkbox' as const,
        label,
        checked: shown,
        onClick: () => {
          self.setShown(part, !shown)
        },
      })
      return [
        layerItem('Show bubble halos', ['bubbles'], self.showBubbles),
        layerItem(
          'Show links that skip reference',
          ['deletions'],
          self.showDeletionEdges,
        ),
        {
          ...layerItem(
            'Show small sites',
            ['sites', 'small'],
            self.smallSites === 'nodes',
          ),
          helpText:
            'Draw every node at any zoom. Off, a site too small to see at this zoom is left out and counted in the key, and drawn again as you zoom in. A skip too short to arch is counted in the key either way',
        },
        layerItem('Show node lengths', ['labels', 'lengths'], self.showLengths),
        layerItem(
          'Show a tip where sequence continues outside the region',
          ['ends'],
          self.showEnds,
        ),
        {
          label: 'Hover highlight',
          subMenu: radioItems(
            HOVER_HIGHLIGHT_VALUES.map(value => ({
              value,
              label: value[0]!.toUpperCase() + value.slice(1),
            })),
            self.chosenHover,
            self.setHover,
          ),
        },
        layerItem('Show genes on the backbone', ['genes'], self.showGenes),
        ...(self.referenceStripApplies
          ? [
              layerItem(
                'Show reference strip',
                ['strip'],
                self.showReferenceStrip,
              ),
            ]
          : []),
      ]
    },
    exportMenuItems(): MenuItem[] {
      return [
        {
          label: 'Export SVG',
          icon: PhotoCameraIcon,
          disabled: self.figureUnavailable !== undefined,
          disabledHelpText: self.figureUnavailable,
          onClick: () => {
            const svg = self.figure()
            if (svg) {
              downloadText(
                svg,
                `${(self.graph?.name ?? 'graph').replaceAll(/[^\w.-]+/g, '_')}.svg`,
              )
            }
          },
        },
      ]
    },
    // `picks` false where a toolbar already picks the walks, leaving what is
    // done with those picked
    highlightMenuItems({ picks = true } = {}): MenuItem[] {
      const walks = picks ? self.walkChoices : []
      if (
        self.walkChoices.length === 0 ||
        !self.liftsWalks ||
        (!picks && self.walkLayers.length === 0)
      ) {
        return []
      }
      const lifted = (name: string) =>
        self.walkLayers.some(l => l.walk === name)
      const many = walks.length > WALK_MENU_ITEMS
      return [
        { type: 'subHeader', label: 'Highlight' },
        ...(many
          ? [
              {
                label: 'Choose haplotypes...',
                onClick: () => {
                  getSession(self).queueDialog(onClose => [
                    ChooseWalksDialog,
                    { model: self, onClose },
                  ])
                },
              },
            ]
          : []),
        ...(many ? walks.filter(walk => lifted(walk.name)) : walks).map(
          walk => ({
            type: 'checkbox' as const,
            label: walk.label,
            checked: lifted(walk.name),
            onClick: () => {
              self.toggleWalk(walk.name)
            },
          }),
        ),
        {
          label: 'Clear highlights',
          disabled: self.walkLayers.length === 0,
          onClick: () => {
            self.setWalkLayers([])
          },
        },
        ...(self.drawnWalks.length > 0
          ? [
              {
                label: 'Color highlighted...',
                onClick: () => {
                  getSession(self).queueDialog(onClose => [
                    HighlightColorDialog,
                    { model: self, onClose },
                  ])
                },
              },
            ]
          : []),
        ...(self.drawnWalks.length > 1
          ? [
              {
                type: 'checkbox' as const,
                label: 'Shade each light to dark along itself',
                checked: self.walksShadedAlong,
                onClick: () => {
                  self.shadeWalksAlong(!self.walksShadedAlong)
                },
              },
            ]
          : []),
        ...(self.walkLayers.length > 1 && self.modeDrawsNodes
          ? [
              { type: 'subHeader' as const, label: 'Arrange' },
              ...radioItems(
                FACET_FIELDS.map(({ value, label }) => ({
                  value,
                  label: value === 'walk' ? 'A panel per haplotype' : label,
                })),
                self.facetSetting.field,
                self.setFacet,
              ),
            ]
          : []),
      ]
    },
    // a node colour preset's label, Auto naming the colour it draws
    colorLabel(value: string | undefined): string {
      const label =
        NODE_COLOR_PRESETS.find(p => p.value === value)?.label ?? 'Custom'
      const drawn = self.drawnColorPreset?.value
      return value === 'auto' && drawn
        ? `${label} (${this.colorLabel(drawn)})`
        : label
    },
    layoutLabel() {
      const mode = layoutModeByValue(self.chosenLayoutMode)
      const engine = ENGINE_NAMES.find(
        ([e]) => e === self.chosenLayoutEngine,
      )![1]
      return `${layoutMenuLabel(mode)}${mode.value === 'force' ? ` (${engine})` : ''}`
    },
    forceEngineRows() {
      const mode = layoutModeByValue('force')
      return ENGINE_NAMES.map(([engine, name]) => ({
        name,
        about: LAYOUT_ENGINES.find(e => e.value === engine)!.description,
        row: {
          ...layoutRow(mode, self.graph),
          label: `${layoutMenuLabel(mode)} (${name})`,
          checked:
            self.chosenLayoutMode === mode.value &&
            self.chosenLayoutEngine === engine,
          onClick: () => {
            void self.switchForceEngine(engine)
          },
        },
      }))
    },
    layoutSwitchRows() {
      const tubeMap = layoutModeByValue('tubemap')
      return [
        ...this.forceEngineRows(),
        {
          name: tubeMap.label,
          about: tubeMap.description,
          row: {
            ...layoutRow(tubeMap, self.graph),
            label: layoutMenuLabel(tubeMap),
            checked: self.chosenLayoutMode === tubeMap.value,
            onClick: () => {
              void self.switchLayout(tubeMap.value)
            },
          },
        },
      ]
    },
    layoutMenuItems(): MenuItem[] {
      const options = this.layoutOptionMenuItems()
      return [
        ...LAYOUT_MODES.flatMap(mode =>
          mode.value === 'force'
            ? this.forceEngineRows().map(engine => engine.row)
            : [
                {
                  ...layoutRow(mode, self.graph),
                  label: layoutMenuLabel(mode),
                  checked: self.chosenLayoutMode === mode.value,
                  onClick: () => {
                    void self.switchLayout(mode.value)
                  },
                },
              ],
        ),
        ...(options.length > 0
          ? [{ type: 'divider' as const }, ...options]
          : []),
        ...(self.hostPlacesX
          ? []
          : [
              { type: 'divider' as const },
              {
                label: 'Zoom to fit',
                onClick: () => {
                  self.refitView()
                },
              },
            ]),
      ]
    },
    linksMenuItems(): MenuItem[] {
      const adapter = self.sourceAdapter
      const threadsOnly = 'Only haplotype threads fold sites'
      return adapter && walkIndexed(adapter)
        ? [
            {
              label: `${GRAPH_DRAWING_LABEL}: ${graphDrawingName(self.chosenDrawing)}`,
              icon: HubIcon,
              disabled: !self.modeDrawsNodes,
              disabledHelpText:
                'This layout draws each haplotype as its own path',
              subMenu: radioItems(
                GRAPH_DRAWINGS,
                self.chosenDrawing,
                self.setDrawing,
              ),
            },
            {
              label: LINKS_DRAWN_LABEL,
              icon: LinkIcon,
              disabled: !self.modeDrawsNodes,
              disabledHelpText:
                'This layout draws each haplotype as its own path',
              subMenu: radioItems(LINKS_DRAWN, self.chosenLinks, self.setLinks),
            },
            {
              label: SITES_LABEL,
              icon: LinkIcon,
              disabled: !self.foldsToThreads,
              disabledHelpText: threadsOnly,
              subMenu: radioItems(
                SITE_OPENINGS,
                self.sitesOpen,
                self.setSitesOpen,
              ),
            },
            {
              label: BAND_LABEL,
              icon: LinkIcon,
              disabled: !self.foldsToThreads || self.sitesOpen,
              disabledHelpText:
                'Only a collapsed site of haplotype threads draws as a band',
              subMenu: radioItems(
                BANDS,
                self.chosenSiteWidth,
                self.setSiteWidth,
              ),
            },
            {
              type: 'checkbox' as const,
              label: TICKS_LABEL,
              checked: self.siteTicks,
              disabled: !self.foldsToThreads || self.sitesOpen,
              helpText:
                'A tick across a collapsed site at each length its haplotypes have',
              onClick: () => {
                self.setLengthTicks(!self.siteTicks)
              },
            },
            {
              type: 'checkbox' as const,
              label: REPEAT_NAMES_LABEL,
              checked: self.repeatNames,
              disabled: !self.foldsToThreads,
              disabledHelpText: threadsOnly,
              helpText:
                "Name a collapsed site by the RepeatMasker family covering more than half of one haplotype's own sequence there",
              onClick: () => {
                self.setRepeatNames(!self.repeatNames)
              },
            },
          ]
        : []
    },
    graphMenuItems(): MenuItem[] {
      return [
        {
          label: `Layout: ${this.layoutLabel()}`,
          icon: HubIcon,
          subMenu: this.layoutMenuItems(),
        },
        ...this.linksMenuItems(),
        {
          label: `Color: ${self.colorSchemeLock?.value ?? this.colorLabel(self.chosenNodeColor)}`,
          icon: PaletteIcon,
          disabled: self.colorSchemeLock !== undefined,
          disabledHelpText: self.colorSchemeLock?.why,
          subMenu: radioItems(
            NODE_COLOR_PRESETS.map(({ value }) => ({
              value,
              label: this.colorLabel(value),
            })),
            self.chosenNodeColor,
            self.setNodeColor,
          ),
        },
        {
          label: 'Show',
          icon: VisibilityIcon,
          subMenu: this.showMenuItems(),
        },
      ]
    },
    // the graph's way out, in the "Launch view" submenu every view shares
    launchMenuItems(): MenuItem[] {
      const items: MenuItem[] = []
      const contributors = self.launchableAssemblies
      const reference = self.graphRegion?.assemblyName
      for (const item of graphLaunchMenuItems({
        contributors,
        linearContributors: self.host
          ? contributors.filter(c => c.sample !== reference)
          : contributors,
        syntenyTracks: self.syntenyLaunchTracks,
        onShowLinear: target => {
          self.showInLinearView(target)
        },
        onShowSynteny: trackId => {
          self.showSyntenyView(trackId)
        },
      })) {
        pushLaunchItem(items, item)
      }
      return items
    },
  }))
