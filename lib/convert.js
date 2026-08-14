/**
 * DeepSeek Harness session events → pi-export-style HTML entry model.
 *
 * This module is pure: no cordis imports, no filesystem access. It maps the
 * DSH event log (SessionEvent[]) onto the entry vocabulary the export
 * template understands (messages, tool results, custom rows, compaction
 * cards, and header metadata).
 */

/** @typedef {{ type: string; seq: number; time: number; data: any; surfaceOp?: any }} DshEvent */

/**
 * Optional image loader. Receives the durable image reference carried by an
 * `image` content block and returns the verified bytes; `undefined` (or
 * absence of a loader) degrades to a text placeholder.
 * @typedef {(ref: { attachmentId: string; mediaType: string; name?: string; width?: number; height?: number }) => Promise<{ data: Uint8Array; mediaType: string } | undefined>} ImageLoader
 */

/** Parse a tool-call arguments JSON string; keep raw text when it is not JSON. */
function parseArguments(raw) {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

/** Join the text of an arbitrary content-block array (lossy helper). */
function textOf(blocks) {
  if (typeof blocks === "string") return blocks;
  if (!Array.isArray(blocks)) return "";
  return blocks
    .map((block) => {
      if (block && block.type === "text" && typeof block.text === "string") return block.text;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

/** Whether a surface event is a positional replacement (compaction / prune). */
function isReplacement(event) {
  const op = event?.surfaceOp;
  return typeof op === "object" && op !== null && op.op === "replace";
}

/**
 * Map DSH content blocks onto the export template's block vocabulary.
 * `image` blocks resolve through the loader; `tool-result` blocks are folded
 * into their own entries by the caller.
 */
async function mapContentBlocks(blocks, loadImage, signal) {
  if (typeof blocks === "string") return blocks;
  if (!Array.isArray(blocks)) return [];
  const out = [];
  for (const block of blocks) {
    if (!block || typeof block !== "object") continue;
    signal?.throwIfAborted();
    switch (block.type) {
      case "text":
        out.push({ type: "text", text: String(block.text ?? "") });
        break;
      case "reasoning":
        out.push({ type: "thinking", thinking: String(block.text ?? "") });
        break;
      case "tool-call":
        out.push({
          type: "toolCall",
          id: String(block.id),
          name: String(block.name),
          arguments: parseArguments(block.arguments),
        });
        break;
      case "image": {
        const ref = block.attachment;
        if (ref && loadImage) {
          try {
            const stored = await loadImage(ref);
            if (stored && stored.data) {
              out.push({
                type: "image",
                mimeType: stored.mediaType || ref.mediaType || "image/png",
                data: Buffer.from(stored.data).toString("base64"),
              });
              break;
            }
          } catch {
            // fall through to the text placeholder
          }
        }
        const label = ref?.name ? `${ref.name} (${ref.mediaType ?? "image"})` : "attached image";
        out.push({ type: "text", text: `[${label}]` });
        break;
      }
      case "tool-result":
        // Nested tool results are rendered from their own entries.
        break;
      default:
        out.push({ type: "text", text: JSON.stringify(block) });
    }
  }
  return out;
}

/**
 * Convert one complete DSH session snapshot into export data.
 *
 * @param {{ session: any; events: DshEvent[] }} snapshot - `sessionQuery.readSession` result.
 * @param {ImageLoader | undefined} loadImage - resolves `image` content blocks.
 * @param {AbortSignal | undefined} signal - cancellation for image loads.
 */
export async function convertSession(snapshot, loadImage, signal) {
  const { session, events } = snapshot;
  const entries = [];

  const callNames = new Map();
  let title;
  let model;
  let provider;
  let systemPrompt;
  let tools;
  const environment = {};

  // Compaction / prune replacements are shadowed: their adjacent metering
  // event (compaction/summary, compaction/prune) owns the presentation.
  const replacementSeqs = new Set();
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const type = event?.type;
    if (type === "compaction/summary" || type === "compaction/prune") {
      const next = events[i + 1];
      if (next && isReplacement(next)) replacementSeqs.add(next.seq);
    }
    if (type === "tool/call" && event.data?.callId) {
      callNames.set(String(event.data.callId), String(event.data.name));
    }
  }

  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    signal?.throwIfAborted();
    const type = event.type;
    const id = `e${event.seq}`;
    const timestamp = event.time;

    switch (type) {
      case "user/message": {
        const message = event.data;
        if (replacementSeqs.has(event.seq)) break;
        const sourceKind = message?.source?.kind;
        if (sourceKind === "user" || sourceKind === undefined) {
          entries.push({
            id,
            timestamp,
            type: "message",
            message: {
              role: "user",
              content: await mapContentBlocks(message?.content, loadImage, signal),
            },
          });
        } else if (sourceKind === "plugin") {
          const notice = message?.source?.form === "notice" ? message.source.summary : undefined;
          entries.push({
            id,
            timestamp,
            type: "custom_message",
            customType: message?.source?.plugin ?? "context",
            content: notice ?? textOf(message?.content),
            display: false,
          });
        }
        // kind "tool" never appears as its own event; other kinds are future-proofed.
        break;
      }

      case "assistant/message": {
        const message = event.data?.message;
        if (!message) break;
        const usage = event.data?.usage;
        const mapped = {
          role: "assistant",
          content: await mapContentBlocks(message.content, loadImage, signal),
        };
        if (message.source?.model) mapped.model = String(message.source.model);
        if (message.source?.provider) mapped.provider = String(message.source.provider);
        if (usage) {
          mapped.usage = {
            input: usage.inputTokens ?? 0,
            output: usage.outputTokens ?? 0,
            cacheRead: usage.cacheReadTokens ?? 0,
            cacheWrite: usage.cacheWriteTokens ?? 0,
          };
        }
        entries.push({ id, timestamp, type: "message", message: mapped });
        break;
      }

      case "tool/result": {
        const message = event.data?.message;
        const block = Array.isArray(message?.content) ? message.content[0] : undefined;
        if (!block || block.type !== "tool-result") break;
        const callId = String(block.toolCallId);
        entries.push({
          id,
          timestamp,
          type: "message",
          message: {
            role: "toolResult",
            toolCallId: callId,
            toolName: callNames.get(callId),
            content: await mapContentBlocks(block.content, loadImage, signal),
            details: event.data?.meta,
            isError: Boolean(block.isError || event.data?.error),
          },
        });
        break;
      }

      case "command/run":
        entries.push({
          id,
          timestamp,
          type: "custom_message",
          customType: "command",
          content: `/${String(event.data?.name ?? "")}${event.data?.args ? String(event.data.args) : ""}`,
          display: true,
        });
        break;

      case "command/done":
        entries.push({
          id,
          timestamp,
          type: "custom_message",
          customType: event.data?.kind === "success" ? "command-result" : "command-error",
          content: event.data?.text ?? "",
          display: true,
        });
        break;

      case "compaction/summary":
        entries.push({
          id,
          timestamp,
          type: "compaction",
          tokensBefore: event.data?.shadowedTokenCount ?? 0,
          summary: textOf(event.data?.summary),
        });
        break;

      case "session/title":
        if (typeof event.data?.title === "string" && event.data.title.trim()) {
          title = event.data.title;
        }
        break;

      case "request/context":
        if (event.data?.model) model = String(event.data.model);
        if (event.data?.provider) provider = String(event.data.provider);
        break;

      case "request/header": {
        const header = event.data?.header;
        if (header && event.data?.reason === "initial") {
          if (typeof header.system === "string") systemPrompt = header.system;
          if (Array.isArray(header.tools)) {
            tools = header.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            }));
          }
        }
        break;
      }

      case "permission/preset":
        environment.permission = String(event.data?.preset ?? "");
        break;
      case "sandbox/mode":
        environment.sandbox = String(event.data?.mode ?? "");
        break;
      case "approval/policy":
        environment.approval = String(event.data?.policy ?? "");
        break;
      case "agent-preset/selected":
        environment.preset = String(event.data?.agentPreset ?? "");
        break;

      default:
        // Everything else (turn/step markers, raw chunks, todo snapshots,
        // retries, unknown plugin events, the artifact header line, …) is
        // intentionally not projected onto the export.
        break;
    }
  }

  // DSH logs are linear; the export template renders the ancestor path as the
  // conversation view, so chain each entry onto its predecessor. Tool results
  // remain separate nodes (rendered as no-op rows, like the reference export).
  let previousId = null;
  for (let i = 0; i < entries.length; i++) {
    if (previousId !== null) entries[i].parentId = previousId;
    previousId = entries[i].id;
  }

  const header = {
    id: session.id,
    timestamp: session.createdAt,
    ...(title ? { title } : {}),
    ...(session.cwd ? { cwd: session.cwd } : {}),
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {}),
    ...(Object.keys(environment).length > 0 ? { environment } : {}),
  };

  return {
    header,
    entries,
    leafId: entries.length > 0 ? entries[entries.length - 1].id : null,
    ...(systemPrompt !== undefined ? { systemPrompt } : {}),
    ...(tools !== undefined ? { tools } : {}),
  };
}
