import { DisplayType } from '@jbrowse/core/pluggableElementTypes'
import { getContainingView, getSession } from '@jbrowse/core/util'
import { getConfAssemblyNamesOrNone } from '@jbrowse/core/util/tracks'
import { types } from '@jbrowse/mobx-state-tree'

import { hostWindow, isLinearHost } from '../GraphGenomeView/host.ts'
import { adapterTypeName } from '../adapterNames.ts'
import { trackAdapterSnapshot } from '../graphTrackConfig.ts'
import { floorOf, pinnedLocus, pinnedOf, warningPrefix } from './pinned.ts'

import type { FloorBp, Pinned } from './pinned.ts'
import type PluginManager from '@jbrowse/core/PluginManager'
import type { AnyTrackConfig } from '@jbrowse/core/configuration'
import type { MenuItem } from '@jbrowse/core/ui'
import type {
  IAnyStateTreeNode,
  IModelType,
  ModelProperties,
} from '@jbrowse/mobx-state-tree'

// By track type, not display name, which has changed across releases; the
// mixin is inert off a GfaWalksFormsAdapter track
export function takesFormsMenu(display: DisplayType) {
  return (
    display.viewType === 'LinearGenomeView' &&
    [display.trackType].flat().includes('VariantTrack')
  )
}

export const FLOORS: { label: string; value: FloorBp }[] = [
  { label: 'Auto', value: 'auto' },
  { label: '50 bp', value: 50 },
  { label: '1 kb', value: 1000 },
  { label: '10 kb', value: 10_000 },
]

export function pinnedLabel(pinned: Pinned | undefined, forms?: number) {
  return pinned
    ? `Pinned to ${pinnedLocus(pinned)}${forms === undefined ? '' : ` · ${forms} form${forms === 1 ? '' : 's'}`}`
    : 'Not pinned'
}

interface FormsHost {
  parentTrack: { configuration: AnyTrackConfig }
  sourcesBase?: Record<string, unknown>[]
  trackMenuItems: () => MenuItem[]
  setSources?(sources: unknown, adapterConfig?: unknown): void
  setShowReference?(show: boolean): void
}

interface Snackbar {
  snackbarMessages?: { message: string }[]
  removeSnackbarMessage?: (message: string) => void
}

function clearWarnings(
  node: IAnyStateTreeNode,
  windows: (Pinned | undefined)[],
) {
  const session = getSession(node) as unknown as Snackbar
  const prefixes = windows.flatMap(w => (w ? [warningPrefix(w)] : []))
  for (const { message } of [...(session.snackbarMessages ?? [])]) {
    if (prefixes.some(p => message.startsWith(p))) {
      session.removeSnackbarMessage?.(message)
    }
  }
}

/**
 * Gives a GfaWalksFormsAdapter track's display a pinned window and floor of its
 * own, which the display stores in the session and sends in the adapter config
 * with each request. A config edit would change the track's RPC session id
 * and move the requests to a worker without the cut; display state leaves it.
 */
export function withFormsMenu<
  PROPS extends ModelProperties,
  HOST extends FormsHost,
