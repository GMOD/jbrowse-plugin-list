// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/util/color-bits/convert.ts (multiply, TransferFunction, NAMED_TRANSFER_FN, NAMED_GAMUTS, degToRad, radToDeg, applyTransferFns, OKLAB_TO_LMS_MATRIX, LMS_TO_OKLAB_MATRIX, XYZ_TO_LMS_MATRIX, LMS_TO_XYZ_MATRIX, XYZD65_TO_XYZD50_MATRIX, XYZD50_TO_XYZD65_MATRIX, oklabToXyzd65, xyzd65ToOklab, lchToLab, labToLch, xyzd50ToD65, xyzd65ToD50, srgbToXyzd50, xyzd50ToSrgb, oklchToXyzd50, xyzd50ToOklch, D50_X, D50_Y, D50_Z, xyzd50ToLab)
// sha256 d77c4496f9144245d97fd60708109146cbb5fd448b4f7cf97c754ef0a3b25530 of what follows; edit the host and re-sync.

// Copyright 2022 The Chromium Authors. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.
//
// Source: https://github.com/ChromeDevTools/devtools-frontend/blob/c51201e6ee70370f7f1ac8a1a49dca7d4561aeaa/front_end/core/common/ColorConverter.ts
// License: https://github.com/ChromeDevTools/devtools-frontend/blob/c51201e6ee70370f7f1ac8a1a49dca7d4561aeaa/LICENSE

/**
 * Implementation of this module and all the tests are heavily influenced by
 * https://source.chromium.org/chromium/chromium/src/+/main:ui/gfx/color_conversions.cc
 */

function multiply(
  matrix: [number, number, number][],
  other: [number, number, number],
): [number, number, number] {
  const dst: [number, number, number] = [0, 0, 0]
  for (let row = 0; row < 3; ++row) {
    dst[row] =
      matrix[row]![0] * other[0] +
      matrix[row]![1] * other[1] +
      matrix[row]![2] * other[2]
  }
  return dst
}

// A transfer function mapping encoded values to linear values,
// represented by this 7-parameter piecewise function:
//
//   linear = sign(encoded) *  (c*|encoded| + f)       , 0 <= |encoded| < d
//          = sign(encoded) * ((a*|encoded| + b)^g + e), d <= |encoded|
//
// (A simple gamma transfer function sets g to gamma and a to 1.)
class TransferFunction {
  g: number
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number

  constructor(g: number, a: number, b = 0, c = 0, d = 0, e = 0, f = 0) {
    this.g = g
    this.a = a
    this.b = b
    this.c = c
    this.d = d
    this.e = e
    this.f = f
  }

  eval(val: number) {
    const sign = val < 0 ? -1 : 1
    const abs = val * sign
    if (abs < this.d) {
      return sign * (this.c * abs + this.f)
    }
    return sign * (Math.pow(this.a * abs + this.b, this.g) + this.e)
  }
}

const NAMED_TRANSFER_FN = {
  sRGB: new TransferFunction(
    2.4,
    1 / 1.055,
    0.055 / 1.055,
    1 / 12.92,
    0.04045,
    0,
    0,
  ),
  sRGB_INVERSE: new TransferFunction(
    0.416667,
    1.13728,
    -0,
    12.92,
    0.0031308,
    -0.0549698,
    -0,
  ),
  proPhotoRGB: new TransferFunction(1.8, 1),
  proPhotoRGB_INVERSE: new TransferFunction(0.555556, 1, -0, 0, 0, 0, 0),
  k2Dot2: new TransferFunction(2.2, 1),
  k2Dot2_INVERSE: new TransferFunction(0.454545, 1),
  rec2020: new TransferFunction(
    2.22222,
    0.909672,
    0.0903276,
    0.222222,
    0.0812429,
    0,
    0,
  ),
  rec2020_INVERSE: new TransferFunction(
    0.45,
    1.23439,
    -0,
    4.5,
    0.018054,
    -0.0993195,
    -0,
  ),
}

