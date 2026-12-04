import * as THREE from "three";
import { resolveCaptureShots } from "../contract";
import type { Layer, ProductConfig } from "../types";
import type { CaptureRequest } from "./capture";
import { zoneCameraPosition } from "./zone-camera";

/**
 * Mockup shots for a design: the body angles (front, back, left, right, 3/4; positions from the product's `capture.shots`,
 * defaults for missing ones, never closer than the studio framing distance) plus a `detail` close-up for each print zone
 * that carries visible artwork (framed on that zone with the zone camera).
 */
export function planMockupShots(product: ProductConfig, layers: Layer[]): CaptureRequest[] {
  const target = product.camera.target;
  const home = product.camera.position;
  const t = new THREE.Vector3(...target);
  const homeDist = Math.max(0.5, new THREE.Vector3(...home).distanceTo(t));
  // Backend/config shot distances are often closer than the studio view (e.g. 1.05 vs ~1.7) and, with the square
  // capture frame, crop the model at the bottom and sides. Keep each shot's DIRECTION but never go closer than the
  // distance that frames the whole product in the studio.
  const out: CaptureRequest[] = resolveCaptureShots(product.capture.shots).map((s) => ({ angle: s.angle, position: fitShot(s.position, t, homeDist) }));
  const printedIds = new Set(layers.filter((l) => l.visible).map((l) => l.zoneId));
  for (const z of product.printZones) {
    if (!printedIds.has(z.id)) continue;
    const cam = new THREE.Vector3(...zoneCameraPosition(z, target, home));
    const focus = new THREE.Vector3(...z.position);
    const dir = cam.sub(t).normalize();
    const pos = focus.clone().add(dir.multiplyScalar(Math.max(0.5, homeDist * 0.45)));
    out.push({ angle: "detail", position: [pos.x, pos.y, pos.z], lookAt: [focus.x, focus.y, focus.z], zoneId: z.id, zoneName: z.label });
  }
  return out;
}

/** Same direction from the target, distance at least `minDist` (keeps the whole model inside the frame). */
export function fitShot(pos: [number, number, number], target: THREE.Vector3, minDist: number): [number, number, number] {
  const v = new THREE.Vector3(...pos).sub(target);
  const d = v.length();
  if (d >= minDist || d === 0) return pos;
  v.multiplyScalar(minDist / d).add(target);
  return [v.x, v.y, v.z];
}
