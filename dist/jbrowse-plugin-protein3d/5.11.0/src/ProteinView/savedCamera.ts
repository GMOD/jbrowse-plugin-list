import loadMolstar from './loadMolstar'

import type { Camera } from 'molstar/lib/mol-canvas3d/camera'
import type {
  Canvas3D,
  Canvas3DParams,
} from 'molstar/lib/mol-canvas3d/canvas3d'
import type { Vec3 as MolstarVec3 } from 'molstar/lib/mol-math/linear-algebra'

type Triple = [number, number, number]

/**
 * A camera a session or figure fixes, in the structure's own coordinates:
 * where the eye sits, what it looks at and which way is up. `radius` clips
 * the scene to a slab that deep either side of the target, so a filament
 * seen down its axis shows one rung; `mode` defaults to perspective.
 */
export interface SavedCamera {
  position: Triple
  target: Triple
  up: Triple
  radius?: number
  mode?: Camera.Mode
}

/** What fixing and releasing a camera needs of Mol*'s canvas. */
export type CameraCanvas = Pick<
  Canvas3D,
  'props' | 'setProps' | 'requestCameraReset' | 'commited'
>

/**
 * Mol*'s own fog and far clipping, which a clipping radius turns off and a
 * reset does not restore: Mol* carries both over from the camera's last state,
 * and a canvas's `props` report that state.
 */
function defaultDepthCue({ cameraFog, cameraClipping }: typeof Canvas3DParams) {
  const fog = cameraFog.defaultValue
  return {
    fog: fog.name === 'on' ? fog.params.intensity : 0,
    clipFar: cameraClipping.defaultValue.far,
  }
}

export function applySavedCamera(
  canvas: CameraCanvas | undefined,
  molstar: { Vec3: typeof MolstarVec3; Canvas3DParams: typeof Canvas3DParams },
  { position, target, up, radius, mode = 'perspective' }: SavedCamera,
) {
  const { Vec3 } = molstar
  canvas?.setProps({ camera: { mode, manualReset: true } })
  canvas?.requestCameraReset({
    snapshot: {
      mode,
      position: Vec3.create(...position),
      target: Vec3.create(...target),
      up: Vec3.create(...up),
      ...(radius === undefined
        ? defaultDepthCue(molstar.Canvas3DParams)
        : { radius, radiusMax: radius, clipFar: true, fog: 0 }),
    },
  })
}

/**
 * Clips the camera on screen to the scene as it is now, or to the saved
 * `radius`, and leaves the eye where the reader has it. Mol* does this for its
 * own framing alone, so under a saved camera a larger structure loaded later
 * is cut at the first one's depth. Asked for after a commit, since a request
 * replaces one still waiting on it, such as the saved camera's own. Returns
 * what calls the wait off.
 */
function refreshClipping(
  canvas: CameraCanvas | undefined,
  { radius }: SavedCamera,
) {
  // `commited` replays its last commit to a new subscriber
  let replayed = false
  const subscription = canvas?.commited.subscribe(() => {
    if (replayed) {
      subscription?.unsubscribe()
      canvas.requestCameraReset({
        durationMs: 0,
        snapshot: (scene, { state, transition }) => ({
          ...(transition.inTransition ? transition.target : state),
          radius: radius ?? scene.boundingSphereVisible.radius,
        }),
      })
    }
    replayed = true
  })
  return () => {
    subscription?.unsubscribe()
  }
}

/**
 * Hands the camera back to Mol*: its own projection and automatic framing,
 * so a structure loaded later is framed, and its own fog and clipping, then a reset onto the whole scene.
 */
export function releaseSavedCamera(
  canvas: CameraCanvas | undefined,
  params: { Canvas3DParams: typeof Canvas3DParams },
) {
  const { mode, manualReset } = params.Canvas3DParams.camera.defaultValue
  canvas?.setProps({ camera: { mode, manualReset } })
  canvas?.requestCameraReset({
    snapshot: { mode, ...defaultDepthCue(params.Canvas3DParams) },
  })
}

/** What keeping a view's camera reads of the view. */
export interface CameraView<P extends { canvas3d?: CameraCanvas }> {
  readonly plugin: P | undefined
  readonly camera: SavedCamera | undefined
  /** counts the times a camera was asked for, the one in place included */
  readonly cameraRequests: number
  /** every structure loaded and superposed, so the camera frames them all */
  readonly settled: boolean
}

/**
 * Builds the body of the reaction that keeps a view's fixed camera on its
 * canvas. Each camera asked for is applied once per plugin, when every structure
 * has settled; the reader moves it from there, and a later settling, after a
 * chain pick or an added structure, or an undo of either, which hands back an
 * equal camera, only clips it to the new scene. When the view's
 * camera is cleared while the canvas still holds one, it is handed back to
 * Mol*. The canvas says whether it holds one, so an undo or a snapshot clearing
 * the camera releases it as applyFigure does.
 */
export function keepSavedCamera<P extends { canvas3d?: CameraCanvas }>(
  view: CameraView<P>,
  onFailure: (plugin: P) => (error: unknown) => void,
) {
  let applied: { plugin: P; request: string } | undefined
  let stopWaiting = () => {}
  return () => {
    const { plugin, camera, cameraRequests } = view
    const canvas = plugin?.canvas3d
    stopWaiting()
    if (!camera) {
      applied = undefined
    }
    if (plugin && camera && view.settled) {
      const request = JSON.stringify([cameraRequests, camera])
      if (applied?.plugin === plugin && applied.request === request) {
        stopWaiting = refreshClipping(canvas, camera)
      } else {
        applied = { plugin, request }
        loadMolstar()
          .then(molstar => {
            applySavedCamera(canvas, molstar, camera)
          })
          .catch(onFailure(plugin))
      }
    } else if (plugin && !camera && canvas?.props.camera.manualReset) {
      loadMolstar()
        .then(molstar => {
          releaseSavedCamera(canvas, molstar)
        })
        .catch(onFailure(plugin))
    }
  }
}

function tripleOf(vector: ArrayLike<number>): Triple {
  const [x, y, z] = Array.from(vector)
  if (x === undefined || y === undefined || z === undefined) {
    throw new Error(`a camera vector has ${vector.length} components, not 3`)
  }
  return [x, y, z]
}

/** What the camera reading needs of Mol*'s canvas. */
export interface LiveCanvas {
  camera: { state: Readonly<Camera.Snapshot> }
  boundingSphereVisible: { radius: number }
}

/**
 * The camera on screen as a SavedCamera, so applying it puts the eye back.
 * Mol* always clips to `radius` around the target; it is left out when that is
 * the visible scene's own radius, which is what a camera without one gets, so
 * the fog a whole-scene view draws survives the round trip.
 */
export function liveCamera(canvas: LiveCanvas): SavedCamera {
  const { position, target, up, radius, mode } = canvas.camera.state
  const sceneRadius = canvas.boundingSphereVisible.radius
  return {
    position: tripleOf(position),
    target: tripleOf(target),
    up: tripleOf(up),
    mode,
    ...(Math.abs(radius - sceneRadius) <= 1e-6 * Math.max(sceneRadius, 1)
      ? {}
      : { radius }),
  }
}
