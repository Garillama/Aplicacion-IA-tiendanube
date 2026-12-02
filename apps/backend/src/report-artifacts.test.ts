import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { ReportArtifactStore } from "./report-artifacts.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("ReportArtifactStore", () => {
  it("escribe, lee y elimina solo el directorio derivado del reporte", async () => {
    const root = await mkdtemp(join(tmpdir(), "report-artifacts-"));
    temporaryDirectories.push(root);
    const id = "1bba734e-184d-4e85-a46f-376cd080c866";
    const store = new ReportArtifactStore(root);
    const manifest = await store.write(id, { json: "{}\n", markdown: "# Demo\n", html: "<!doctype html>\n" });
    expect(manifest).toHaveLength(3);
    expect(manifest.every((item) => /^[0-9a-f]{64}$/u.test(item.sha256))).toBe(true);
    expect((await store.read(id, "markdown")).contents.toString()).toBe("# Demo\n");
    expect(await readFile(join(root, manifest[0]!.relativePath), "utf8")).toBe("{}\n");
    await store.remove(id);
    await expect(store.read(id, "json")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rechaza IDs que puedan escapar del almacenamiento", async () => {
    const root = await mkdtemp(join(tmpdir(), "report-artifacts-"));
    temporaryDirectories.push(root);
    const store = new ReportArtifactStore(root);
    await expect(store.read("../../etc", "json")).rejects.toThrow("invalid_report_id");
    await expect(store.remove("not-a-uuid")).rejects.toThrow("invalid_report_id");
  });
});
