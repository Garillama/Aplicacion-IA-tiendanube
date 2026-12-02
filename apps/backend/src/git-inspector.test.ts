import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { GitInspector, ProjectPathError } from "./git-inspector.js";

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];

async function git(path: string, ...args: string[]) {
  return execFileAsync("git", ["-C", path, ...args], { encoding: "utf8" });
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("GitInspector", () => {
  it("inspecciona sin mutar un repositorio con espacios en la ruta", async () => {
    const root = await mkdtemp(join(tmpdir(), "projects root "));
    temporaryDirectories.push(root);
    const repository = join(root, "repo con espacios");
    await mkdir(repository);
    await git(repository, "init", "-b", "main");
    await git(repository, "config", "user.email", "smoke@example.invalid");
    await git(repository, "config", "user.name", "Smoke Test");
    await writeFile(join(repository, "tracked.txt"), "inicial\n");
    await git(repository, "add", "tracked.txt");
    await git(repository, "commit", "-m", "initial");
    await git(repository, "remote", "add", "origin", "https://example.invalid/repo.git");
    await writeFile(join(repository, "tracked.txt"), "modificado\n");
    await writeFile(join(repository, "staged.txt"), "staged\n");
    await git(repository, "add", "staged.txt");
    await writeFile(join(repository, "untracked.txt"), "untracked\n");

    const beforeHead = (await git(repository, "rev-parse", "HEAD")).stdout;
    const beforeStatus = (await git(repository, "status", "--porcelain=v2", "-z")).stdout;
    const inspector = new GitInspector(root, root);
    const result = await inspector.resolveAndInspect(repository);

    expect(result.relativePath).toBe("repo con espacios");
    expect(result.inspection.branch).toBe("main");
    expect(result.inspection.remoteOrigin).toBe("https://example.invalid/repo.git");
    expect(result.inspection.changes.staged).toContain("staged.txt");
    expect(result.inspection.changes.unstaged).toContain("tracked.txt");
    expect(result.inspection.changes.untracked).toContain("untracked.txt");
    expect((await git(repository, "rev-parse", "HEAD")).stdout).toBe(beforeHead);
    expect((await git(repository, "status", "--porcelain=v2", "-z")).stdout).toBe(beforeStatus);
  });

  it("rechaza carpetas que no son repositorios", async () => {
    const root = await mkdtemp(join(tmpdir(), "projects-root-"));
    temporaryDirectories.push(root);
    const folder = join(root, "not-a-repository");
    await mkdir(folder);
    const inspector = new GitInspector(root, root);

    await expect(inspector.resolveAndInspect(folder)).rejects.toBeInstanceOf(ProjectPathError);
  });

  it("rechaza rutas fuera de la raiz permitida", async () => {
    const root = await mkdtemp(join(tmpdir(), "projects-root-"));
    temporaryDirectories.push(root);
    const inspector = new GitInspector(root, root);

    await expect(inspector.resolveAndInspect(tmpdir())).rejects.toMatchObject({
      code: "path_outside_projects_root"
    });
  });
});

