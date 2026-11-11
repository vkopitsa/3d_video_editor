import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { validateManifest, type StudioManifest } from "@studio/contract";
import studio from "../studio.json";

const manifest = studio as StudioManifest;

const tsxFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? tsxFiles(p) : p.endsWith(".tsx") ? [p] : [];
  });
const source = tsxFiles(join(__dirname)).map((f) => readFileSync(f, "utf8")).join("\n");
const used = [...source.matchAll(/<Part id="([^"]+)"/g)].map((m) => m[1]);

describe("studio.json", () => {
  it("is a valid manifest", () => expect(validateManifest(manifest)).toEqual([]));
  it("has 40-80 parts", () => {
    expect(manifest.parts.length).toBeGreaterThanOrEqual(40);
    expect(manifest.parts.length).toBeLessThanOrEqual(80);
  });
  it("lists every part exactly once in source", () => {
    for (const p of manifest.parts) expect(used.filter((u) => u === p.id), p.id).toHaveLength(1);
  });
  it("has no <Part> in source missing from the manifest", () => {
    const ids = new Set(manifest.parts.map((p) => p.id));
    for (const u of used) expect(ids.has(u), u).toBe(true);
  });
  it("marks repeated parts as instanced", () => {
    const inst = (id: string) => manifest.parts.find((p) => p.id === id)?.instanced;
    for (const id of ["steps", "chain-links", "pallets"]) expect(inst(id), id).toBe(true);
  });
});
