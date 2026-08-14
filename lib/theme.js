/**
 * Static export palette (dark theme).
 *
 * The exported HTML is fully standalone, so the template's CSS variables are
 * baked in at render time instead of resolving them from a live UI theme.
 * Values follow the DeepSeek Harness dark look; every variable referenced by
 * template.css / template.js is defined here.
 *
 * Contrast rules (against the dark backgrounds the template uses):
 *  - `--text` / `--userMessageText` / `--customMessageText` / `--mdHeading`
 *    are primary text (high contrast on their backgrounds).
 *  - `--muted` is secondary text (≥ 4.5:1); template.css must NOT use `--dim`
 *    as a text color — it is a border/marker tone only.
 */

/** CSS custom-property declarations for the inline stylesheet. */
export const THEME_VARS = [
  "--text: #e8e8ea",
  "--muted: #a6a6b1",
  "--dim: #45454f",
  "--border: #2f2f38",
  "--borderAccent: #4d9fff66",
  "--accent: #4d9fff",
  "--hover: #2a2a33",
  "--selectedBg: #3b3b46",
  "--error: #ef4444",
  "--warning: #f5a623",
  "--success: #22c55e",

  "--userMessageBg: #343541",
  "--userMessageText: #ececf1",

  "--customMessageBg: #3a3a2f",
  "--customMessageLabel: #d4b877",
  "--customMessageText: #e8e3c8",

  "--thinkingText: #9a9aa4",

  "--mdLink: #4d9fff",
  "--mdCode: #e6c07b",
  "--mdCodeBlockBorder: #2f2f38",
  "--mdHeading: #ececf1",
  "--mdHr: #3a3a44",
  "--mdQuote: #b8b8c0",
  "--mdQuoteBorder: #4d9fff66",
  "--mdListBullet: #a6a6b1",

  "--syntaxKeyword: #c792ea",
  "--syntaxString: #a5d6a7",
  "--syntaxNumber: #f78c6c",
  "--syntaxFunction: #82aaff",
  "--syntaxType: #ffcb6b",
  "--syntaxComment: #7f7f8a",
  "--syntaxVariable: #e8e8ea",
  "--syntaxOperator: #89ddff",
  "--syntaxPunctuation: #b8b8c0",

  "--toolOutput: #d6d6dd",
  "--toolSuccessBg: #2a3a2f",
  "--toolErrorBg: #3d2a2a",
  "--toolPendingBg: #2e2e36",
  "--toolDiffAdded: #6fbf8a",
  "--toolDiffRemoved: #e08a8a",
  "--toolDiffContext: #8a8a93",
].join(";\n      ") + ";";

/** Page / container / info background colors. */
export const BODY_BG = "rgb(24, 24, 30)";
export const CONTAINER_BG = "rgb(30, 30, 36)";
export const INFO_BG = "rgb(60, 55, 40)";
