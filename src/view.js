// Orthographic view maths. Deliberately free of Three.js so the rules can be tested in Node.

export const ISO_EL = Math.atan(1 / Math.SQRT2); // 35.26°, the classic isometric elevation
export const ISO_AZ = Math.PI / 4;

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function makeView(az = ISO_AZ, el = ISO_EL) {
  const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(el), ce = Math.cos(el);
  return {
    az, el,
    right: [ca, 0, -sa],
    up: [-se * sa, ce, -se * ca],
    toCam: [ce * sa, se, ce * ca], // points from the scene towards the camera
  };
}

/** World point -> [screen x, screen y, depth]; larger depth is nearer to the camera. */
export const project = (v, p) => [dot(v.right, p), dot(v.up, p), dot(v.toCam, p)];