const NAMED_GAMUTS: Record<string, [number, number, number][]> = {
  sRGB: [
    [0.436065674, 0.385147095, 0.143066406],
    [0.222488403, 0.716873169, 0.06060791],
    [0.013916016, 0.097076416, 0.714096069],
  ],
  sRGB_INVERSE: [
    [3.134112151374599, -1.6173924597114966, -0.4906334036481285],
    [-0.9787872938826594, 1.9162795854799963, 0.0334547139520088],
    [0.07198304248352326, -0.2289858493321844, 1.4053851325241447],
  ],
  displayP3: [
    [0.515102, 0.291965, 0.157153],
    [0.241182, 0.692236, 0.0665819],
    [-0.00104941, 0.0418818, 0.784378],
  ],
  displayP3_INVERSE: [
    [2.404045155982687, -0.9898986932663839, -0.3976317191366333],
    [-0.8422283799266768, 1.7988505115115485, 0.016048170293157416],
    [0.04818705979712955, -0.09737385156228891, 1.2735066448052303],
  ],
  adobeRGB: [
    [0.60974, 0.20528, 0.14919],
    [0.31111, 0.62567, 0.06322],
    [0.01947, 0.06087, 0.74457],
  ],
  adobeRGB_INVERSE: [
    [1.9625385510109137, -0.6106892546501431, -0.3413827467482388],
    [-0.9787580455521, 1.9161624707082339, 0.03341676594241408],
    [0.028696263137883395, -0.1406807819331586, 1.349252109991369],
  ],
  rec2020: [
    [0.673459, 0.165661, 0.1251],
    [0.279033, 0.675338, 0.0456288],
    [-0.00193139, 0.0299794, 0.797162],
  ],
  rec2020_INVERSE: [
    [1.647275201661012, -0.3936024771460771, -0.23598028884792507],
    [-0.6826176165196962, 1.647617775014935, 0.01281626807852422],
    [0.029662725298529837, -0.06291668721366285, 1.2533964313435522],
  ],
  xyz: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
}

function degToRad(deg: number) {
  return deg * (Math.PI / 180)
}

function radToDeg(rad: number) {
  return rad * (180 / Math.PI)
}

function applyTransferFns(
  fn: TransferFunction,
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  return [fn.eval(r), fn.eval(g), fn.eval(b)]
}

const OKLAB_TO_LMS_MATRIX: [number, number, number][] = [
  [0.9999999984505198, 0.3963377921737679, 0.2158037580607588],
  [1.000000008881761, -0.10556134232365635, -0.06385417477170591],
  [1.00000005467241, -0.0894841820949658, -1.2914855378640917],
]

const LMS_TO_OKLAB_MATRIX: [number, number, number][] = [
  [0.2104542553, 0.7936177849999999, -0.0040720468],
  [1.9779984951000003, -2.4285922049999997, 0.4505937099000001],
  [0.025904037099999982, 0.7827717662, -0.8086757660000001],
]

const XYZ_TO_LMS_MATRIX: [number, number, number][] = [
  [0.8190224432164319, 0.3619062562801221, -0.12887378261216414],
  [0.0329836671980271, 0.9292868468965546, 0.03614466816999844],
  [0.048177199566046255, 0.26423952494422764, 0.6335478258136937],
]

const LMS_TO_XYZ_MATRIX: [number, number, number][] = [
  [1.226879873374156, -0.5578149965554814, 0.2813910501772159],
  [-0.040575762624313734, 1.1122868293970596, -0.07171106666151703],
  [-0.07637294974672144, -0.4214933239627915, 1.586924024427242],
]

const XYZD65_TO_XYZD50_MATRIX: [number, number, number][] = [
  [1.0478573189120088, 0.022907374491829943, -0.050162247377152525],
  [0.029570500050499514, 0.9904755577034089, -0.017061518194840468],
  [-0.00924047197558879, 0.015052921526981566, 0.7519708530777581],
]

const XYZD50_TO_XYZD65_MATRIX: [number, number, number][] = [
  [0.9555366447632887, -0.02306009252137888, 0.06321844147263304],
  [-0.028315378228764922, 1.009951351591575, 0.021026001591792402],
  [0.012308773293784308, -0.02050053471777469, 1.3301947294775631],
]

