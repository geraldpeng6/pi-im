#!/usr/bin/env node
/**
 * Fails when the zh and en dictionaries drift: missing keys, extra keys, empty
 * values, or mismatched `{placeholder}` names.
 */
import { en } from "../src/locales/en.ts";
import { zh } from "../src/locales/zh.ts";

const problems = [];
const enKeys = Object.keys(en);
const zhKeys = new Set(Object.keys(zh));

for (const key of enKeys) {
  if (!zhKeys.has(key)) problems.push(`zh: missing key "${key}"`);
  const value = zh[key];
  if (typeof value !== "string" || !value.trim()) problems.push(`zh: empty value for "${key}"`);
  const expected = placeholders(en[key]);
  const actual = placeholders(typeof value === "string" ? value : "");
  if (expected.join() !== actual.join()) {
    problems.push(`zh: placeholder mismatch for "${key}" — expected ${expected.join(", ") || "(none)"}, got ${actual.join(", ") || "(none)"}`);
  }
}

for (const key of zhKeys) {
  if (!(key in en)) problems.push(`en: missing key "${key}"`);
}

for (const key of enKeys) {
  if (typeof en[key] !== "string" || !en[key].trim()) problems.push(`en: empty value for "${key}"`);
}

function placeholders(value) {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

if (problems.length) {
  console.error(`i18n check failed (${problems.length}):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

console.log(`i18n ok — ${enKeys.length} keys in zh/en`);
