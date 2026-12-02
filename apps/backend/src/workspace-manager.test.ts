import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { GitInspector } from "./git-inspector.js";
import { WorkspaceError, WorkspaceManager, validateRemoteUrl } from "./workspace-manager.js";

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];

async function git(path: string, ...args: string[]) {
  return execFileAsync("git", ["-C", path, ...args], { encoding: "utf8" });
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "workspace-manager-"));
  temporaryDirectories.push(root);
  const projectsRoot = join(root, "projects");
  const source = join(projectsRoot, "source repository");
  const remote = join(root, "publish.git");
  const workspaces = join(root, "private-workspaces");
  await mkdir(projectsRoot);
  await mkdir(source);
  await execFileAsync("git", ["init", "--bare", remote]);
  await git(source, "init", "-b", "main");
  await git(source, "config", "user.email", "fixture@example.invalid");
  await git(source, "config", "user.name", "Fixture");
  await writeFile(join(source, "allowed.txt"), "base\n");
  await git(source, "add", "allowed.txt");
  await git(source, "commit", "-m", "base");
  await git(source, "remote", "add", "origin", remote);
  const baseSha = (await git(source, "rev-parse", "HEAD")).stdout.trim();
  const sourceStatus = (await git(source, "status", "--porcelain=v2", "-z")).stdout;
  const manager = new WorkspaceManager(workspaces, new GitInspector(projectsRoot, projectsRoot));
  return { root, projectsRoot, source, remote, workspaces, baseSha, sourceStatus, manager };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("WorkspaceManager", () => {
  it("aisla, revisa, invalida, confirma, publica y limpia sin tocar la fuente", async () => {
    const context = await fixture();
    const id = randomUUID();
    const created = await context.manager.create({
      id,
      projectRelativePath: "source repository",
      baseSha: context.baseSha,
      remoteOrigin: context.remote
    });
    await writeFile(join(created.worktreePath, "allowed.txt"), "primera version\n");

    const firstReview = await context.manager.prepareReview(id, ["allowed.txt"]);
    expect(firstReview.files).toEqual(["allowed.txt"]);
    expect(firstReview.visualDiff).toContain("primera version");

    await writeFile(join(created.worktreePath, "allowed.txt"), "segunda version\n");
    await expect(
      context.manager.commit(id, ["allowed.txt"], firstReview.hash, "cambio aprobado")
    ).rejects.toMatchObject({ code: "approval_invalidated" });

    const secondReview = await context.manager.prepareReview(id, ["allowed.txt"]);
    const commitSha = await context.manager.commit(
      id,
      ["allowed.txt"],
      secondReview.hash,
      "cambio aprobado"
    );
    expect(commitSha).toMatch(/^[0-9a-f]{40,64}$/u);

    await context.manager.push(id);
    const remoteSha = (
      await execFileAsync("git", ["--git-dir", context.remote, "rev-parse", `refs/heads/${created.branchName}`], {
        encoding: "utf8"
      })
    ).stdout.trim();
    expect(remoteSha).toBe(commitSha);

    expect((await git(context.source, "rev-parse", "HEAD")).stdout.trim()).toBe(context.baseSha);
    expect((await git(context.source, "status", "--porcelain=v2", "-z")).stdout).toBe(context.sourceStatus);
    expect(await readFile(join(context.source, "allowed.txt"), "utf8")).toBe("base\n");

    await context.manager.cleanup(id);
    await expect(stat(join(context.workspaces, id))).rejects.toThrow();
  });

  it("rechaza archivos fuera de alcance y mantiene workspaces independientes", async () => {
    const context = await fixture();
    const firstId = randomUUID();
    const secondId = randomUUID();
    const [first, second] = await Promise.all([
      context.manager.create({
        id: firstId,
        projectRelativePath: "source repository",
        baseSha: context.baseSha,
        remoteOrigin: context.remote
      }),
      context.manager.create({
        id: secondId,
        projectRelativePath: "source repository",
        baseSha: context.baseSha,
        remoteOrigin: context.remote
      })
    ]);
    expect(first.branchName).not.toBe(second.branchName);
    expect(first.worktreePath).not.toBe(second.worktreePath);

    await writeFile(join(first.worktreePath, "denied.txt"), "fuera de alcance\n");
    await expect(context.manager.prepareReview(firstId, ["allowed.txt"])).rejects.toMatchObject({
      code: "path_not_allowed"
    });
    expect(await readFile(join(second.worktreePath, "allowed.txt"), "utf8")).toBe("base\n");

    await Promise.all([context.manager.cleanup(firstId), context.manager.cleanup(secondId)]);
  });

  it("rechaza remotos HTTP con credenciales embebidas", () => {
    expect(() => validateRemoteUrl("https://token@example.com/repo.git")).toThrow(WorkspaceError);
    expect(validateRemoteUrl("https://example.com/repo.git")).toBe("https://example.com/repo.git");
  });

  it("impide declarar metadatos Git como archivos editables", async () => {
    const context = await fixture();
    const id = randomUUID();
    const created = await context.manager.create({
      id,
      projectRelativePath: "source repository",
      baseSha: context.baseSha,
      remoteOrigin: context.remote
    });
    await writeFile(join(created.worktreePath, "allowed.txt"), "cambio\n");
    await expect(context.manager.prepareReview(id, [".git/config"])).rejects.toMatchObject({
      code: "invalid_allowed_path"
    });
    await context.manager.cleanup(id);
  });

  it("permite reintentar un push despues de configurar el remoto", async () => {
    const context = await fixture();
    const id = randomUUID();
    const created = await context.manager.create({
      id,
      projectRelativePath: "source repository",
      baseSha: context.baseSha,
      remoteOrigin: null
    });
    await writeFile(join(created.worktreePath, "allowed.txt"), "para reintento\n");
    const review = await context.manager.prepareReview(id, ["allowed.txt"]);
    const commitSha = await context.manager.commit(id, ["allowed.txt"], review.hash, "prueba reintento");

    await expect(context.manager.push(id)).rejects.toMatchObject({ code: "publish_remote_missing" });
    await execFileAsync("git", [
      "--git-dir", join(context.workspaces, id, "mirror.git"),
      "remote", "add", "publish", context.remote
    ]);
    await context.manager.push(id);
    const remoteSha = (
      await execFileAsync("git", ["--git-dir", context.remote, "rev-parse", `refs/heads/${created.branchName}`], {
        encoding: "utf8"
      })
    ).stdout.trim();
    expect(remoteSha).toBe(commitSha);
    await context.manager.cleanup(id);
  });
});