>(model: IModelType<PROPS, HOST>) {
  return model
    .props({
      formsPinned: types.maybe(types.frozen<Pinned>()),
      formsFloorBp: types.maybe(types.frozen<FloorBp>()),
    })
    .views(self => ({
      get configuredAdapter() {
        return trackAdapterSnapshot(self.parentTrack.configuration)
      },
      get walkForms() {
        return (
          adapterTypeName(this.configuredAdapter.type) ===
          'GfaWalksFormsAdapter'
        )
      },
    }))
    .views(self => ({
      get pinnedAliases() {
        const pinned = pinnedOf(
          self.formsPinned ?? self.configuredAdapter.pinned,
        )
        const [assemblyName] = getConfAssemblyNamesOrNone(
          self.parentTrack.configuration,
        )
        const assembly =
          pinned && assemblyName
            ? getSession(self).assemblyManager.get(assemblyName)
            : undefined
        return pinned && assembly
          ? assembly.getAliasesForRefName(pinned.refName)
          : []
      },
    }))
    .views(self => ({
      get adapterConfig() {
        const conf = self.configuredAdapter
        return self.walkForms
          ? {
              ...conf,
              ...(self.formsPinned ? { pinned: self.formsPinned } : {}),
              ...(self.pinnedAliases.length > 0
                ? { pinnedAliases: self.pinnedAliases }
                : {}),
              ...(self.formsFloorBp === undefined
                ? {}
                : { floorBp: self.formsFloorBp }),
            }
          : conf
      },
      get formsWindow() {
        return pinnedOf(this.adapterConfig.pinned)
      },
      get formsFloor() {
        return floorOf(this.adapterConfig.floorBp)
      },
      get formsCount() {
        return self.sourcesBase?.reduce(
          (n, row) => n + (Number(row.forms) || 1),
          0,
        )
      },
      get visibleWindow(): Pinned | undefined {
        const view: unknown = getContainingView(self)
        const window = isLinearHost(view) ? hostWindow(view) : undefined
        return window && window.end > window.start
          ? {
              refName: window.refName,
              start: Math.max(0, Math.floor(window.start)),
              end: Math.ceil(window.end),
            }
          : undefined
      },
    }))
    .volatile(() => ({
      warnedWindow: undefined as Pinned | undefined,
      formsReferenceShown: false,
    }))
    .actions(self => {
      const { setSources: superSetSources, setShowReference } = self
      const clearFormsWarnings = () => {
        clearWarnings(self, [self.warnedWindow, self.formsWindow])
      }
      return {
        setFormsPinned(pinned: Pinned) {
          clearFormsWarnings()
          self.formsPinned = pinned
        },
        setFormsFloorBp(floorBp: FloorBp) {
          clearFormsWarnings()
          self.formsFloorBp = floorBp
        },
        // Core posts the new forms' warnings right after this, so the old
        // ones come down first
        setSources(sources: unknown, adapterConfig?: unknown) {
          if (self.walkForms) {
            clearFormsWarnings()
            self.warnedWindow = self.formsWindow
            // A row with no genotype says nothing, but core fills it with the
            // reference grey unless reference calls draw as cells. Once per
            // page load, so a user who turns them off keeps them off until
            // then; not saved, since a shared session may not carry the setting
            if (!self.formsReferenceShown) {
              self.formsReferenceShown = true
              setShowReference?.(true)
            }
          }
          superSetSources?.(sources, adapterConfig)
        },
      }
    })
    .views(self => {
      const { trackMenuItems: superTrackMenuItems } = self
      return {
        formsMenuItems(): MenuItem[] {
          const pinned = self.formsWindow
          const visible = self.visibleWindow
          return [
            {
              label: pinnedLabel(pinned, self.formsCount),
              disabled: true,
              onClick: () => {},
            },
            {
              label: 'Re-pin to visible region',
              helpText:
                'Cut the forms from the region the view shows. Panning and zooming leave the forms alone',
              disabled:
                !visible ||
                (pinned !== undefined &&
                  pinnedLocus(visible) === pinnedLocus(pinned)),
              onClick: () => {
                if (visible) {
                  self.setFormsPinned(visible)
                }
              },
            },
            {
              label: 'Hide changes under',
              subMenu: FLOORS.map(({ label, value }) => ({
                label,
                type: 'radio' as const,
                checked: self.formsFloor === value,
                onClick: () => {
                  self.setFormsFloorBp(value)
                },
              })),
            },
          ]
        },
        trackMenuItems(): MenuItem[] {
          return self.walkForms
            ? [...superTrackMenuItems(), ...this.formsMenuItems()]
            : superTrackMenuItems()
        },
      }
    })
}

export default function GfaWalksFormsMenuF(pluginManager: PluginManager) {
  pluginManager.addToExtensionPoint('Core-extendPluggableElement', element => {
    if (element instanceof DisplayType && takesFormsMenu(element)) {
      element.extendStateModel(withFormsMenu)
    }
    return element
  })
}

export function warnIfNoFormsDisplay(pluginManager: PluginManager) {
  const displays = pluginManager.getElementTypesInGroup('display')
  if (!displays.some(d => d instanceof DisplayType && takesFormsMenu(d))) {
    console.warn(
      'jbrowse-plugin-graphgenomeviewer: no linear VariantTrack display is registered, so GfaWalksFormsAdapter tracks get no pin or floor menu',
    )
  }
}