export function oklabToXyzd65(
  l: number,
  a: number,
  b: number,
): [number, number, number] {
  const labInput: [number, number, number] = [l, a, b]
  const lmsIntermediate = multiply(OKLAB_TO_LMS_MATRIX, labInput)
  lmsIntermediate[0] =
    lmsIntermediate[0] * lmsIntermediate[0] * lmsIntermediate[0]
  lmsIntermediate[1] =
    lmsIntermediate[1] * lmsIntermediate[1] * lmsIntermediate[1]
  lmsIntermediate[2] =
    lmsIntermediate[2] * lmsIntermediate[2] * lmsIntermediate[2]
  return multiply(LMS_TO_XYZ_MATRIX, lmsIntermediate)
}

export function xyzd65ToOklab(
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const xyzInput: [number, number, number] = [x, y, z]
  const lmsIntermediate = multiply(XYZ_TO_LMS_MATRIX, xyzInput)
  lmsIntermediate[0] = Math.pow(lmsIntermediate[0], 1 / 3)
  lmsIntermediate[1] = Math.pow(lmsIntermediate[1], 1 / 3)
  lmsIntermediate[2] = Math.pow(lmsIntermediate[2], 1 / 3)
  const labOutput = multiply(LMS_TO_OKLAB_MATRIX, lmsIntermediate)
  return [labOutput[0], labOutput[1], labOutput[2]]
}

export function lchToLab(
  l: number,
  c: number,
  h: number | undefined,
): [number, number, number] {
  if (h === undefined) {
    return [l, 0, 0]
  }
  return [l, c * Math.cos(degToRad(h)), c * Math.sin(degToRad(h))]
}

export function labToLch(
  l: number,
  a: number,
  b: number,
): [number, number, number] {
  return [l, Math.hypot(a, b), radToDeg(Math.atan2(b, a))]
}

export function xyzd50ToD65(
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  return multiply(XYZD50_TO_XYZD65_MATRIX, [x, y, z])
}

export function xyzd65ToD50(
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  return multiply(XYZD65_TO_XYZD50_MATRIX, [x, y, z])
}

export function srgbToXyzd50(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const [mappedR, mappedG, mappedB] = applyTransferFns(
    NAMED_TRANSFER_FN.sRGB,
    r,
    g,
    b,
  )
  return multiply(NAMED_GAMUTS.sRGB!, [mappedR, mappedG, mappedB])
}

export function xyzd50ToSrgb(
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const rgbOutput = multiply(NAMED_GAMUTS.sRGB_INVERSE!, [x, y, z])
  return applyTransferFns(
    NAMED_TRANSFER_FN.sRGB_INVERSE,
    rgbOutput[0],
    rgbOutput[1],
    rgbOutput[2],
  )
}

export function oklchToXyzd50(
  lInput: number,
  c: number,
  h: number,
): [number, number, number] {
  const [l, a, b] = lchToLab(lInput, c, h)
  const [x65, y65, z65] = oklabToXyzd65(l, a, b)
  return xyzd65ToD50(x65, y65, z65)
}

export function xyzd50ToOklch(
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const [x65, y65, z65] = xyzd50ToD65(x, y, z)
  const [l, a, b] = xyzd65ToOklab(x65, y65, z65)
  return labToLch(l, a, b)
}

const D50_X = 0.9642

const D50_Y = 1

const D50_Z = 0.8251

export function xyzd50ToLab(
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  function labTransferFunction(t: number) {
    const deltaLimit = (24 / 116) * (24 / 116) * (24 / 116)
    if (t <= deltaLimit) {
      return (841 / 108) * t + 16 / 116
    }
    return Math.pow(t, 1 / 3)
  }
  x = labTransferFunction(x / D50_X)
  y = labTransferFunction(y / D50_Y)
  z = labTransferFunction(z / D50_Z)
  const l = 116 * y - 16
  const a = 500 * (x - y)
  const bOut = 200 * (y - z)
  return [l, a, bOut]
}
