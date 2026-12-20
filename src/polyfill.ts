/**
 * WebMCP polyfill bootstrap.
 *
 * Provides `document.modelContext` by installing the official
 * `@w3c/webmcp-polyfill` when the browser has no native implementation. This
 * is what lets gui-agent ship as a plain npm import with **no script injection**
 * — importing the package is enough.
 *
 * WebMCP only exists in secure contexts (HTTPS or localhost). Elsewhere there is
 * no `modelContext` and gui-agent works from its local registry.
 */
import { installWebMCP } from "@w3c/webmcp-polyfill";

/** The strict WebMCP core surface we rely on. */
export interface ModelContextLike {
  registerTool: (tool: ModelContextTool, options?: { signal?: AbortSignal }) => Promise<void> | void;
  getTools?: () => Promise<unknown[]>;
  executeTool?: (tool: unknown, input?: object, options?: { signal?: AbortSignal }) => Promise<unknown>;
}

export interface ModelContextTool {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  execute: (input: Record<string, unknown>) => unknown | Promise<unknown>;
}

let initialized = false;

/**
 * Ensure the WebMCP runtime is installed and return the active `modelContext`.
 * No-op on the server; safe to call repeatedly. Returns `undefined` when there
 * is no document (e.g. during SSR) or no WebMCP: an insecure page, or a browser
 * older than the polyfill supports.
 */
export function ensureModelContext(): ModelContextLike | undefined {
  if (typeof document === "undefined") return undefined;

  try {
    if (!initialized) {
      initialized = true;
      // `URL.parse` (Chrome 126, Firefox 126, Safari 18) is the newest API the
      // polyfill calls; without it, it installs a context that throws when used.
      // Non-destructive: skipped automatically if native support already exists.
      if ("parse" in URL) installWebMCP();
    }

    return (document as unknown as { modelContext?: ModelContextLike }).modelContext;
  } catch {
    // The local registry still works — mirroring onto modelContext is best-effort.
    return undefined;
  }
}

/** Whether a usable `modelContext` is available in the current environment. */
export function hasModelContext(): boolean {
  return ensureModelContext() != null;
}
