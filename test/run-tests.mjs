/**
 * Smoke tests for dsh-session-html-export.
 * Run with: node test/run-tests.mjs   (from the package root)
 *
 * Covers: module syntax, real-session conversion, HTML assembly, a jsdom
 * browser smoke test of the produced document, host plugin wiring against a
 * real cordis Context with faked services, and the browser bundle factory.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { Context } from "@deepseek-ai/cordis";
import { JSDOM, VirtualConsole } from "jsdom";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const samplePath = process.env.SAMPLE_SESSION ?? "/tmp/session-sample.jsonl";

let failures = 0;
function check(label, condition, detail = "") {
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

/* ---------------------------------------------------------------- */
/* 1. Syntax check of every shipped JS module                       */
/* ---------------------------------------------------------------- */
console.log("# syntax");
for (const file of ["index.js", "client.js", "convert.js", "render.js", "theme.js"]) {
  try {
    execFileSync(process.execPath, ["--check", join(root, "lib", file)]);
    check(`lib/${file} parses`, true);
  } catch (error) {
    check(`lib/${file} parses`, false, String(error.stderr ?? error.message));
  }
}

/* ---------------------------------------------------------------- */
/* 2. Theme contrast audit (WCAG) + template regression guards      */
/* ---------------------------------------------------------------- */
console.log("# theme contrast");
{
  const { THEME_VARS, BODY_BG, CONTAINER_BG } = await import("../lib/theme.js");
  const themeCss = readFileSync(join(root, "lib", "template", "template.css"), "utf8");

  check("theme var list terminates with semicolon", /--toolDiffContext: #8a8a93;\s*$/.test(THEME_VARS), "a missing trailing `;` swallows --body-bg and blanks the page");
  check("no --dim used as text color in template.css", !themeCss.includes("color: var(--dim)"), "--dim is a border tone only");

  const vars = {};
  for (const line of THEME_VARS.split(";")) {
    const m = line.match(/^\s*--([\w-]+):\s*(.+)$/);
    if (m) vars[m[1]] = m[2].trim();
  }
  vars["body-bg"] = BODY_BG;
  vars["container-bg"] = CONTAINER_BG;

  /** Parse #rgb / #rrggbb / rgb(r,g,b) into linear components. */
  function parse(color) {
    const named = vars[color];
    if (named) return parse(named);
    let m = color.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      const v = Number.parseInt(m[1], 16);
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }
    m = color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    return null;
  }
  function luminance(color) {
    const rgb = parse(color);
    if (!rgb) return null;
    return rgb
      .map((c) => c / 255)
      .map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4))
      .reduce((acc, s, i) => acc + s * [0.2126, 0.7152, 0.0722][i], 0);
  }
  function ratio(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    if (la === null || lb === null) return null;
    const [hi, lo] = la > lb ? [la, lb] : [lb, la];
    return (hi + 0.05) / (lo + 0.05);
  }
  function contrast(label, fg, bg, min) {
    const r = ratio(fg, bg);
    check(label, r !== null && r >= min, r === null ? "unparsable color" : `ratio ${r.toFixed(2)} < ${min}`);
  }

  contrast("primary text on page", "text", "body-bg", 4.5);
  contrast("secondary text on page", "muted", "body-bg", 4.5);
  contrast("primary text on header/sidebar", "text", "container-bg", 4.5);
  contrast("secondary text on header/sidebar", "muted", "container-bg", 4.5);
  contrast("tool description on tools box", "muted", "customMessageBg", 4.5);
  contrast("custom message text", "customMessageText", "customMessageBg", 4.5);
  contrast("custom message label", "customMessageLabel", "customMessageBg", 4.5);
  contrast("user message text", "userMessageText", "userMessageBg", 4.5);
  contrast("text on selected tree node", "text", "selectedBg", 4.5);
  contrast("text on tool success card", "text", "toolSuccessBg", 4.5);
  contrast("tool output on tool card", "toolOutput", "toolSuccessBg", 4.5);
  contrast("text on tool error card", "text", "toolErrorBg", 4.5);
  contrast("text on tool pending card", "text", "toolPendingBg", 4.5);
  contrast("filter active label", "body-bg", "accent", 4.5);
  contrast("thinking text", "thinkingText", "container-bg", 3);
  contrast("syntax comments on code", "syntaxComment", "toolSuccessBg", 3);
  contrast("markdown quote text", "mdQuote", "container-bg", 4.5);
}

