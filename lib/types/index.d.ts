/**
 * @dsh-session-html-export — DeepSeek Harness plugin: standalone HTML session export.
 *
 * Host half: registers the `/export-html` human command and, when the
 * deployment mounts a Web server, the `/export/session-html` download route.
 * Browser half ("./client"): header "HTML export" capsule + download dialog.
 */

/** Cordis plugin name used by loader diagnostics. */
export declare const name = "session-html-export";

/** Services required before this plugin can compose. */
export declare const inject: string[];

/** Plugin entry point. */
export declare function apply(ctx: import("@deepseek-ai/cordis").Context): void;
