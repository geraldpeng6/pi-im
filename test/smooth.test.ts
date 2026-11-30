import assert from "node:assert/strict";
import test from "node:test";
import { nextRevealed, REVEAL_TUNING } from "../src/lib/smooth.ts";

test("reveals one character with no backlog", () => {
  assert.equal(nextRevealed(0, 1, false), 1);
  assert.equal(nextRevealed(10, 11, false), 11);
});

test("keeps up with the target instead of stalling", () => {
  assert.equal(nextRevealed(0, 1000, false), 4);
  assert.equal(nextRevealed(900, 1000, false) - 900, 4);
});

test("paces proportionally between the bounds", () => {
  assert.equal(nextRevealed(0, REVEAL_TUNING.span, false), 2);
  assert.equal(nextRevealed(0, REVEAL_TUNING.span * 3, false), 4);
  assert.equal(nextRevealed(0, 2, false), 2);
});

test("never passes the target", () => {
  for (let length = 0; length <= 20; length += 1) {
    for (let shown = 0; shown <= 25; shown += 1) {
      const next = nextRevealed(shown, length, false);
      assert.ok(next <= length, `${shown}/${length} -> ${next}`);
      assert.ok(next >= Math.min(shown, length), `${shown}/${length} -> ${next} went backwards`);
    }
  }
});

test("snaps to the end when complete or covered", () => {
  assert.equal(nextRevealed(0, 500, true), 500);
  assert.equal(nextRevealed(500, 500, false), 500);
  assert.equal(nextRevealed(700, 500, false), 500);
});

test("snaps to the start on an empty or reset stream", () => {
  assert.equal(nextRevealed(300, 0, false), 0);
  assert.equal(nextRevealed(300, 12, false), 12);
  assert.equal(nextRevealed(0, 0, true), 0);
});

test("honours custom tuning without dropping below one character", () => {
  const slow = { min: 0, max: 2, span: 1 };
  assert.equal(nextRevealed(0, 10, false, slow), 2);
  assert.equal(nextRevealed(9, 10, false, slow), 10);
});