/* ---------------------------------------------------------------- */
/* 3. Real-session conversion + HTML assembly                       */
/* 4. jsdom browser smoke test                                      */
/* 5. Host plugin wiring against a real cordis Context              */
/* (Sections 3-5 need a real session log; skipped without one.)     */
/* ---------------------------------------------------------------- */
const { convertSession } = await import("../lib/convert.js");
const { renderSessionHtml, exportFilename } = await import("../lib/render.js");

if (!existsSync(samplePath)) {
  console.log(`  -- skipped (no sample session; set SAMPLE_SESSION=/path/to/session.jsonl to enable)`);
} else {
  const lines = readFileSync(samplePath, "utf8").split("\n").filter(Boolean);
  const first = JSON.parse(lines[0]);
  check("sample header line parses", first.type === "session" && Boolean(first.id));
  const events = lines.slice(1).map((line) => JSON.parse(line));
  const snapshot = { session: first, events };

  const loadedImages = [];
  const fakeLoader = async (ref) => {
    loadedImages.push(ref);
    return { data: new Uint8Array([1, 2, 3]), mediaType: ref.mediaType };
  };

  const data = await convertSession(snapshot, fakeLoader, new AbortController().signal);
  const byType = (t) => data.entries.filter((e) => e.type === t);
  const msgs = byType("message");

  check("header carries id/timestamp", data.header.id === first.id && data.header.timestamp === first.createdAt);
  check("header title folded from session/title", typeof data.header.title === "string" && data.header.title.length > 0, JSON.stringify(data.header.title));
  check("assistant messages present", msgs.filter((e) => e.message.role === "assistant").length > 0);
  check("toolResult messages present", msgs.filter((e) => e.message.role === "toolResult").length > 0);
  check("user message present", msgs.filter((e) => e.message.role === "user").length > 0);

  const assistant = msgs.find((e) => e.message.role === "assistant");
  check("assistant has thinking block", (assistant?.message.content ?? []).some((b) => b.type === "thinking"));
  check("assistant has toolCall block", (assistant?.message.content ?? []).some((b) => b.type === "toolCall"));
  check("assistant has usage", assistant?.message.usage?.input > 0, JSON.stringify(assistant?.message.usage));
  const toolCall = (assistant?.message.content ?? []).find((b) => b.type === "toolCall");
  check("toolCall arguments parsed to object", toolCall && typeof toolCall.arguments === "object" && !Array.isArray(toolCall.arguments));
  check("toolResult pairs by name", msgs.filter((e) => e.message.role === "toolResult").every((e) => typeof e.message.toolName === "string"));
  check("leafId is last entry", data.leafId === data.entries[data.entries.length - 1]?.id);
  check("entry ids are seq-based and unique", new Set(data.entries.map((e) => e.id)).size === data.entries.length);

  // Compaction replacement skipping: synthesize a compacted log.
  const compacted = await convertSession(
    {
      session: first,
      events: [
        { type: "user/message", seq: 1, time: 1, data: { content: [{ type: "text", text: "old" }], source: { kind: "user" } }, surfaceOp: "append" },
        { type: "compaction/summary", seq: 2, time: 2, data: { compactionId: "c1", summary: [{ type: "text", text: "summary" }], shadowedRange: { start: 1, end: 1 }, shadowedSeqs: [1], shadowedTokenCount: 123 } },
        { type: "user/message", seq: 3, time: 3, data: { content: [{ type: "text", text: "summary" }], source: { kind: "plugin", plugin: "compaction" } }, surfaceOp: { op: "replace", start: 1, end: 1 } },
      ],
    },
    fakeLoader,
    new AbortController().signal,
  );
  check("compaction summary → compaction entry", compacted.entries.some((e) => e.type === "compaction" && e.tokensBefore === 123));
  check("replacement user message shadowed", compacted.entries.filter((e) => e.type === "message").length === 1);

  const html = await renderSessionHtml(snapshot, { loadImage: fakeLoader, signal: new AbortController().signal });
  check("no unresolved placeholders", !/\{\{[A-Z_]+\}\}/.test(html));
  check("vendored libs inlined", html.includes("marked") && html.includes("hljs"));
  check("output is sizable standalone doc", html.length > 500_000, `${html.length} bytes`);
  const b64 = html.match(/id="session-data" type="application\/json">([A-Za-z0-9+/=]+)</)?.[1];
  check("session payload decodes", Boolean(b64) && JSON.parse(Buffer.from(b64, "base64").toString("utf8")).entries.length > 0);
  check("exportFilename sanitizes", exportFilename("a/b c") === "dsh-session-a_b_c.html");

  const outDir = join(root, "test", ".out");
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, "sample-export.html");
  writeFileSync(outFile, html, "utf8");
  console.log(`  → sample export written to test/.out/sample-export.html (${html.length} bytes)`);

  /* ---------------------------------------------------------------- */
  /* 3. jsdom browser smoke test                                      */
  /* ---------------------------------------------------------------- */
  console.log("# jsdom smoke");
  try {
    const virtualConsole = new VirtualConsole();
    const pageErrors = [];
    virtualConsole.on("jsdomError", (error) => pageErrors.push(String(error?.message ?? error)));
    const dom = new JSDOM(html, {
      runScripts: "dangerously",
      url: "http://localhost/export.html",
      virtualConsole,
      pretendToBeVisual: true,
      beforeParse(window) {
        // jsdom does not implement TextEncoder/TextDecoder/scrollIntoView;
        // the template uses them. Real browsers have all three.
        window.TextDecoder = TextDecoder;
        window.TextEncoder = TextEncoder;
        window.Element.prototype.scrollIntoView = () => {};
        window.matchMedia = window.matchMedia ?? (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      },
    });
    await new Promise((resolve) => dom.window.addEventListener("load", resolve));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const doc = dom.window.document;
    check("page script ran without errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
    check("header rendered", (doc.getElementById("header-container")?.textContent ?? "").includes("Session:"));
    check("messages rendered", doc.getElementById("messages")?.children.length > 0);
    check("tree rendered", doc.getElementById("tree-container")?.children.length > 0);
    const thinking = doc.querySelector(".thinking-text");
    check("thinking blocks present", thinking !== null);
    const toolCard = doc.querySelector(".tool-execution");
    check("tool cards present", toolCard !== null);
    dom.window.close();
  } catch (error) {
    check("jsdom smoke test runs", false, error.message);
  }

  /* ---------------------------------------------------------------- */
  /* 4. Host plugin wiring against a real cordis Context              */
  /* ---------------------------------------------------------------- */
  console.log("# host plugin");
  const plugin = await import("../lib/index.js");
  check("plugin exports name/inject/apply", plugin.name === "session-html-export" && Array.isArray(plugin.inject) && typeof plugin.apply === "function");

  const registeredCommands = [];
  const registeredRoutes = [];
  const ctx = new Context();
  ctx.provide("commands", {
    register(definition) {
      registeredCommands.push(definition);
      return () => {};
    },
  });
  ctx.provide("webServer", {
    register(route) {
      registeredRoutes.push(route);
      return () => {};
    },
  });
  ctx.provide("sessionQuery", {
    async readSession(sessionId) {
      if (sessionId === "missing") {
        const error = new Error("no such session");
        error.name = "SessionQueryError";
        throw error;
      }
      return snapshot;
    },
  });
  ctx.provide("attachments", {
    async readImage(ref) {
      return { ref, data: new Uint8Array([9, 9]) };
    },
  });
  ctx.provide("webStartup", { trustedHosts: ["example.lan"] });

  plugin.apply(ctx);
  check("command registered", registeredCommands.length === 1 && registeredCommands[0].name === "export-html");
  check("route registered", registeredRoutes.length === 1 && registeredRoutes[0].kind === "exact" && registeredRoutes[0].path === "/export/session-html");

  const invocation = { agent: { id: "session-x" }, rawInput: "", signal: new AbortController().signal };
  const result = await registeredCommands[0].handler(invocation);
  check("web command reports success", result.kind === "success", JSON.stringify(result));

  // Route: 403 on foreign host
  {
    const res = { writeHead(code) { this.code = code; }, end() {}, on() {}, get writableEnded() { return false; } };
    await registeredRoutes[0].handler({ headers: { host: "evil.example" }, url: "/export/session-html?sessionId=session-x", method: "GET" }, res);
    check("foreign host rejected", res.code === 403);
  }
  // Route: 400 without sessionId
  {
    const res = { writeHead(code) { this.code = code; }, end() {}, on() {}, get writableEnded() { return false; } };
    await registeredRoutes[0].handler({ headers: { host: "127.0.0.1:3080" }, url: "/export/session-html", method: "GET" }, res);
    check("missing sessionId → 400", res.code === 400);
  }
  // Route: 404 unknown session
  {
    const res = { writeHead(code) { this.code = code; }, end() {}, on() {}, get writableEnded() { return false; } };
    await registeredRoutes[0].handler({ headers: { host: "localhost" }, url: "/export/session-html?sessionId=missing", method: "GET" }, res);
    check("unknown session → 404", res.code === 404);
  }
  // Route: 200 download
  {
    const res = {
      writeHead(code, headers) { this.code = code; this.headers = headers; },
      end(body) { this.body = body; },
      on() {},
      get writableEnded() { return false; },
    };
    await registeredRoutes[0].handler({ headers: { host: "127.0.0.1" }, url: "/export/session-html?sessionId=session-x", method: "GET" }, res);
    check("download responds 200", res.code === 200);
    check("content-disposition set", /attachment; filename="dsh-session-session-x\.html"/.test(res.headers?.["Content-Disposition"] ?? ""));
    check("body is standalone html", String(res.body ?? "").startsWith("<!DOCTYPE html>"));
  }

  // Command file-write fallback (no webServer): compose a fresh context.
  const diskCtx = new Context();
  diskCtx.provide("commands", { register(definition) { diskCtx.provide("_cmd", definition); return () => {}; } });
  const tmpDir = join(root, "test", ".out", "disk-write");
  rmSync(tmpDir, { recursive: true, force: true });
  const diskSnapshot = { session: { ...first, cwd: tmpDir }, events };
  diskCtx.provide("sessionQuery", { async readSession() { return diskSnapshot; } });
  plugin.apply(diskCtx);
  const diskResult = await diskCtx.get("_cmd").handler({ agent: { id: first.id }, rawInput: "", signal: new AbortController().signal });
  check("disk fallback reports success", diskResult.kind === "success", JSON.stringify(diskResult));
  const written = existsSync(join(tmpDir, exportFilename(first.id)));
  check("disk fallback writes html file", written && readFileSync(join(tmpDir, exportFilename(first.id)), "utf8").startsWith("<!DOCTYPE html>"));
}

/* ---------------------------------------------------------------- */
/* 6. Browser bundle factory                                        */
/* ---------------------------------------------------------------- */
console.log("# client bundle");
{
  const source = readFileSync(join(root, "lib", "client.js"), "utf8");
  let registered = null;
  const captured = {};
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(payload) { registered = payload; },
      },
    },
    setTimeout,
    URL,
    Blob,
    AbortController,
    fetch: () => { throw new Error("no network in test"); },
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const documentStub = {
    createElement: () => ({ click() {}, style: {}, dataset: {}, textContent: "", set href(v) {}, set download(v) {} }),
    querySelector: () => null,
    head: { appendChild() {} },
  };
  sandbox.document = documentStub;
  const jsx = (type, props) => ({ $$type: type, ...props });
  const requires = {
    "react/jsx-runtime": { jsx, jsxs: (type, props) => ({ $$type: type, ...props }), Fragment: Symbol("fragment") },
    "@deepseek-ai/dsh-client-ui-primitives": { Modal: () => null, Button: () => null, IconDownloadOutline16: () => null },
    "@deepseek-ai/dsh-client-runtime/client": {
      createSnapshotStore: (initial) => ({ getSnapshot: () => initial, update: (fn) => fn(initial) }),
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  check("bundle registered via __ModuleLoader__", registered !== null && registered.id === "dsh-session-html-export");
  const moduleExports = registered.factory((name) => {
    if (!(name in requires)) throw new Error(`unexpected require: ${name}`);
    return requires[name];
  });
  check("factory exports apply/inject", typeof moduleExports.apply === "function" && Array.isArray(moduleExports.inject));

  const events = [];
  const fakeCtx = {
    provide() {},
    effect(fn) { const dispose = fn(); if (typeof dispose === "function") this._dispose = dispose; return dispose; },
    on(name, cb) { events.push([name, cb]); },
    locale: { register() {} },
    slots: { inject() {}, register(_slot, component) { captured.component = component; } },
  };
  moduleExports.apply(fakeCtx);
  const commandObserver = events.find(([name]) => name === "command/executed");
  check("command observer registered", commandObserver !== undefined);
  commandObserver[1]("session-y", "export-html", { kind: "success" });
  check("observer survives invocation", true);
}

/* ---------------------------------------------------------------- */
console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
