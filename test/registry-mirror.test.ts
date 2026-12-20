import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { discoverExternalTools } from "../src/discover.js";
import { ToolRegistry } from "../src/registry.js";
import { installStrictModelContext, settle, type StrictModelContext } from "./helpers.js";

const tool = (name: string, text: string) => ({
  name,
  description: text,
  inputSchema: { type: "object" },
  execute: () => text,
});

describe("registry mirror on document.modelContext", () => {
  let context: StrictModelContext;
  let uninstall: () => void;
  let registry: ToolRegistry;

  const descriptions = async () => (await context.getTools()).map(({ description }) => description);

  beforeEach(() => {
    ({ context, uninstall } = installStrictModelContext());
    registry = new ToolRegistry();
  });
  afterEach(() => uninstall());

  it("mirrors the replacement of a tool registered without a signal", async () => {
    registry.register(tool("search", "old"));
    await settle();
    registry.register(tool("search", "new"), { replace: true });
    await settle();

    expect(await descriptions()).toEqual(["new"]);
  });

  it("keeps the replacement when the replaced tool's signal aborts late", async () => {
    const old = new AbortController();

    registry.register(tool("search", "old"), { signal: old.signal });
    await settle();
    registry.register(tool("search", "new"), { replace: true });
    await settle();
    old.abort();
    await settle();

    expect(await descriptions()).toEqual(["new"]);
  });

  it.each([
    ["unregister()", () => registry.unregister("search")],
    ["dispose()", () => registry.get("search")?.dispose()],
    ["clear()", () => registry.clear()],
  ])("withdraws the mirrored tool on %s", async (_name, remove) => {
    registry.register(tool("search", "old"));
    await settle();
    remove();
    await settle();

    expect(await descriptions()).toEqual([]);
  });

  it("does not mirror a tool removed before its schema resolved", async () => {
    registry.register(tool("search", "old")).dispose();
    await settle();

    expect(await descriptions()).toEqual([]);
  });

  it("registers locally when the modelContext getter throws", async () => {
    uninstall();
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      get: () => {
        throw new TypeError("broken polyfill");
      },
    });
    registry.register(tool("search", "local"));
    await settle();

    expect((await registry.get("search")!.execute({})).content[0]?.text).toBe("local");
    expect(await discoverExternalTools()).toEqual([]);
  });
});

describe("discoverExternalTools", () => {
  let context: StrictModelContext;
  let uninstall: () => void;

  beforeEach(() => {
    ({ context, uninstall } = installStrictModelContext());
  });
  afterEach(() => uninstall());

  it("executes a foreign tool with an input object", async () => {
    await context.registerTool({ ...tool("add", "adds"), execute: (input) => ({ got: input }) });
    const [add] = await discoverExternalTools();

    expect((await add!.execute({ q: 1 })).content[0]?.text).toContain('"q": 1');
  });

  it("gives a tool without schema or annotations usable defaults", async () => {
    await context.registerTool({ name: "bare", description: "d", execute: () => "ok" });
    const [bare] = await discoverExternalTools();

    expect(bare).toMatchObject({ inputSchema: { type: "object", properties: {} }, annotations: {} });
  });

  it("reports a replaced tool as an error instead of running its successor", async () => {
    const first = new AbortController();

    await context.registerTool(tool("add", "first"), { signal: first.signal });
    const [stale] = await discoverExternalTools();
    first.abort();
    await context.registerTool(tool("add", "second"));
    const result = await stale!.execute({});

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).not.toContain("second");
  });
});
