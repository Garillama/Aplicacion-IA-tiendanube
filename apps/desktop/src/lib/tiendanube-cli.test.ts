import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));

beforeEach(() => {
  invoke.mockReset();
  vi.resetModules();
});

describe("nativeTiendanubeCli cache", () => {
  it("deduplica consultas simultaneas y reutiliza tiendas y plantillas", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "tiendanube_cli_status") return { installed: true, version: "3.1.0", multiStore: true };
      if (command === "tiendanube_cli_stores") return [{ alias: "mi-tienda" }];
      if (command === "tiendanube_cli_themes") return [{ id: "10" }];
      throw new Error(command);
    });
    const { nativeTiendanubeCli } = await import("./tiendanube-cli");

    await Promise.all([nativeTiendanubeCli.status(), nativeTiendanubeCli.status()]);
    await nativeTiendanubeCli.stores();
    await nativeTiendanubeCli.stores();
    await nativeTiendanubeCli.themes("mi-tienda");
    await nativeTiendanubeCli.themes("mi-tienda");

    expect(invoke.mock.calls.filter(([command]) => command === "tiendanube_cli_status")).toHaveLength(1);
    expect(invoke.mock.calls.filter(([command]) => command === "tiendanube_cli_stores")).toHaveLength(1);
    expect(invoke.mock.calls.filter(([command]) => command === "tiendanube_cli_themes")).toHaveLength(1);
  });

  it("actualiza tiendas bajo demanda e invalida las plantillas", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "tiendanube_cli_stores") return [];
      if (command === "tiendanube_cli_themes") return [];
      throw new Error(command);
    });
    const { nativeTiendanubeCli } = await import("./tiendanube-cli");

    await nativeTiendanubeCli.stores();
    await nativeTiendanubeCli.themes("mi-tienda");
    await nativeTiendanubeCli.stores(true);
    await nativeTiendanubeCli.themes("mi-tienda");

    expect(invoke.mock.calls.filter(([command]) => command === "tiendanube_cli_stores")).toHaveLength(2);
    expect(invoke.mock.calls.filter(([command]) => command === "tiendanube_cli_themes")).toHaveLength(2);
  });
});
