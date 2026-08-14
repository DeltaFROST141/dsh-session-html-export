/**
 * @dsh-session-html-export — host half.
 *
 * Registers the `/export-html` human command and (when a Web server is
 * mounted) the `/export/session-html` download route. The export itself is
 * produced by {@link ./render.js} from the session-query snapshot, exactly
 * like the built-in session-log ZIP export but as a standalone HTML file.
 *
 * Service access is defensive: every capability degrades gracefully when its
 * service is not composed (headless deployments, no attachments, …).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportFilename, renderSessionHtml } from "./render.js";

export const name = "session-html-export";
export const inject = ["commands"];

/** Hostname / host:port entries this route accepts (loopback + trusted). */
function hostGuardAllowlist(ctx) {
  const allow = ["localhost", "127.0.0.1", "[::1]", "::1"];
  const startup = ctx.get("webStartup");
  const trusted = startup?.trustedHosts;
  if (Array.isArray(trusted)) allow.push(...trusted.map(String));
  return allow;
}

function hostAllowed(ctx, hostHeader) {
  if (!hostHeader) return false;
  const allow = hostGuardAllowlist(ctx);
  const authority = String(hostHeader).toLowerCase();
  for (const entry of allow) {
    const candidate = entry.toLowerCase();
    if (authority === candidate || authority.startsWith(`${candidate}:`)) return true;
  }
  return false;
}

/** Attachment-backed image loader for the converter. */
function makeImageLoader(attachments) {
  return async (ref) => {
    if (!attachments || !ref?.attachmentId) return undefined;
    const stored = await attachments.readImage(ref);
    return stored ? { data: stored.data, mediaType: stored.ref?.mediaType ?? ref.mediaType } : undefined;
  };
}

/**
 * One complete export for a session id.
 * @returns the standalone HTML document, or `undefined` when the session is unknown.
 */
async function buildExport(ctx, sessionId, signal) {
  const sessionQuery = ctx.get("sessionQuery");
  if (!sessionQuery) return undefined;
  let snapshot;
  try {
    snapshot = await sessionQuery.readSession(sessionId);
  } catch (error) {
    if (error && typeof error === "object" && String(error.name).includes("SessionQuery")) return undefined;
    throw error;
  }
  const attachments = ctx.get("attachments");
  return renderSessionHtml(snapshot, { loadImage: makeImageLoader(attachments), signal });
}

/** GET/HEAD /export/session-html?sessionId=<id> — streams the standalone HTML. */
async function handleRoute(ctx, req, res) {
  if (!hostAllowed(ctx, req.headers.host)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("forbidden host");
    return;
  }
  let url;
  try {
    url = new URL(req.url ?? "/", "http://dsh.internal");
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("bad request");
    return;
  }
  const sessionId = url.searchParams.get("sessionId");
  if (!sessionId) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("missing sessionId");
    return;
  }

  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });

  try {
    const html = await buildExport(ctx, sessionId, abort.signal);
    if (html === undefined) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("session not found");
      return;
    }
    const body = Buffer.from(html, "utf8");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFilename(sessionId)}"`,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "no-store",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(body);
  } catch (error) {
    if (abort.signal.aborted) return;
    const message = error instanceof Error ? error.message : String(error);
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`export failed: ${message}`);
  }
}

/** `/export-html` — succeeded command hands the download to the browser half. */
async function handleCommand(ctx, invocation) {
  const sessionId = invocation.agent?.id;
  if (!sessionId) {
    return { kind: "error", text: "Export failed: no active session." };
  }
  const sessionQuery = ctx.get("sessionQuery");
  if (!sessionQuery) {
    return { kind: "error", text: "Session export is unavailable in this deployment." };
  }
  try {
    if (ctx.get("webServer") !== undefined) {
      // The browser plugin observes this command and starts the download.
      return { kind: "success", text: "Preparing the HTML export; your browser will start the download." };
    }
    // No web surface: write the file next to the session and report its path.
    const snapshot = await sessionQuery.readSession(sessionId);
    const html = await renderSessionHtml(snapshot, {
      loadImage: makeImageLoader(ctx.get("attachments")),
      signal: invocation.signal,
    });
    const dir = snapshot.session?.cwd ?? process.cwd();
    const outputPath = join(dir, exportFilename(sessionId));
    mkdirSync(dir, { recursive: true });
    writeFileSync(outputPath, html, "utf8");
    return { kind: "success", text: `Exported session to ${outputPath}` };
  } catch (error) {
    if (invocation.signal.aborted) return { kind: "error", text: "Export cancelled." };
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "error", text: `Export failed: ${message}` };
  }
}

export function apply(ctx) {
  // The download route needs the Web server, which is optional: register
  // directly when it is already active, otherwise compose a child context so
  // the route exists as soon as a Web server comes up.
  const registerRoute = (routeCtx) =>
    routeCtx.webServer.register({
      kind: "exact",
      path: "/export/session-html",
      handler: (req, res) => handleRoute(routeCtx, req, res),
    });
  const webServer = ctx.get("webServer");
  if (webServer !== undefined) {
    ctx.effect(() => registerRoute(ctx), "session-html-export: download route");
  } else {
    ctx.inject(["webServer"], (webCtx) => {
      webCtx.effect(() => registerRoute(webCtx), "session-html-export: download route");
    });
  }

  ctx.effect(
    () => ctx.commands.register({
      name: "export-html",
      description: "Export this session as a standalone HTML file",
      handler: (invocation) => handleCommand(ctx, invocation),
    }),
    "session-html-export: command",
  );
}
