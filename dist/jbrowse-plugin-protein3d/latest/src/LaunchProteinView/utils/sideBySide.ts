import { readStorage, writeStorage } from '../../storage'
import { isRecord } from './isRecord'

// Self-contained launch preference (NOT the global/core preferences system):
// whether a protein view launched from a genome feature opens side-by-side with
// its connected genome view (left genome | right protein) instead of stacked.
const SIDE_BY_SIDE_KEY = 'proteinView-launchSideBySide'

// Default to side-by-side: a connected genome+protein pair reads best as a
// left/right split. Users can turn it off in the launch dialog's settings.
const DEFAULT_SIDE_BY_SIDE = true

export function getLaunchSideBySide() {
  const stored = readStorage(SIDE_BY_SIDE_KEY)
  return stored === undefined ? DEFAULT_SIDE_BY_SIDE : stored === 'true'
}

export function setLaunchSideBySide(value: boolean) {
  writeStorage(SIDE_BY_SIDE_KEY, value ? 'true' : 'false')
}

// The split is a session action that only the web/desktop session has, so
// feature-detect before using. A host whose workspace is always on has
// `moveViewToSplit`, the action its View menu uses; one from before has the
// pair below.
interface SessionWithMoves {
  moveViewToSplit: (viewId: string, direction: 'row' | 'column') => unknown
}

interface SessionWithWorkspaces {
  setUseWorkspaces: (useWorkspaces: boolean) => void
  setPendingMove: (move: { type: 'splitRight'; viewId: string }) => void
}

function isSessionWithMoves(session: object): session is SessionWithMoves {
  return (
    'moveViewToSplit' in session &&
    typeof session.moveViewToSplit === 'function'
  )
}

// Warned at most once: this is a property of the host, so it is the same answer
// every launch, and a dialog the user reopens should not stack up console noise.
let warnedPartial = false

function isSessionWithWorkspaces(
  session: object,
): session is SessionWithWorkspaces {
  const canEnable =
    'setUseWorkspaces' in session &&
    typeof session.setUseWorkspaces === 'function'
  const canPlace =
    'setPendingMove' in session && typeof session.setPendingMove === 'function'

  // Missing BOTH is an embedded session, with no workspaces to ask for. Missing
  // ONE means the host moved the action out from under us: jbrowse-web once
  // folded `setPendingMove` into its layout `init`, and the views quietly
  // stacked for weeks, so that shape warns.
  if (canEnable !== canPlace && !warnedPartial) {
    warnedPartial = true
    console.warn(
      `jbrowse-plugin-protein3d: this session supports workspaces but not ` +
        `${canPlace ? 'setUseWorkspaces' : 'setPendingMove'}, so the ` +
        `side-by-side launch was skipped and the views will stack. The session ` +
        `API moved and the plugin needs updating to match.`,
    )
  }
  return canEnable && canPlace
}

// The host's tab and panel lookups, which a launch beside an earlier view uses
// to join that view's cell; a session without them splits as before.
interface SessionWithCells {
  views: readonly object[]
  moveViewToTab: (viewId: string, tabId: string) => void
  tabContainingView: (viewId: string) => { tab: { id: string } } | undefined
  panelContainingView: (viewId: string) => { id: string } | undefined
}

function isSessionWithCells(session: object): session is SessionWithCells {
  return (
    'views' in session &&
    Array.isArray(session.views) &&
    'moveViewToTab' in session &&
    typeof session.moveViewToTab === 'function' &&
    'tabContainingView' in session &&
    typeof session.tabContainingView === 'function' &&
    'panelContainingView' in session &&
    typeof session.panelContainingView === 'function'
  )
}

function connects(link: unknown, connectedViewId: string) {
  return isRecord(link) && link.connectedViewId === connectedViewId
}

// a 1D view holds its link itself, a 3D view on each structure
function linkedTo(view: object, connectedViewId: string) {
  return (
    ('proteinLinkage' in view &&
      connects(view.proteinLinkage, connectedViewId)) ||
    ('structures' in view &&
      Array.isArray(view.structures) &&
      view.structures.some(s => connects(s, connectedViewId)))
  )
}

// The tab of an earlier view linked to the same genome view that sits in a
// cell of its own. The dialog opens from the genome view's menu, so the genome
// view's cell is the active one and splitting it again halves it on every
// launch: genome | iso2 | iso1 at 0.25/0.25/0.5.
function earlierLinkedTab(
  session: object,
  viewId: string,
  connectedViewId: string,
) {
  if (!isSessionWithCells(session)) {
    return undefined
  }
  const genomeCell = session.panelContainingView(connectedViewId)
  for (const v of session.views) {
    if (
      'id' in v &&
      typeof v.id === 'string' &&
      v.id !== viewId &&
      linkedTo(v, connectedViewId)
    ) {
      const cell = session.panelContainingView(v.id)
      if (cell && genomeCell && cell.id !== genomeCell.id) {
        return session.tabContainingView(v.id)?.tab.id
      }
    }
  }
  return undefined
}

/**
 * Place a freshly-added view in a cell to the right of its own, the View menu's
 * "Move to split view (right)". No-op on sessions without a workspace. When an
 * earlier view linked to `connectedViewId` already has a cell of its own, the
 * view joins that cell's tabs instead of splitting again.
 */
export function launchViewSideBySide(
  session: object,
  viewId: string,
  connectedViewId?: string,
) {
  const tabId = connectedViewId
    ? earlierLinkedTab(session, viewId, connectedViewId)
    : undefined
  if (tabId !== undefined && isSessionWithCells(session)) {
    session.moveViewToTab(viewId, tabId)
  } else if (isSessionWithMoves(session)) {
    session.moveViewToSplit(viewId, 'row')
  } else if (isSessionWithWorkspaces(session)) {
    session.setPendingMove({ type: 'splitRight', viewId })
    session.setUseWorkspaces(true)
  }
}

/**
 * Apply the side-by-side split honoring an explicit override, falling back to
 * the launch-dialog localStorage preference when undefined.
 */
export function maybeLaunchSideBySide(
  session: object,
  viewId: string,
  sideBySide?: boolean,
  connectedViewId?: string,
) {
  if (sideBySide ?? getLaunchSideBySide()) {
    launchViewSideBySide(session, viewId, connectedViewId)
  }
}
