import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Serve the demo example molecules from the one file that owns them.
 *
 * `data/processed/demo_examples.json` is built by `src/56_demo_examples.py`
 * (50 molecules: SMILES, RDKit InChIKey, group, notes). The launch screen
 * lists them, and the InChIKey is the key the backend's pose cache uses, so the
 * two sides must read the same bytes. A copy under `public/` would be a second
 * version-controlled owner: regenerate the examples and the interface would
 * keep offering the old SMILES, with no test that would notice. This plugin
 * reads the original -- served from memory in dev, emitted as an asset in a
 * build. Same reasoning as `catalogue-plugin.ts`.
 *
 * Missing input fails the build. A launch screen that quietly ships without
 * its examples is found out in front of the audience, not before.
 */
export function examples(): Plugin {
  const source = resolve(import.meta.dirname, "../../data/processed/demo_examples.json");
  const route = "/demo-examples.json";
  let body = "";

  const load = () => {
    try {
      body = readFileSync(source, "utf8");
    } catch {
      throw new Error(
        `${source} is missing. Run \`python src/56_demo_examples.py\` to build it.`,
      );
    }
    // Parse it here so a corrupt file fails the build rather than the browser.
    const parsed: unknown = JSON.parse(body);
    const list =
      typeof parsed === "object" && parsed !== null && "examples" in parsed
        ? parsed.examples
        : null;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`${source} has no examples array.`);
    }
    return list.length;
  };

  return {
    name: "orbit:examples",

    buildStart() {
      const n = load();
      this.info(`examples: ${n} molecules from data/processed (sha256 ${createHash("sha256").update(body).digest("hex").slice(0, 12)})`);
    },

    // Dev only: preview serves `dist/` without running `buildStart`, so a
    // middleware there would answer with an empty body and shadow the asset.
    configureServer(server) {
      server.middlewares.use(route, (_req, res) => {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(body);
      });
    },

    generateBundle() {
      // `fileName`, not `name`: src/lib/examples.ts fetches this path
      // literally, so the asset must not get a content hash.
      this.emitFile({ type: "asset", fileName: "demo-examples.json", source: body });
    },
  };
}
