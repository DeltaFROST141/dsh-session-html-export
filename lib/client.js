/**
 * @dsh-session-html-export — browser half (prebuilt bundle).
 *
 * Observes the `/export-html` command and starts a browser download of the
 * host-rendered standalone HTML; also mounts an "HTML export" capsule into
 * the session header utilities slot, next to the built-in "Session log"
 * button. Mirrors the @deepseek-ai/dsh-session-log-export browser plugin.
 */
window.__ModuleLoader__.load({
	id: "dsh-session-html-export",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		let runtimeClient = require("@deepseek-ai/dsh-client-runtime/client");
		let reactJsxRuntime = require("react/jsx-runtime");
		let primitives = require("@deepseek-ai/dsh-client-ui-primitives");

		/* ---------------------------------------------------------- */
		/* Controller: one in-flight download per session              */
		/* ---------------------------------------------------------- */

		const INITIAL = { bySession: {} };

		function exportHtmlFilename(sessionId) {
			return `dsh-session-${String(sessionId).replace(/[^A-Za-z0-9_-]/g, "_")}.html`;
		}

		function hostBase() {
			const origin = globalThis.location?.origin;
			return origin !== void 0 && origin !== "null" ? origin : "http://dsh.internal";
		}

		function saveBlob(blob, filename) {
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = filename;
			anchor.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		}

		function messageOf(error) {
			return error instanceof Error ? error.message : String(error);
		}

		var SessionHtmlExportController = class {
			fetcher;
			store = (0, runtimeClient.createSnapshotStore)(INITIAL);
			active = /* @__PURE__ */ new Map();
			disposed = false;
			constructor(fetcher = (input, init) => fetch(input, init)) {
				this.fetcher = fetcher;
			}
			download(sessionId) {
				const existing = this.active.get(sessionId);
				if (existing !== void 0) return existing.done;
				if (this.disposed) return Promise.resolve();
				const abort = new AbortController();
				const done = this.run(sessionId, abort.signal).finally(() => {
					this.active.delete(sessionId);
				});
				this.active.set(sessionId, { abort, done });
				return done;
			}
			dismiss(sessionId) {
				const current = this.store.getSnapshot().bySession[String(sessionId)];
				if (current === void 0 || !current.open) return;
				this.publish(sessionId, { ...current, open: false });
			}
			async dispose() {
				this.disposed = true;
				const active = [...this.active.values()];
				for (const operation of active) operation.abort.abort();
				await Promise.allSettled(active.map((operation) => operation.done));
			}
			async run(sessionId, signal) {
				this.publish(sessionId, { open: true, status: "downloading", error: null });
				try {
					const url = new URL("/export/session-html", hostBase());
					url.searchParams.set("sessionId", sessionId);
					const response = await this.fetcher(url, { method: "GET", signal });
					if (!response.ok) {
						const detail = await response.text().catch(() => "");
						throw new Error(`Export failed: HTTP ${response.status}${detail === "" ? "" : ` ${detail}`}`);
					}
					const blob = await response.blob();
					saveBlob(blob, exportHtmlFilename(sessionId));
					const open = this.store.getSnapshot().bySession[String(sessionId)]?.open ?? true;
					this.publish(sessionId, { open, status: "success", error: null });
				} catch (error) {
					if (signal.aborted) return;
					const open = this.store.getSnapshot().bySession[String(sessionId)]?.open ?? true;
					this.publish(sessionId, { open, status: "error", error: messageOf(error) });
				}
			}
			publish(sessionId, entry) {
				this.store.update((state) => {
					state.bySession = { ...state.bySession, [String(sessionId)]: entry };
				});
			}
		};

		/* ---------------------------------------------------------- */
		/* Dialog + header capsule                                     */
		/* ---------------------------------------------------------- */

		function SessionHtmlExportDialog({ sessionId, useSessionHtmlExport, dismiss, t }) {
			const entry = useSessionHtmlExport((state) => state.bySession[String(sessionId)]);
			const status = entry?.status;
			const open = entry?.open === true;
			const error = status === "error" ? entry?.error || t("dialog.commandFailed") : null;
			return (0, reactJsxRuntime.jsx)(primitives.Modal, {
				open,
				onClose: () => { dismiss(sessionId); },
				title: status === "downloading" ? t("dialog.preparingTitle") : status === "success" ? t("dialog.successTitle") : t("dialog.errorTitle"),
				description: status === "downloading" ? t("dialog.preparingDescription") : status === "success" ? t("dialog.successDescription") : error ?? t("dialog.commandFailed"),
				closeLabel: t("dialog.close"),
				footer: (0, reactJsxRuntime.jsx)(primitives.Button, {
					variant: "primary",
					onClick: () => { dismiss(sessionId); },
					children: t("dialog.close")
				})
			});
		}

		const css = ".nL4_yW_htmlExportButton{border:1px solid var(--dsw-alias-border-l2);min-width:111px;height:32px;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);cursor:pointer;background:0 0;border-radius:18px;justify-content:center;align-items:center;gap:4px;padding:6px 12px;font-size:13px;font-weight:400;line-height:20px;display:inline-flex}.nL4_yW_htmlExportButton:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.nL4_yW_htmlExportButton:disabled{color:var(--dsw-alias-label-dimmed);cursor:wait}.nL4_yW_htmlExportButton span,.nL4_yW_htmlExportButton svg{flex:none}.nL4_yW_htmlExportButton span{white-space:nowrap}";
		const tagId = "dsh-session-html-export/HeaderAction.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-session-html-export";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}

		function SessionHtmlExportHeaderAction(props) {
			const { sessionId, useSessionHtmlExport, request } = props;
			const busy = useSessionHtmlExport((state) => state.bySession[String(sessionId)])?.status === "downloading";
			return (0, reactJsxRuntime.jsxs)(reactJsxRuntime.Fragment, { children: [
				(0, reactJsxRuntime.jsxs)("button", {
					type: "button",
					className: "nL4_yW_htmlExportButton",
					disabled: busy,
					"aria-busy": busy,
					onClick: () => { request(sessionId); },
					children: [
						(0, reactJsxRuntime.jsx)("span", { children: "HTML export" }),
						(0, reactJsxRuntime.jsx)(primitives.IconDownloadOutline16, { size: 12 })
					]
				}),
				(0, reactJsxRuntime.jsx)(SessionHtmlExportDialog, { ...props })
			] });
		}

		/* ---------------------------------------------------------- */
		/* Locale                                                      */
		/* ---------------------------------------------------------- */

		const NS = "session-html-export";
		const zh = {
			"dialog.preparingTitle": "正在导出 HTML",
			"dialog.preparingDescription": "正在把当前会话渲染成独立的 HTML 文件。",
			"dialog.successTitle": "HTML 导出已开始下载",
			"dialog.successDescription": "浏览器正在下载独立 HTML 文件，可离线打开。",
			"dialog.errorTitle": "HTML 导出失败",
			"dialog.close": "关闭",
			"dialog.commandFailed": "无法启动 HTML 导出。"
		};
		const en = {
			"dialog.preparingTitle": "Exporting HTML",
			"dialog.preparingDescription": "Rendering this session into a standalone HTML file.",
			"dialog.successTitle": "HTML download started",
			"dialog.successDescription": "The browser is downloading the standalone HTML file.",
			"dialog.errorTitle": "HTML export failed",
			"dialog.close": "Close",
			"dialog.commandFailed": "Could not start the HTML export."
		};

		/* ---------------------------------------------------------- */
		/* Plugin                                                      */
		/* ---------------------------------------------------------- */

		const inject = ["slots", "locale"];

		function apply(ctx) {
			const controller = new SessionHtmlExportController();
			ctx.provide("sessionHtmlExport", controller);
			ctx.effect(() => async () => {
				await controller.dispose();
			}, "session-html-export: browser download lifecycle");
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "session-html-export: browser dictionaries");
			ctx.on("command/executed", (sessionId, commandName, result) => {
				if (commandName === "export-html" && result && result.kind === "success") controller.download(sessionId);
			});
			ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
				name: "conversation.session.header.utilities",
				id: "session-html-export",
				locale: NS,
				inject: () => ({
					hooks: { sessionHtmlExport: controller.store },
					request: (sessionId) => controller.download(sessionId),
					dismiss: (sessionId) => { controller.dismiss(sessionId); }
				})
			}, SessionHtmlExportHeaderAction));
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
