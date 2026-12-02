import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { sha256 } from "./report-engine.js";

export type ReportFormat = "json" | "markdown" | "html";
const files: Record<ReportFormat, { name: string; mime: string }> = {
  json: { name: "report.json", mime: "application/json; charset=utf-8" },
  markdown: { name: "report.md", mime: "text/markdown; charset=utf-8" },
  html: { name: "report.html", mime: "text/html; charset=utf-8" }
};

function assertReportId(reportId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(reportId)) {
    throw new Error("invalid_report_id");
  }
}

function confined(root: string, path: string): string {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(`${resolvedRoot}${sep}`)) throw new Error("artifact_path_escape");
  return resolvedPath;
}

export class ReportArtifactStore {
  constructor(private readonly root: string) {}

  async write(reportId: string, rendered: Record<ReportFormat, string>) {
    assertReportId(reportId);
    const reportsRoot = confined(this.root, resolve(this.root, "reports"));
    await mkdir(reportsRoot, { recursive: true, mode: 0o700 });
    const finalDirectory = confined(reportsRoot, resolve(reportsRoot, reportId));
    const stagingDirectory = confined(reportsRoot, resolve(reportsRoot, `.${reportId}-${randomUUID()}`));
    await mkdir(stagingDirectory, { mode: 0o700 });
    try {
      const manifest = [];
      for (const format of Object.keys(files) as ReportFormat[]) {
        const contents = rendered[format];
        const bytes = Buffer.byteLength(contents);
        if (bytes > 5_000_000) throw new Error("report_artifact_too_large");
        const descriptor = files[format];
        await writeFile(resolve(stagingDirectory, descriptor.name), contents, { encoding: "utf8", mode: 0o600, flag: "wx" });
        manifest.push({
          format,
          mimeType: descriptor.mime,
          relativePath: `reports/${reportId}/${descriptor.name}`,
          sha256: sha256(contents),
          byteSize: bytes
        });
      }
      await rename(stagingDirectory, finalDirectory);
      return manifest;
    } catch (error) {
      await rm(stagingDirectory, { recursive: true, force: true });
      throw error;
    }
  }

  async read(reportId: string, format: ReportFormat) {
    assertReportId(reportId);
    const descriptor = files[format];
    const path = confined(this.root, resolve(this.root, "reports", reportId, descriptor.name));
    return { contents: await readFile(path), mimeType: descriptor.mime };
  }

  async remove(reportId: string) {
    assertReportId(reportId);
    const path = confined(this.root, resolve(this.root, "reports", reportId));
    await rm(path, { recursive: true, force: true });
  }
}
