import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { GitInspector } from "./git-inspector.js";
import { WorkspaceManager } from "./workspace-manager.js";
import {
  MAX_REVIEW_DIFF_CHARS, buildWorkspaceReviewPayload, redactDiffForDisplay
} from "./workspace-review.js";

const run = promisify(execFile);
const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });

describe("redactDiffForDisplay", () => {
  it("oculta secretos probables sin tocar el resto del diff", () => {
    const diff = [
      "+API_TOKEN=abc123supersecret",
      '+  "clientSecret": "hunter2-value"',
      "+Authorization: Bearer abcdefghijklmnop",
      "+key sk-abcdefghijklmnopqrstuv",
      "+url https://user:pass@example.com/x",
      "+titulo = Hola mundo"
    ].join("\n");
    const { text, redacted } = redactDiffForDisplay(diff);
    expect(redacted).toBe(true);
    for (const leak of ["abc123supersecret", "hunter2-value", "abcdefghijklmnop", "sk-abcdefghijklmnopqrstuv", "user:pass"]) {
      expect(text).not.toContain(leak);
    }
    expect(text).toContain("titulo = Hola mundo");
  });

  it("oculta bloques de clave privada", () => {
    const { text } = redactDiffForDisplay("+-----BEGIN PRIVATE KEY-----\n+AAAA\n+-----END PRIVATE KEY-----\n+ok");
    expect(text).not.toContain("AAAA");
    expect(text).toContain("+ok");
  });
});

describe("buildWorkspaceReviewPayload", () => {
  const base = { workspaceId: "w", status: "review" };
  it("marca como obsoleto un hash que ya no coincide y trunca diffs enormes", () => {
    const payload = buildWorkspaceReviewPayload({
      ...base, storedReviewHash: "a",
      review: { hash: "b", files: ["x.txt"], visualDiff: "x".repeat(MAX_REVIEW_DIFF_CHARS + 10) }
    });
    expect(payload.stale).toBe(true);
    expect(payload.diffTruncated).toBe(true);
    expect(payload.visualDiff).toHaveLength(MAX_REVIEW_DIFF_CHARS);
    expect(payload.reviewHash).toBe("b");
  });

  it("entrega archivos y diff reales de WorkspaceManager sin aceptar rutas", async () => {
    const root = await mkdtemp(join(tmpdir(), "ws-review-"));
    dirs.push(root);
    const projects = join(root, "projects");
    const source = join(projects, "repo");
    await mkdir(source, { recursive: true });
    const git = (...args: string[]) => run("git", ["-C", source, ...args]);
    await git("init", "-b", "main");
    await git("config", "user.email", "f@example.invalid");
    await git("config", "user.name", "F");
    await writeFile(join(source, "a.txt"), "base\n");
    await git("add", "a.txt");
    await git("commit", "-m", "base");
    const sha = (await git("rev-parse", "HEAD")).stdout.trim();
    const manager = new WorkspaceManager(join(root, "ws"), new GitInspector(projects, projects));
    const id = randomUUID();
    const created = await manager.create({ id, projectRelativePath: "repo", baseSha: sha, remoteOrigin: null });
    await writeFile(join(created.worktreePath, "a.txt"), "token=topsecretvalue\n");
    const review = await manager.prepareReview(id, ["a.txt"]);
    const payload = buildWorkspaceReviewPayload({ ...base, workspaceId: id, storedReviewHash: review.hash, review });
    expect(payload.files).toEqual(["a.txt"]);
    expect(payload.stale).toBe(false);
    expect(payload.visualDiff).toContain("a.txt");
    expect(payload.visualDiff).not.toContain("topsecretvalue");
    expect(payload.redacted).toBe(true);
  });
});
