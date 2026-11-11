import { describe, expect, it, afterEach } from "vitest";
import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireLock, bundleDirFor, releaseLock, workDirFor } from "./render-lib.mjs";

const dir = mkdtempSync(join(tmpdir(), "lock-"));
const lock = join(dir, ".render.lock");
afterEach(() => rmSync(lock, { force: true }));

describe("render dirs", () => {
  it("derive from the --out basename", () => {
    expect(workDirFor("/r/renders/a.mp4")).toBe("/r/renders/.work-a");
    expect(bundleDirFor("/r/renders/a.mp4")).toBe("/r/renders/.bundle-a");
    expect(workDirFor("/r/renders/a.mp4")).not.toBe(workDirFor("/r/renders/b.mp4"));
  });
});

describe("render lock", () => {
  it("writes {pid,out,startedAt} and releases", () => {
    expect(acquireLock(lock, "/x/a.mp4").ok).toBe(true);
    const j = JSON.parse(readFileSync(lock, "utf8"));
    expect(j).toMatchObject({ pid: process.pid, out: "/x/a.mp4" });
    expect(typeof j.startedAt).toBe("string");
    releaseLock(lock);
    expect(existsSync(lock)).toBe(false);
  });
  it("refuses when a live pid (parent) holds it", () => {
    writeFileSync(lock, JSON.stringify({ pid: process.ppid, out: "/x/b.mp4", startedAt: "t" }));
    const r = acquireLock(lock, "/x/a.mp4");
    expect(r.ok).toBe(false);
    expect(r.holder.out).toBe("/x/b.mp4");
  });
  it("takes over a stale lock", () => {
    writeFileSync(lock, JSON.stringify({ pid: 2147483646, out: "/x/b.mp4", startedAt: "t" }));
    expect(acquireLock(lock, "/x/a.mp4").ok).toBe(true);
    expect(JSON.parse(readFileSync(lock, "utf8")).out).toBe("/x/a.mp4");
  });
  it("does not release a lock owned by another pid", () => {
    writeFileSync(lock, JSON.stringify({ pid: process.ppid, out: "o", startedAt: "t" }));
    releaseLock(lock);
    expect(existsSync(lock)).toBe(true);
  });
});
