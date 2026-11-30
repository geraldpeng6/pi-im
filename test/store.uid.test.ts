import assert from "node:assert/strict";
import test from "node:test";
import { uid, uuidFromBytes } from "../src/lib/store.ts";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("uuidFromBytes formats a v4 UUID and patches version/variant bits", () => {
  const uuid = uuidFromBytes(Uint8Array.from({ length: 16 }, (_, i) => i));
  assert.equal(uuid, "00010203-0405-4607-8809-0a0b0c0d0e0f");
  assert.match(uuid, V4);
});

test("uuidFromBytes keeps only the first 16 bytes", () => {
  assert.match(uuidFromBytes(new Uint8Array(32)), V4);
});

test("uid falls back to getRandomValues without randomUUID", () => {
  const original = globalThis.crypto;
  const randomUUID = original.randomUUID;
  const seen = new Set<string>();
  for (let i = 0; i < 50; i += 1) seen.add(uid());
  assert.equal(seen.size, 50);
  for (const id of seen) assert.match(id, V4);

  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: { getRandomValues: original.getRandomValues.bind(original) },
  });
  try {
    assert.match(uid(), V4);
  } finally {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: original });
    assert.equal(globalThis.crypto.randomUUID, randomUUID);
  }
});

test("uid still works without any crypto", () => {
  const original = globalThis.crypto;
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: undefined });
  try {
    assert.match(uid(), V4);
  } finally {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: original });
  }
});
