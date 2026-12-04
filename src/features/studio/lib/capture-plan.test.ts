import { describe, expect, it } from "vitest";
import { planMockupShots } from "./capture-plan";
import type { Layer, ProductConfig } from "../types";

const z = (id: string, rotation: [number, number, number]) => ({
  id, label: id, kind: "decal", position: [0, 0, 0.15], rotation, size: [0.2, 0.2], printAreaCm: [30, 40],
  cameraPosition: [0, 0.05, 1.7], allowedMethods: [],
});
const product = {
  camera: { target: [0, 0, 0], position: [0, 0.05, 1.7] },
  capture: { shots: [{ angle: "front", position: [0, 0.05, 1.4] }] },
  printZones: [z("front", [0, 0, 0]), z("back", [0, Math.PI, 0]), z("sleeve", [0, Math.PI / 2, 0])],
} as unknown as ProductConfig;
const layer = (zoneId: string, visible = true) => ({ id: zoneId, zoneId, visible }) as Layer;
const angles = (s: { angle: string }[]) => s.map((x) => x.angle);

describe("planMockupShots", () => {
  it("always captures five body angles, config positions winning and defaults filling the rest", () => {
    const shots = planMockupShots(product, []);
    expect(angles(shots)).toEqual(["front", "back", "left", "right", "three_quarter"]);
    // Config asked for 1.4 (closer than the studio framing of 1.7): kept in direction, pulled back so the model is not cropped.
    expect(shots[0]!.position[2]).toBeCloseTo(1.7, 3);
    expect(shots[1]!.position[2]).toBeLessThan(-1);
  });
  it("adds one zone close-up per zone with visible artwork", () => {
    const shots = planMockupShots(product, [layer("front"), layer("back"), layer("sleeve", false)]);
    expect(angles(shots)).toEqual(["front", "back", "left", "right", "three_quarter", "detail", "detail"]);
    expect(shots.filter((s) => s.zoneId).map((s) => s.zoneId)).toEqual(["front", "back"]);
  });
  it("frames the close-up on the zone, from its facing side", () => {
    const back = planMockupShots(product, [layer("back")]).find((s) => s.zoneId === "back")!;
    expect(back.zoneName).toBe("back");
    expect(back.lookAt).toEqual([0, 0, 0.15]);
    expect(back.position[2]).toBeLessThan(0);
  });
});
