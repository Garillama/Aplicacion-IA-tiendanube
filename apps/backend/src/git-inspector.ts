import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_BYTES = 1024 * 1024;
const GIT_TIMEOUT_MS = 5_000;

export class ProjectPathError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "ProjectPathError";
  }
}

export type GitChanges = {
  staged: string[];
  unstaged: string[];
  untracked: string[];
  conflicted: string[];
};

export type GitInspection = {
  branch: string | null;
  head: string | null;
  remoteOrigin: string | null;
  changes: GitChanges;
};

export type ResolvedProject = {
  relativePath: string;
  localPath: string;
  inspection: GitInspection;
};

function isInside(root: string, candidate: string): boolean {
  const child = relative(root, candidate);
  return child === "" || (!child.startsWith(`..${sep}`) && child !== ".." && !isAbsolute(child));
}

function changePath(record: string, type: "1" | "2" | "u"): string {
  const fieldsBeforePath = type === "2" ? 9 : type === "u" ? 10 : 8;
  let cursor = 0;
  for (let field = 0; field < fieldsBeforePath; field += 1) {
    cursor = record.indexOf(" ", cursor);
    if (cursor === -1) return "";
    cursor += 1;
  }
  return record.slice(cursor);
}

export function parsePorcelainV2(output: string): GitChanges {
  const changes: GitChanges = { staged: [], unstaged: [], untracked: [], conflicted: [] };
  const records = output.split("\0");

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record) continue;
    if (record.startsWith("? ")) {
      changes.untracked.push(record.slice(2));
      continue;
    }
    if (record.startsWith("u ")) {
      changes.conflicted.push(changePath(record, "u"));
      continue;
    }
    if (record.startsWith("1 ") || record.startsWith("2 ")) {
      const type = record[0] as "1" | "2";
      const status = record.slice(2, 4);
      const path = changePath(record, type);
      if (status[0] !== ".") changes.staged.push(path);
      if (status[1] !== ".") changes.unstaged.push(path);
      if (type === "2") index += 1;
    }
  }

  return changes;
}

export class GitInspector {
  private runtimeRoot?: string;

  constructor(
    private readonly configuredRuntimeRoot: string,
    private readonly hostRoot: string
  ) {}

  private async root(): Promise<string> {
    this.runtimeRoot ??= await realpath(this.configuredRuntimeRoot);
    return this.runtimeRoot;
  }

  private async run(repositoryPath: string, args: string[], optional = false): Promise<string | null> {
    try {
      const result = await execFileAsync(
        "git",
        ["--no-optional-locks", "-C", repositoryPath, ...args],
        {
          timeout: GIT_TIMEOUT_MS,
          maxBuffer: MAX_OUTPUT_BYTES,
          encoding: "utf8",
          env: {
            ...process.env,
            GIT_OPTIONAL_LOCKS: "0",
            GIT_TERMINAL_PROMPT: "0",
            LC_ALL: "C"
          }
        }
      );
      return result.stdout.trim();
    } catch (error) {
      if (optional) return null;
      const message = error instanceof Error ? error.message : "Fallo Git desconocido";
      throw new ProjectPathError("git_command_failed", message);
    }
  }

  async resolveRuntimePath(inputPath: string): Promise<string> {
    const root = await this.root();
    let relativePath = inputPath;
    if (isAbsolute(inputPath)) {
      relativePath = relative(resolve(this.hostRoot), resolve(inputPath));
    }
    if (relativePath === "" || relativePath === ".") return root;
    if (relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
      throw new ProjectPathError("path_outside_projects_root", "La ruta debe estar dentro de la raiz de proyectos");
    }

    const candidate = resolve(root, relativePath);
    let canonical: string;
    try {
      const candidateStat = await stat(candidate);
      if (!candidateStat.isDirectory()) throw new Error("La ruta no es un directorio");
      canonical = await realpath(candidate);
    } catch {
      throw new ProjectPathError("path_unavailable", "La ruta no existe o no es un directorio accesible");
    }
    if (!isInside(root, canonical)) {
      throw new ProjectPathError("path_outside_projects_root", "La ruta resuelta sale de la raiz de proyectos");
    }
    return canonical;
  }

  private localPath(relativePath: string): string {
    return resolve(this.hostRoot, relativePath);
  }

  async resolveAndInspect(inputPath: string): Promise<ResolvedProject> {
    const candidate = await this.resolveRuntimePath(inputPath);
    const root = await this.root();
    const repositoryRootRaw = await this.run(candidate, ["rev-parse", "--show-toplevel"]);
    const repositoryRoot = await realpath(repositoryRootRaw ?? candidate);
    if (!isInside(root, repositoryRoot)) {
      throw new ProjectPathError("repository_outside_projects_root", "La raiz Git sale de la raiz permitida");
    }
    const relativePath = relative(root, repositoryRoot) || ".";
    return {
      relativePath,
      localPath: this.localPath(relativePath),
      inspection: await this.inspectRuntimePath(repositoryRoot)
    };
  }

  async inspectRelative(relativePath: string): Promise<ResolvedProject> {
    const runtimePath = await this.resolveRuntimePath(relativePath);
    const root = await this.root();
    return {
      relativePath,
      localPath: this.localPath(relativePath),
      inspection: await this.inspectRuntimePath(runtimePath)
    };
  }

  displayPath(relativePath: string): string {
    return this.localPath(relativePath);
  }

  private async inspectRuntimePath(repositoryPath: string): Promise<GitInspection> {
    const [branch, head, remoteOrigin, status] = await Promise.all([
      this.run(repositoryPath, ["symbolic-ref", "--short", "-q", "HEAD"], true),
      this.run(repositoryPath, ["rev-parse", "--verify", "HEAD"], true),
      this.run(repositoryPath, ["remote", "get-url", "origin"], true),
      this.run(repositoryPath, ["status", "--porcelain=v2", "-z", "--untracked-files=all"])
    ]);
    return {
      branch: branch || null,
      head: head || null,
      remoteOrigin: remoteOrigin || null,
      changes: parsePorcelainV2(status ?? "")
    };
  }
}

