import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { ASIDE, asidePose, dropKeys, liftKeys } from "../public/boxes/lid-pose.js";

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

test("asidePose: the lid ends at 0.42 of its width, tilted 7 degrees, at the top right of the hero", () => {
  const hero = rect(16, 100, 358, 250);
  const lid = rect(16, 110, 358, 31);
  const pose = asidePose(lid, hero);
  assert.equal(pose.rot, -7);
  assert.ok(Math.abs(pose.scale - 0.42) < 1e-9);
  const width = 358 * ASIDE.width;
  assert.ok(Math.abs(pose.dx - (hero.right - 358 * ASIDE.right - width / 2 - (16 + 179))) < 1e-9);
  const height = width / ASIDE.ratio;
  assert.ok(Math.abs(pose.dy - (hero.top + ASIDE.top + height / 2 - (110 + 15.5))) < 1e-9);
});

test("liftKeys and dropKeys: the lid starts and ends at rest or aside, shade and faces fade", () => {
  const pose = { dx: 100, dy: -20, scale: 0.42, rot: -7 };
  const lift = liftKeys(pose);
  assert.match(lift.lid[0].transform, /scale\(1\)/);
  assert.match(lift.lid[lift.lid.length - 1].transform, /scale\(0\.42\)/);
  assert.equal(lift.top[lift.top.length - 1].opacity, 1);
  const drop = dropKeys(pose);
  assert.match(drop.lid[0].transform, /scale\(0\.42\)/);
  assert.match(drop.lid[drop.lid.length - 1].transform, /scale\(1\)/);
  assert.equal(drop.shade[drop.shade.length - 1].opacity, 0);
});
