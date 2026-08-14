/**
 * Standalone-HTML assembly: folds converted session data into the export
 * template and returns the complete document as a string.
 *
 * All template assets are read once at first use (they are static files
 * shipped next to this module).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BODY_BG, CONTAINER_BG, INFO_BG, THEME_VARS } from "./theme.js";
import { convertSession } from "./convert.js";

const here = dirname(fileURLToPath(import.meta.url));
const templateDir = join(here, "template");

let cached;

function assets() {
  if (!cached) {
    cached = {
      template: readFileSync(join(templateDir, "template.html"), "utf8"),
      css: readFileSync(join(templateDir, "template.css"), "utf8"),
      js: readFileSync(join(templateDir, "template.js"), "utf8"),
      marked: readFileSync(join(templateDir, "vendor", "marked.min.js"), "utf8"),
      highlight: readFileSync(join(templateDir, "vendor", "highlight.min.js"), "utf8"),
    };
  }
  return cached;
}

/**
 * Build the standalone HTML document for one session snapshot.
 *
 * @param {{ session: any; events: any[] }} snapshot - `sessionQuery.readSession` result.
 * @param {{ loadImage?: Function }} options - image loader and cancellation.
 * @returns {Promise<string>} the complete HTML document.
 */
export async function renderSessionHtml(snapshot, options = {}) {
  const { loadImage } = options;
  const data = await convertSession(snapshot, loadImage, options.signal);
  const files = assets();

  const css = files.css
    .replace("{{THEME_VARS}}", () => THEME_VARS)
    .replace("{{BODY_BG}}", () => BODY_BG)
    .replace("{{CONTAINER_BG}}", () => CONTAINER_BG)
    .replace("{{INFO_BG}}", () => INFO_BG);

  const sessionDataBase64 = Buffer.from(JSON.stringify(data), "utf8").toString("base64");

  // Function-form replacements only: the template assets contain `$`
  // sequences (`$&`, `$'`, `$$`, …) that string replacements would mangle.
  return files.template
    .replace("{{CSS}}", () => css)
    .replace("{{SESSION_DATA}}", () => sessionDataBase64)
    .replace("{{MARKED_JS}}", () => files.marked)
    .replace("{{HIGHLIGHT_JS}}", () => files.highlight)
    .replace("{{JS}}", () => files.js);
}

/** Safe filename fragment for one session id. */
export function exportFilename(sessionId) {
  return `dsh-session-${String(sessionId).replace(/[^A-Za-z0-9_-]/g, "_")}.html`;
}
