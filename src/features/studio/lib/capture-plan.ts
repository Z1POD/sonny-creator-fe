import * as THREE from "three";
import { resolveCaptureShots } from "../contract";
import type { Layer, ProductConfig } from "../types";
import type { CaptureRequest } from "./capture";
import { zoneCameraPosition } from "./zone-camera";

/**
 * Mockup shots for a design: the five body angles (front, back, left, right, 3/4; positions from the product's
 * `capture.shots`, defaults for missing ones) plus one close-up per print zone that carries visible artwork,
 * framed on that zone with the zone camera.
 */
export function planMockupShots(product: ProductConfig, layers: Layer[]): CaptureRequest[] {
  const target = product.camera.target;
  const home = product.camera.position;
  const out: CaptureRequest[] = resolveCaptureShots(product.capture.shots).map((s) => ({ angle: s.angle, position: s.position }));
  const printedIds = new Set(layers.filter((l) => l.visible).map((l) => l.zoneId));
  const t = new THREE.Vector3(...target);
  const homeDist = Math.max(0.5, new THREE.Vector3(...home).distanceTo(t));
  for (const z of product.printZones) {
    if (!printedIds.has(z.id)) continue;
    const cam = new THREE.Vector3(...zoneCameraPosition(z, target, home));
    const focus = new THREE.Vector3(...z.position);
    const dir = cam.sub(t).normalize();
    const pos = focus.clone().add(dir.multiplyScalar(Math.max(0.5, homeDist * 0.45)));
    out.push({ angle: "zone", position: [pos.x, pos.y, pos.z], lookAt: [focus.x, focus.y, focus.z], zoneId: z.id, zoneName: z.label });
  }
  return out;
}
