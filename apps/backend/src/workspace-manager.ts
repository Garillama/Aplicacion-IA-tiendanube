import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, realpath, rm } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type { GitInspector } from "./git-inspector.js";

const execFileAsync = promisify(execFile);
const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const COMMIT_SHA = /^[0-9a-f]{40,64}$/u;
const MAX_GIT_OUTPUT = 8 * 1024 * 1024;
const GIT_TIMEOUT = 30_000;

export class WorkspaceError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "WorkspaceError";
  }
}

export type ReviewResult = {
  hash: string;
  files: string[];
  visualDiff: string;
};

type CreateWorkspaceInput = {
  id: string;
  projectRelativePath: string;
  baseSha: string;
  remoteOrigin: string | null;
};

function ensureWorkspaceId(id: string) {
  if (!WORKSPACE_ID.test(id)) throw new WorkspaceError("invalid_workspace_id", "ID de workspace invalido");
}

export function validateAllowedPath(path: string): string {
  const normalized = path.replaceAll("\\", "/").replace(/^\.\//u, "");
  if (
    !normalized ||
    normalized.includes("\0") ||
    isAbsolute(normalized) ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes("/../") ||
    normalized === ".git" ||
    normalized.startsWith(".git/")
  ) {
    throw new WorkspaceError("invalid_allowed_path", `Ruta permitida invalida: ${path}`);
  }
  return normalized;
}

export function validateRemoteUrl(remote: string): string {
  if (/^https?:\/\//u.test(remote)) {
    const url = new URL(remote);
    if (url.username || url.password) {
      throw new WorkspaceError("credentialed_remote_rejected", "El remoto contiene credenciales embebidas");
    }
  }
  if (remote.includes("\0") || remote.startsWith("-")) {
    throw new WorkspaceError("invalid_remote", "URL remota invalida");
  }
  return remote;
}

export class WorkspaceManager {
  private readonly operations = new Map<string, Promise<unknown>>();
  private canonicalRoot?: string;

  constructor(
    private readonly configuredRoot: string,
    private readonly gitInspector: GitInspector
  ) {}

  private async root(): Promise<string> {
    if (!this.canonicalRoot) {
      await mkdir(this.configuredRoot, { recursive: true });
      this.canonicalRoot = await realpath(this.configuredRoot);
    }
    return this.canonicalRoot;
  }

  private async paths(id: string) {
    ensureWorkspaceId(id);
    const root = await this.root();
    const workspaceRoot = resolve(root, id);
    const child = relative(root, workspaceRoot);
    if (child.startsWith(`..${sep}`) || child === ".." || isAbsolute(child)) {
      throw new WorkspaceError("workspace_path_escape", "El workspace sale del almacen privado");
    }
    return {
      root: workspaceRoot,
      mirror: resolve(workspaceRoot, "mirror.git"),
      worktree: resolve(workspaceRoot, "worktree")
    };
  }

  branchName(id: string): string {
    ensureWorkspaceId(id);
    return `ia/${id.slice(0, 8)}`;
  }

  async getWorktreePath(id: string): Promise<string> {
    return (await this.paths(id)).worktree;
  }

  private async runGit(args: string[], optional = false): Promise<string | null> {
    try {
      const result = await execFileAsync("git", args, {
        timeout: GIT_TIMEOUT,
        maxBuffer: MAX_GIT_OUTPUT,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: "0",
          GIT_TERMINAL_PROMPT: "0",
          LC_ALL: "C"
        }
      });
      return result.stdout;
    } catch {
      if (optional) return null;
      throw new WorkspaceError("git_operation_failed", "La operacion Git no pudo completarse");
    }
  }

  private async locked<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.operations.get(id) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolvePromise) => { release = resolvePromise; });
    const queued = previous.then(() => current);
    this.operations.set(id, queued);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.operations.get(id) === queued) this.operations.delete(id);
    }
  }

  async create(input: CreateWorkspaceInput): Promise<{ branchName: string; worktreePath: string }> {
    return this.locked(input.id, async () => {
      ensureWorkspaceId(input.id);
      if (!COMMIT_SHA.test(input.baseSha)) {
        throw new WorkspaceError("invalid_base_sha", "SHA base invalido");
      }
      const paths = await this.paths(input.id);
      const source = await this.gitInspector.resolveRuntimePath(input.projectRelativePath);
      await mkdir(paths.root, { recursive: false });
      try {
        await this.runGit(["clone", "--mirror", "--no-local", source, paths.mirror]);
        await this.runGit(["--git-dir", paths.mirror, "remote", "rename", "origin", "source"]);
        if (input.remoteOrigin) {
          await this.runGit([
            "--git-dir", paths.mirror, "remote", "add", "publish", validateRemoteUrl(input.remoteOrigin)
          ]);
        }
        await this.runGit(["--git-dir", paths.mirror, "cat-file", "-e", `${input.baseSha}^{commit}`]);
        const branchName = this.branchName(input.id);
        await this.runGit([
          "--git-dir", paths.mirror,
          "worktree", "add", "-b", branchName, paths.worktree, input.baseSha
        ]);
        return { branchName, worktreePath: paths.worktree };
      } catch (error) {
        await rm(paths.root, { recursive: true, force: true });
        throw error;
      }
    });
  }

  async prepareReview(id: string, allowedPaths: string[]): Promise<ReviewResult> {
    return this.locked(id, async () => {
      const paths = await this.paths(id);
      const allowed = new Set(allowedPaths.map(validateAllowedPath));
      await this.runGit(["--no-optional-locks", "-C", paths.worktree, "add", "--all"]);
      const namesRaw = await this.runGit([
        "--no-optional-locks", "-C", paths.worktree,
        "diff", "--cached", "--name-only", "-z", "--diff-filter=ACDMRTUXB", "HEAD"
      ]);
      const files = (namesRaw ?? "").split("\0").filter(Boolean);
      if (!files.length) throw new WorkspaceError("no_changes", "No hay cambios para revisar");
      const denied = files.filter((file) => !allowed.has(file));
      if (denied.length) {
        throw new WorkspaceError("path_not_allowed", `Archivos fuera de alcance: ${denied.join(", ")}`);
      }
      const binaryDiff = await this.runGit([
        "--no-optional-locks", "-C", paths.worktree,
        "diff", "--cached", "--binary", "--no-ext-diff", "--no-color", "HEAD"
      ]);
      const visualDiff = await this.runGit([
        "--no-optional-locks", "-C", paths.worktree,
        "diff", "--cached", "--stat", "--patch", "--no-ext-diff", "--no-color", "HEAD"
      ]);
      return {
        hash: createHash("sha256").update(binaryDiff ?? "").digest("hex"),
        files,
        visualDiff: visualDiff ?? ""
      };
    });
  }

  async commit(id: string, allowedPaths: string[], approvedHash: string, message: string): Promise<string> {
    return this.locked(id, async () => {
      if (!message.trim() || message.length > 200 || /[\r\n\0]/u.test(message)) {
        throw new WorkspaceError("invalid_commit_message", "Mensaje de commit invalido");
      }
      const review = await this.prepareReviewUnlocked(id, allowedPaths);
      if (review.hash !== approvedHash) {
        throw new WorkspaceError("approval_invalidated", "Los cambios ya no coinciden con la aprobacion");
      }
      const paths = await this.paths(id);
      await this.runGit(["-C", paths.worktree, "config", "user.name", "Aplicacion IA Tiendanube"]);
      await this.runGit(["-C", paths.worktree, "config", "user.email", "local-agent@localhost.invalid"]);
      await this.runGit(["-C", paths.worktree, "commit", "-m", message]);
      return (await this.runGit(["-C", paths.worktree, "rev-parse", "HEAD"]))!.trim();
    });
  }

  private async prepareReviewUnlocked(id: string, allowedPaths: string[]): Promise<ReviewResult> {
    const paths = await this.paths(id);
    const allowed = new Set(allowedPaths.map(validateAllowedPath));
    await this.runGit(["--no-optional-locks", "-C", paths.worktree, "add", "--all"]);
    const namesRaw = await this.runGit([
      "--no-optional-locks", "-C", paths.worktree,
      "diff", "--cached", "--name-only", "-z", "HEAD"
    ]);
    const files = (namesRaw ?? "").split("\0").filter(Boolean);
    if (!files.length) throw new WorkspaceError("no_changes", "No hay cambios para revisar");
    const denied = files.filter((file) => !allowed.has(file));
    if (denied.length) throw new WorkspaceError("path_not_allowed", "Hay archivos fuera de alcance");
    const binaryDiff = await this.runGit([
      "--no-optional-locks", "-C", paths.worktree,
      "diff", "--cached", "--binary", "--no-ext-diff", "--no-color", "HEAD"
    ]);
    const visualDiff = await this.runGit([
      "--no-optional-locks", "-C", paths.worktree,
      "diff", "--cached", "--stat", "--patch", "--no-ext-diff", "--no-color", "HEAD"
    ]);
    return {
      hash: createHash("sha256").update(binaryDiff ?? "").digest("hex"),
      files,
      visualDiff: visualDiff ?? ""
    };
  }

  async push(id: string): Promise<void> {
    await this.locked(id, async () => {
      const paths = await this.paths(id);
      const branch = this.branchName(id);
      const remote = await this.runGit(["--git-dir", paths.mirror, "remote", "get-url", "publish"], true);
      if (!remote) throw new WorkspaceError("publish_remote_missing", "El proyecto no tiene remoto publicable");
      await this.runGit(["-C", paths.worktree, "push", "publish", `HEAD:refs/heads/${branch}`]);
    });
  }

  async cleanup(id: string): Promise<void> {
    await this.locked(id, async () => {
      const paths = await this.paths(id);
      await this.runGit(["--git-dir", paths.mirror, "worktree", "remove", "--force", paths.worktree], true);
      await this.runGit(["--git-dir", paths.mirror, "branch", "-D", this.branchName(id)], true);
      await rm(paths.root, { recursive: true, force: true });
    });
  }
}

