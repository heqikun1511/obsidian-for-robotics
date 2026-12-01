"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => AIAgentPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian11 = require("obsidian");

// src/settings.ts
var import_obsidian5 = require("obsidian");

// src/llm.ts
var import_obsidian = require("obsidian");
function joinUrl(base, path) {
  return base.replace(/\/+$/, "") + path;
}
function parseError(status, text) {
  try {
    const j = JSON.parse(text);
    const err = j.error;
    const msg = (typeof err === "object" ? err?.message : void 0) ?? j.message ?? err ?? text;
    return `HTTP ${status}: ${typeof msg === "string" ? msg : JSON.stringify(msg)}`;
  } catch {
    return `HTTP ${status}: ${text.slice(0, 500)}`;
  }
}
var HttpError = class extends Error {
  constructor(message, status, retryAfterMs) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
};
function parseDuration(s) {
  let ms = 0;
  let matched = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(ms|s|m|h)/g)) {
    matched = true;
    const n = parseFloat(m[1]);
    ms += m[2] === "ms" ? n : m[2] === "s" ? n * 1e3 : m[2] === "m" ? n * 6e4 : n * 36e5;
  }
  return matched ? Math.ceil(ms) : void 0;
}
function retryAfter(headers, text) {
  const h = (k) => headers[k] ?? headers[k.toLowerCase()];
  const ms = Number(h("retry-after-ms"));
  if (ms > 0) return ms;
  const sec = Number(h("retry-after"));
  if (sec > 0) return sec * 1e3;
  const reset = h("x-ratelimit-reset-tokens") ?? h("x-ratelimit-reset-requests");
  const fromReset = reset ? parseDuration(reset) : void 0;
  if (fromReset) return fromReset;
  const m = text.match(/try again in ([\d.]+\s*(?:ms|s|m))/i);
  return m ? parseDuration(m[1]) : void 0;
}
async function postJson(url, headers, body) {
  const res = await (0, import_obsidian.requestUrl)({
    url,
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    throw: false
  });
  if (res.status < 200 || res.status >= 300) {
    throw new HttpError(parseError(res.status, res.text), res.status, retryAfter(res.headers ?? {}, res.text));
  }
  return res.json;
}
function argsToString(a) {
  return typeof a === "string" ? a : JSON.stringify(a ?? {});
}
function toOpenAIMessages(system, messages) {
  const out = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") {
      out.push({
        role: "user",
        content: m.images?.length ? [{ type: "text", text: m.content }, ...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))] : m.content
      });
    } else if (m.role === "assistant") {
      const msg = { role: "assistant", content: m.content || null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: c.arguments || "{}" }
        }));
      }
      if (m.reasoning) msg.reasoning_content = m.reasoning;
      out.push(msg);
    } else {
      out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
    }
  }
  return out;
}
async function chatOpenAI(p, system, messages, tools) {
  const body = {
    model: p.model,
    messages: toOpenAIMessages(system, messages)
  };
  if (tools.length) {
    body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
    body.tool_choice = "auto";
  }
  if (p.temperature >= 0) body.temperature = p.temperature;
  if (p.maxTokens > 0) body.max_tokens = p.maxTokens;
  if (p.reasoningEffort) body.reasoning_effort = p.reasoningEffort;
  const headers = {};
  if (p.apiKey) headers["Authorization"] = `Bearer ${p.apiKey}`;
  const json = await postJson(joinUrl(p.baseUrl, "/chat/completions"), headers, body);
  const msg = json?.choices?.[0]?.message;
  if (!msg) throw new Error("\u6A21\u578B\u8FD4\u56DE\u4E3A\u7A7A\uFF1A" + JSON.stringify(json).slice(0, 300));
  const toolCalls = (msg.tool_calls ?? []).map((c, i) => ({
    id: c.id || `call_${Date.now()}_${i}`,
    name: c.function?.name ?? "",
    arguments: argsToString(c.function?.arguments)
  }));
  return {
    content: typeof msg.content === "string" ? msg.content : "",
    toolCalls,
    reasoning: msg.reasoning_content || void 0,
    model: json.model,
    usage: { input: json.usage?.prompt_tokens, output: json.usage?.completion_tokens }
  };
}
function sanitizeOutputItem(item) {
  if (item.type === "reasoning") {
    if (!item.encrypted_content) return null;
    return { type: "reasoning", id: item.id, summary: item.summary ?? [], encrypted_content: item.encrypted_content };
  }
  if (item.type === "function_call") return { type: "function_call", call_id: item.call_id, name: item.name, arguments: item.arguments ?? "{}" };
  if (item.type === "message") {
    const text = (item.content ?? []).map((c) => c.text ?? "").join("");
    return text ? { role: "assistant", content: text } : null;
  }
  return null;
}
function toResponsesInput(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === "user") {
      out.push({
        role: "user",
        content: m.images?.length ? [{ type: "input_text", text: m.content }, ...m.images.map((i) => ({ type: "input_image", image_url: `data:${i.mediaType};base64,${i.data}` }))] : m.content
      });
    } else if (m.role === "assistant") {
      if (m.rawOutput?.length) {
        for (const it of m.rawOutput) {
          const x = sanitizeOutputItem(it);
          if (x) out.push(x);
        }
      } else {
        if (m.content) out.push({ role: "assistant", content: m.content });
        for (const c of m.toolCalls ?? []) out.push({ type: "function_call", call_id: c.id, name: c.name, arguments: c.arguments || "{}" });
      }
    } else {
      out.push({ type: "function_call_output", call_id: m.toolCallId, output: m.content });
    }
  }
  return out;
}
async function chatResponses(p, system, messages, tools) {
  const body = {
    model: p.model,
    instructions: system,
    input: toResponsesInput(messages),
    store: false,
    include: ["reasoning.encrypted_content"]
  };
  if (tools.length) body.tools = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters }));
  if (p.temperature >= 0) body.temperature = p.temperature;
  if (p.maxTokens > 0) body.max_output_tokens = p.maxTokens;
  if (p.reasoningEffort) body.reasoning = { effort: p.reasoningEffort };
  const headers = {};
  if (p.apiKey) headers["Authorization"] = `Bearer ${p.apiKey}`;
  const url = joinUrl(p.baseUrl, "/responses");
  let json;
  try {
    json = await postJson(url, headers, body);
  } catch (e) {
    if (/include|encrypted/i.test(e.message)) {
      delete body.include;
      json = await postJson(url, headers, body);
    } else throw e;
  }
  const output = json?.output ?? [];
  let content = "";
  const toolCalls = [];
  for (const it of output) {
    if (it.type === "message") {
      for (const c of it.content ?? []) if (c.type === "output_text" || c.type === "text") content += c.text ?? "";
    } else if (it.type === "function_call") {
      toolCalls.push({ id: it.call_id || it.id || `call_${Date.now()}`, name: it.name ?? "", arguments: argsToString(it.arguments) });
    }
  }
  if (!output.length && json?.error) throw new Error(JSON.stringify(json.error));
  if (json?.status === "incomplete" && !content && !toolCalls.length) {
    throw new Error(`\u6A21\u578B\u8F93\u51FA\u4E0D\u5B8C\u6574\uFF08${json.incomplete_details?.reason ?? "unknown"}\uFF09\uFF0C\u53EF\u4EE5\u5728\u8BBE\u7F6E\u91CC\u8C03\u5927\u6700\u5927\u8F93\u51FA token \u6216\u964D\u4F4E\u63A8\u7406\u5F3A\u5EA6`);
  }
  return { content, toolCalls, rawOutput: output, model: json.model, usage: { input: json.usage?.input_tokens, output: json.usage?.output_tokens } };
}
function toAnthropicMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === "user") {
      const blocks = [
        ...(m.images ?? []).map((i) => ({ type: "image", source: { type: "base64", media_type: i.mediaType, data: i.data } })),
        { type: "text", text: m.content }
      ];
      const last = out[out.length - 1];
      if (last && last.role === "user") last.content.push(...blocks);
      else out.push({ role: "user", content: blocks });
    } else if (m.role === "assistant") {
      const blocks = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) {
        let input = {};
        try {
          input = JSON.parse(c.arguments || "{}");
        } catch {
        }
        blocks.push({ type: "tool_use", id: c.id, name: c.name, input });
      }
      if (!blocks.length) blocks.push({ type: "text", text: "(empty)" });
      out.push({ role: "assistant", content: blocks });
    } else {
      const block = { type: "tool_result", tool_use_id: m.toolCallId, content: m.content };
      const last = out[out.length - 1];
      if (last && last.role === "user" && last.content.every((b) => b.type === "tool_result")) {
        last.content.push(block);
      } else {
        out.push({ role: "user", content: [block] });
      }
    }
  }
  return out;
}
async function chatAnthropic(p, system, messages, tools) {
  const body = {
    model: p.model,
    system,
    messages: toAnthropicMessages(messages),
    max_tokens: p.maxTokens > 0 ? p.maxTokens : 8192
  };
  if (tools.length) body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  if (p.temperature >= 0) body.temperature = p.temperature;
  const json = await postJson(
    joinUrl(p.baseUrl, "/v1/messages"),
    { "x-api-key": p.apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
    body
  );
  let content = "";
  const toolCalls = [];
  for (const b of json?.content ?? []) {
    if (b.type === "text") content += b.text ?? "";
    else if (b.type === "tool_use") toolCalls.push({ id: b.id ?? `call_${Date.now()}`, name: b.name ?? "", arguments: JSON.stringify(b.input ?? {}) });
  }
  return { content, toolCalls, model: json.model, usage: { input: json.usage?.input_tokens, output: json.usage?.output_tokens } };
}
var MAX_RETRIES = 10;
var MAX_WAIT_MS = 6e4;
function retryReason(e) {
  if (e instanceof HttpError) {
    if (e.status === 429) return /insufficient_quota|exceeded your current quota|billing/i.test(e.message) ? null : "\u89E6\u53D1\u9650\u6D41";
    if (e.status === 408 || e.status === 409 || e.status === 425) return "\u8BF7\u6C42\u8D85\u65F6";
    if (e.status === 529 || e.status === 503) return "\u670D\u52A1\u7E41\u5FD9";
    if (e.status >= 500) return "\u670D\u52A1\u5668\u51FA\u9519";
    return null;
  }
  return /net::|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i.test(String(e?.message ?? e)) ? "\u7F51\u7EDC\u5F02\u5E38" : null;
}
async function wait(ms, isAborted) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (isAborted?.()) return;
    await new Promise((r) => window.setTimeout(r, Math.min(250, end - Date.now())));
  }
}
async function chat(p, system, messages, tools, retry = {}) {
  if (!p.model) throw new Error(`\u63D0\u4F9B\u5546\u300C${p.name}\u300D\u8FD8\u6CA1\u6709\u586B\u5199\u6A21\u578B\u540D\u79F0`);
  for (let attempt = 0; ; attempt++) {
    try {
      if (p.kind === "anthropic") return await chatAnthropic(p, system, messages, tools);
      if (p.kind === "openai-responses") return await chatResponses(p, system, messages, tools);
      return await chatOpenAI(p, system, messages, tools);
    } catch (e) {
      const reason = retryReason(e);
      if (!reason || attempt >= MAX_RETRIES || retry.isAborted?.()) throw e;
      const hint = e instanceof HttpError ? e.retryAfterMs : void 0;
      const backoff = Math.min(MAX_WAIT_MS, 1e3 * 2 ** attempt);
      const ms = Math.min(MAX_WAIT_MS, Math.max(hint ?? 0, hint ? 0 : backoff)) + Math.floor(Math.random() * 500) + 200;
      retry.onRetry?.(attempt + 1, ms, reason);
      await wait(ms, () => retry.isAborted?.() ?? false);
      if (retry.isAborted?.()) throw e;
    }
  }
}
async function listModels(p) {
  const headers = p.kind === "anthropic" ? { "x-api-key": p.apiKey, "anthropic-version": "2023-06-01" } : p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {};
  const url = joinUrl(p.baseUrl, p.kind === "anthropic" ? "/v1/models?limit=100" : "/models");
  const res = await (0, import_obsidian.requestUrl)({ url, method: "GET", headers, throw: false });
  if (res.status < 200 || res.status >= 300) throw new Error(parseError(res.status, res.text));
  const json = res.json;
  const data = json?.data ?? json?.models ?? [];
  return data.map((m) => m.id ?? m.name ?? "").filter(Boolean).sort();
}

// src/secrets.ts
var import_obsidian2 = require("obsidian");
function getSecretStorage(app) {
  if (!(0, import_obsidian2.requireApiVersion)("1.11.4")) return null;
  const storage = app.secretStorage;
  return storage && typeof storage.getSecret === "function" && typeof storage.setSecret === "function" ? storage : null;
}
function secretIdFor(p) {
  return `ai-note-agent-${p.id.toLowerCase().replace(/[^a-z0-9-]/g, "")}`;
}
function readApiKey(app, p) {
  const storage = getSecretStorage(app);
  if (storage && p.apiKeySecret) return storage.getSecret(p.apiKeySecret) ?? "";
  return p.apiKey;
}
function writeApiKey(app, p, value) {
  const storage = getSecretStorage(app);
  if (!storage) {
    p.apiKey = value;
    return false;
  }
  const id = p.apiKeySecret || secretIdFor(p);
  storage.setSecret(id, value);
  p.apiKeySecret = id;
  p.apiKey = "";
  return true;
}
function clearApiKey(app, p) {
  const storage = getSecretStorage(app);
  if (storage && p.apiKeySecret) storage.setSecret(p.apiKeySecret, "");
}
function withApiKey(app, p) {
  return { ...p, apiKey: readApiKey(app, p) };
}
function migrateApiKeys(app, providers) {
  if (!getSecretStorage(app)) return false;
  let changed = false;
  for (const p of providers) {
    if (!p.apiKey) continue;
    try {
      writeApiKey(app, p, p.apiKey);
      changed = true;
    } catch (e) {
      console.warn(`[AI Note Agent] Could not move the API key of "${p.name}" to secret storage`, e);
    }
  }
  return changed;
}
function keyStorageDescription(app, pluginId) {
  return getSecretStorage(app) ? "API key \u4FDD\u5B58\u5728 Obsidian \u7684\u7CFB\u7EDF\u5BC6\u94A5\u5B58\u50A8\u4E2D\uFF0C\u4E0D\u4F1A\u5199\u5165\u63D2\u4EF6\u7684 data.json\uFF0C\u4E5F\u4E0D\u4F1A\u88AB\u4ED3\u5E93\u540C\u6B65\u5DE5\u5177\u540C\u6B65\u3002\u5728\u53E6\u4E00\u53F0\u8BBE\u5907\u4E0A\u4F7F\u7528\u65F6\uFF0C\u9700\u8981\u5728\u90A3\u53F0\u8BBE\u5907\u4E0A\u91CD\u65B0\u586B\u5199\u4E00\u6B21 API key\u3002" : `API key \u4EE5\u660E\u6587\u4FDD\u5B58\u5728 ${app.vault.configDir}/plugins/${pluginId}/data.json \u4E2D\uFF08\u5F53\u524D Obsidian \u7248\u672C\u4F4E\u4E8E 1.11.4\uFF0C\u4E0D\u652F\u6301\u7CFB\u7EDF\u5BC6\u94A5\u5B58\u50A8\uFF09\u3002\u5982\u679C\u4F60\u540C\u6B65\u6216\u516C\u5F00\u4ED3\u5E93\uFF0C\u8BF7\u6CE8\u610F\u4E0D\u8981\u6CC4\u9732\u8BE5\u6587\u4EF6\u3002`;
}

// src/permissions.ts
var import_obsidian4 = require("obsidian");

// src/diff.ts
var import_obsidian3 = require("obsidian");
function lineDiff(a, b) {
  const A = a.split("\n");
  const B = b.split("\n");
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length - 1, endB = B.length - 1;
  while (endA >= start && endB >= start && A[endA] === B[endB]) {
    endA--;
    endB--;
  }
  const midA = A.slice(start, endA + 1);
  const midB = B.slice(start, endB + 1);
  const head = A.slice(0, start).map((t) => ({ type: "same", text: t }));
  const tail = A.slice(endA + 1).map((t) => ({ type: "same", text: t }));
  const n = midA.length, m = midB.length;
  let mid = [];
  if (n * m > 4e6) {
    mid = [...midA.map((t) => ({ type: "del", text: t })), ...midB.map((t) => ({ type: "add", text: t }))];
  } else {
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i2 = n - 1; i2 >= 0; i2--)
      for (let j2 = m - 1; j2 >= 0; j2--)
        dp[i2][j2] = midA[i2] === midB[j2] ? dp[i2 + 1][j2 + 1] + 1 : Math.max(dp[i2 + 1][j2], dp[i2][j2 + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        mid.push({ type: "same", text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) mid.push({ type: "del", text: midA[i++] });
      else mid.push({ type: "add", text: midB[j++] });
    }
    while (i < n) mid.push({ type: "del", text: midA[i++] });
    while (j < m) mid.push({ type: "add", text: midB[j++] });
  }
  return [...head, ...mid, ...tail];
}
function diffStats(d) {
  return { add: d.filter((l) => l.type === "add").length, del: d.filter((l) => l.type === "del").length };
}
function renderDiff(el, d, context = 3) {
  const box = el.createDiv({ cls: "aiac-diff" });
  const keep = new Array(d.length).fill(false);
  d.forEach((l, i) => {
    if (l.type !== "same") for (let k = Math.max(0, i - context); k <= Math.min(d.length - 1, i + context); k++) keep[k] = true;
  });
  let skipped = 0;
  const flush = () => {
    if (skipped) box.createDiv({ cls: "aiac-diff-skip", text: `\u2026 \u7701\u7565 ${skipped} \u884C\u672A\u6539\u52A8\u5185\u5BB9 \u2026` });
    skipped = 0;
  };
  d.forEach((l, i) => {
    if (!keep[i]) {
      skipped++;
      return;
    }
    flush();
    const row = box.createDiv({ cls: `aiac-diff-line aiac-diff-${l.type}` });
    row.createSpan({ cls: "aiac-diff-sign", text: l.type === "add" ? "+" : l.type === "del" ? "\u2212" : " " });
    row.createSpan({ text: l.text || " " });
  });
  flush();
}
var ConfirmChangeModal = class extends import_obsidian3.Modal {
  constructor(app, title, description, before, after, resolve, options = {}) {
    super(app);
    this.title = title;
    this.description = description;
    this.before = before;
    this.after = after;
    this.resolve = resolve;
    this.options = options;
    this.resolved = false;
  }
  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("aiac-confirm-modal");
    contentEl.createEl("h3", { text: this.title });
    if (this.description) contentEl.createEl("p", { text: this.description, cls: "aiac-muted" });
    if (this.before !== null || this.after !== null) {
      const d = lineDiff(this.before ?? "", this.after ?? "");
      const st = diffStats(d);
      contentEl.createEl("p", { cls: "aiac-muted", text: `+${st.add} \u884C  \u2212${st.del} \u884C` });
      renderDiff(contentEl, d);
    }
    if (this.options.code) contentEl.createEl("pre", { cls: "aiac-confirm-code", text: this.options.code });
    const btns = contentEl.createDiv({ cls: "aiac-modal-buttons" });
    btns.createEl("button", { text: "\u62D2\u7EDD" }).onclick = () => this.finish("deny");
    if (this.options.grantLabel) {
      btns.createEl("button", { text: "\u59CB\u7EC8\u5141\u8BB8\u6B64\u7C7B\u64CD\u4F5C", attr: { "aria-label": `\u4E4B\u540E\u300C${this.options.grantLabel}\u300D\u5C06\u76F4\u63A5\u6267\u884C\uFF0C\u4E0D\u518D\u8BE2\u95EE` } }).onclick = () => this.finish("always");
    }
    const ok = btns.createEl("button", { text: this.options.okText ?? "\u5E94\u7528\u4FEE\u6539", cls: "mod-cta" });
    ok.onclick = () => this.finish("once");
    window.setTimeout(() => ok.focus(), 50);
  }
  finish(v) {
    if (!this.resolved) {
      this.resolved = true;
      this.resolve(v);
    }
    this.close();
  }
  onClose() {
    if (!this.resolved) {
      this.resolved = true;
      this.resolve("deny");
    }
    this.contentEl.empty();
  }
};
function askPermission(app, title, description, before, after, options) {
  return new Promise((resolve) => new ConfirmChangeModal(app, title, description, before, after, resolve, options).open());
}

// src/permissions.ts
var MODE_LABELS = {
  manual: "\u624B\u52A8\u786E\u8BA4",
  grant: "\u6309\u6388\u6743\u6267\u884C",
  auto: "\u81EA\u52A8\u6267\u884C"
};
var PERMISSION_LABELS = {
  "note-edit": "\u521B\u5EFA\u548C\u4FEE\u6539\u7B14\u8BB0",
  "note-move": "\u79FB\u52A8 / \u91CD\u547D\u540D\u7B14\u8BB0",
  "note-delete": "\u5220\u9664\u7B14\u8BB0\uFF08\u79FB\u5230\u56DE\u6536\u7AD9\uFF09",
  "obsidian-command": "\u6267\u884C Obsidian \u547D\u4EE4",
  "obsidian-plugin": "\u542F\u7528 / \u505C\u7528\u63D2\u4EF6",
  "obsidian-settings": "\u4FEE\u6539 Obsidian \u548C\u63D2\u4EF6\u8BBE\u7F6E",
  "system-open": "\u542F\u52A8\u5E94\u7528\u3001\u6253\u5F00\u6587\u4EF6\u6216\u7F51\u5740",
  "system-shell": "\u6267\u884C\u672C\u5730 shell \u547D\u4EE4"
};
var PERMISSION_KEYS = Object.keys(PERMISSION_LABELS);
function normalizePermissions(s) {
  const mode = s.confirmMode;
  if (mode === "always") s.confirmMode = "manual";
  else if (mode === "never") s.confirmMode = "auto";
  else if (!(mode in MODE_LABELS)) s.confirmMode = "manual";
  s.grantedPermissions = Array.isArray(s.grantedPermissions) ? s.grantedPermissions.filter((k) => PERMISSION_KEYS.includes(k)) : [];
}
var PermissionGate = class {
  constructor(app, getSettings, save) {
    this.app = app;
    this.getSettings = getSettings;
    this.save = save;
  }
  isAllowed(key) {
    const s = this.getSettings();
    return s.confirmMode === "auto" || s.confirmMode === "grant" && s.grantedPermissions.includes(key);
  }
  async confirm(key, title, desc, before, after, options = {}) {
    if (this.isAllowed(key)) return true;
    const decision = await askPermission(this.app, title, desc, before, after, { ...options, grantLabel: PERMISSION_LABELS[key] });
    if (decision === "always") await this.grant(key);
    return decision !== "deny";
  }
  /** 授权某类操作，并切换到“按授权执行”模式 */
  async grant(key) {
    const s = this.getSettings();
    if (!s.grantedPermissions.includes(key)) s.grantedPermissions.push(key);
    if (s.confirmMode === "manual") s.confirmMode = "grant";
    await this.save();
    new import_obsidian4.Notice(`\u5DF2\u6388\u6743\uFF1A${PERMISSION_LABELS[key]}\u3002\u4E4B\u540E\u8FD9\u7C7B\u64CD\u4F5C\u5C06\u76F4\u63A5\u6267\u884C\uFF0C\u53EF\u5728\u804A\u5929\u9762\u677F\u6216\u8BBE\u7F6E\u4E2D\u6536\u56DE\u3002`);
  }
};

// src/settings.ts
var PRESETS = [
  { label: "OpenAI", kind: "openai-responses", baseUrl: "https://api.openai.com/v1", model: "gpt-4o" },
  { label: "Anthropic (Claude)", kind: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-5" },
  { label: "DeepSeek", kind: "openai", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { label: "Google Gemini (OpenAI \u517C\u5BB9)", kind: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { label: "Moonshot / Kimi", kind: "openai", baseUrl: "https://api.moonshot.cn/v1", model: "kimi-k2-0905-preview" },
  { label: "\u963F\u91CC\u901A\u4E49\u5343\u95EE (DashScope)", kind: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { label: "\u667A\u8C31 GLM", kind: "openai", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4.6" },
  { label: "\u7845\u57FA\u6D41\u52A8 SiliconFlow", kind: "openai", baseUrl: "https://api.siliconflow.cn/v1", model: "deepseek-ai/DeepSeek-V3" },
  { label: "OpenRouter", kind: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o" },
  { label: "Ollama\uFF08\u672C\u5730\uFF09", kind: "openai", baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b" },
  { label: "\u81EA\u5B9A\u4E49 OpenAI \u517C\u5BB9", kind: "openai", baseUrl: "https://", model: "" }
];
var DEFAULT_SYSTEM_PROMPT = `\u4F60\u662F\u5D4C\u5165\u5728 Obsidian \u4E2D\u7684\u7B14\u8BB0\u52A9\u624B\uFF08Agent\uFF09\u3002\u4F60\u53EF\u4EE5\u901A\u8FC7\u5DE5\u5177\u8BFB\u53D6\u3001\u641C\u7D22\u3001\u521B\u5EFA\u548C\u4FEE\u6539\u7528\u6237\u4ED3\u5E93\uFF08vault\uFF09\u91CC\u7684 Markdown \u7B14\u8BB0\u3002

\u5DE5\u4F5C\u539F\u5219\uFF1A
1. \u4FEE\u6539\u7B14\u8BB0\u524D\uFF0C\u5148\u7528 read_note \u6216 get_current_note \u8BFB\u53D6\u6700\u65B0\u5185\u5BB9\uFF0C\u4E0D\u8981\u51ED\u8BB0\u5FC6\u6539\u5199\u3002
2. \u5C40\u90E8\u4FEE\u6539\u4F18\u5148\u4F7F\u7528 edit_note\uFF08\u7CBE\u786E\u7684 old_text \u2192 new_text \u66FF\u6362\uFF09\uFF0C\u53EA\u6709\u5728\u9700\u8981\u6574\u4F53\u91CD\u5199\u65F6\u624D\u7528 write_note\u3002
3. \u4FDD\u7559\u7528\u6237\u539F\u6709\u7684\u683C\u5F0F\uFF1AYAML frontmatter\u3001[[\u53CC\u94FE]]\u3001#\u6807\u7B7E\u3001callout\u3001\u4EE3\u7801\u5757\u7B49\u3002
4. \u7528\u6237\u8BF4\u201C\u8FD9\u7BC7\u7B14\u8BB0/\u5F53\u524D\u7B14\u8BB0/\u8FD9\u6BB5\u201D\u65F6\uFF0C\u6307\u7684\u662F\u4E0A\u4E0B\u6587\u4E2D\u7ED9\u51FA\u7684\u5F53\u524D\u7B14\u8BB0\u6216\u9009\u4E2D\u6587\u672C\u3002
5. \u4E0D\u786E\u5B9A\u7528\u6237\u610F\u56FE\u3001\u6216\u64CD\u4F5C\u4F1A\u5927\u91CF\u5220\u9664\u5185\u5BB9\u65F6\uFF0C\u5148\u8BF4\u660E\u8BA1\u5212\u518D\u6267\u884C\u3002
6. \u5B8C\u6210\u540E\u7528\u7B80\u77ED\u7684\u4E2D\u6587\u8BF4\u660E\u4F60\u505A\u4E86\u54EA\u4E9B\u4FEE\u6539\u3002`;
function newProviderFromPreset(p) {
  return {
    id: Math.random().toString(36).slice(2, 10),
    name: p.label,
    kind: p.kind,
    baseUrl: p.baseUrl,
    apiKey: "",
    model: p.model,
    temperature: -1,
    maxTokens: 0
  };
}
var DEFAULT_SETTINGS = {
  providers: [newProviderFromPreset(PRESETS[0])],
  activeProviderId: "",
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  confirmMode: "manual",
  grantedPermissions: [],
  maxSteps: 20,
  maxReadChars: 4e4,
  showToolDetails: true,
  allowSystemControl: false,
  allowObsidianControl: true,
  allowSubAgents: true,
  contextBudget: 8e4,
  panelPosition: "right-split",
  appliedPanelPosition: ""
};
var KIND_LABELS = {
  "openai-responses": "\u5B98\u65B9 OpenAI \u63A5\u53E3\uFF08\u63A8\u8350\uFF09",
  openai: "OpenAI \u517C\u5BB9\u63A5\u53E3\uFF08\u7B2C\u4E09\u65B9\uFF09",
  anthropic: "Anthropic"
};
var PANEL_OPTIONS = {
  "right-split": "\u53F3\u4FA7\u8FB9\u680F \xB7 \u4E0A\u4E0B\u5206\u5C4F\uFF08\u63A8\u8350\uFF09",
  "right-tab": "\u53F3\u4FA7\u8FB9\u680F \xB7 \u4F5C\u4E3A\u6807\u7B7E\u9875",
  "left-split": "\u5DE6\u4FA7\u8FB9\u680F \xB7 \u6587\u4EF6\u5217\u8868\u4E0B\u65B9",
  "main-split": "\u7F16\u8F91\u533A \xB7 \u5DE6\u53F3\u5206\u5C4F"
};
var CONFIRM_OPTIONS = {
  manual: "\u624B\u52A8\u786E\u8BA4\uFF08\u63A8\u8350\uFF09",
  grant: "\u6309\u6388\u6743\u6267\u884C",
  auto: "\u81EA\u52A8\u6267\u884C"
};
var GRANT_PREFIX = "grant:";
var REASONING_OPTIONS = {
  "": "\u6A21\u578B\u9ED8\u8BA4",
  none: "None\uFF08\u5173\u95ED\u63A8\u7406\uFF09",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High"
};
var TEXT = {
  activeDesc: "\u804A\u5929\u9762\u677F\u9876\u90E8\u4E5F\u53EF\u4EE5\u5207\u6362",
  panelDesc: "\u201C\u53F3\u4FA7\u8FB9\u680F\uFF08\u4E0A\u4E0B\u5206\u5C4F\uFF09\u201D\u4F1A\u8BA9\u5BF9\u8BDD\u9762\u677F\u548C\u5927\u7EB2\u7B49\u9762\u677F\u540C\u65F6\u663E\u793A\uFF0C\u4E0D\u518D\u4E92\u76F8\u906E\u6321\u3002\u4E5F\u53EF\u4EE5\u76F4\u63A5\u62D6\u52A8\u9762\u677F\u7684\u6807\u7B7E\u5230\u4EFB\u610F\u4F4D\u7F6E\u3002",
  confirmDesc: "\u201C\u624B\u52A8\u786E\u8BA4\u201D\u6BCF\u6B21\u64CD\u4F5C\u90FD\u5F39\u7A97\uFF0C\u7531\u4F60\u51B3\u5B9A\u662F\u5426\u6267\u884C\uFF1B\u201C\u6309\u6388\u6743\u6267\u884C\u201D\u5BF9\u4E0B\u65B9\u52FE\u9009\u7684\u64CD\u4F5C\u76F4\u63A5\u6267\u884C\uFF0C\u5176\u4F59\u4ECD\u5F39\u7A97\uFF1B\u201C\u81EA\u52A8\u6267\u884C\u201D\u6240\u6709\u64CD\u4F5C\u90FD\u76F4\u63A5\u6267\u884C\uFF0C\u4E0D\u518D\u8BE2\u95EE\u3002\u4FEE\u6539\u4ECD\u53EF\u5728\u804A\u5929\u9762\u677F\u4E2D\u64A4\u9500\u3002\u804A\u5929\u9762\u677F\u5E95\u90E8\u4E5F\u53EF\u4EE5\u5207\u6362\u3002",
  grantDesc: "\u5728\u201C\u6309\u6388\u6743\u6267\u884C\u201D\u6A21\u5F0F\u4E0B\uFF0C\u52FE\u9009\u7684\u64CD\u4F5C\u76F4\u63A5\u6267\u884C\u3002\u786E\u8BA4\u5F39\u7A97\u4E2D\u70B9\u51FB\u201C\u59CB\u7EC8\u5141\u8BB8\u6B64\u7C7B\u64CD\u4F5C\u201D\u4E5F\u4F1A\u52FE\u9009\u5BF9\u5E94\u9879\u3002",
  maxStepsDesc: "\u4E00\u6B21\u8BF7\u6C42\u4E2D\u52A9\u624B\u6700\u591A\u8C03\u7528\u591A\u5C11\u8F6E\u5DE5\u5177\uFF0C\u9632\u6B62\u6B7B\u5FAA\u73AF",
  contextDesc: "\u5BF9\u8BDD\u8D8A\u957F\uFF0C\u6BCF\u6B21\u8BF7\u6C42\u53D1\u7ED9\u6A21\u578B\u7684 token \u8D8A\u591A\uFF0C\u8D8A\u6162\u4E5F\u8D8A\u5BB9\u6613\u89E6\u53D1\u9650\u6D41\u3002\u4F30\u7B97\u8D85\u8FC7\u8FD9\u4E2A\u6570\u7684\u4E00\u534A\u65F6\uFF0C\u5148\u622A\u77ED\u8F83\u65E9\u7684\u5DE5\u5177\u7ED3\u679C\u548C\u9644\u4EF6\uFF1B\u8D85\u8FC7\u8FD9\u4E2A\u6570\u65F6\uFF0C\u628A\u8F83\u65E9\u7684\u5BF9\u8BDD\u4EA4\u7ED9\u6A21\u578B\u603B\u7ED3\u6210\u6458\u8981\uFF0C\u53EA\u4FDD\u7559\u6700\u8FD1\u7684\u6D88\u606F\u539F\u6587\u3002\u586B 0 \u5173\u95ED\u538B\u7F29\u3002",
  maxReadDesc: "\u8D85\u957F\u7B14\u8BB0\u4F1A\u88AB\u622A\u65AD\u540E\u518D\u53D1\u7ED9\u6A21\u578B\uFF0C\u8282\u7701 token",
  promptDesc: "\u5B9A\u4E49\u52A9\u624B\u7684\u89D2\u8272\u548C\u89C4\u5219",
  obsidianControlDesc: "\u5141\u8BB8 Agent \u6267\u884C Obsidian \u547D\u4EE4\u3001\u542F\u7528\u6216\u505C\u7528\u6838\u5FC3\u63D2\u4EF6\u548C\u7B2C\u4E09\u65B9\u63D2\u4EF6\u3001\u8BFB\u53D6\u548C\u4FEE\u6539\u5E94\u7528\u53CA\u63D2\u4EF6\u8BBE\u7F6E\u3002\u6BCF\u6B21\u6539\u52A8\u90FD\u4F1A\u5148\u5F39\u7A97\u786E\u8BA4\uFF0C\u5E76\u53EF\u5728\u804A\u5929\u4E2D\u64A4\u9500\uFF1B\u7591\u4F3C\u5BC6\u94A5\u7684\u8BBE\u7F6E\u9879\u4F1A\u6253\u7801\u540E\u518D\u7ED9\u6A21\u578B\uFF1B\u4E0D\u80FD\u63A7\u5236\u672C\u63D2\u4EF6\u81EA\u8EAB\u3002",
  subAgentsDesc: "\u5141\u8BB8 Agent \u628A\u5927\u4EFB\u52A1\u62C6\u6210\u591A\u4E2A\u5B50\u4EFB\u52A1\uFF0C\u540C\u65F6\u6D3E\u7ED9\u591A\u4E2A\u5B50 Agent \u5E76\u884C\u6267\u884C\uFF08\u4F8B\u5982\u6279\u91CF\u6574\u7406\u591A\u7BC7\u7B14\u8BB0\uFF09\uFF0C\u5B8C\u6210\u540E\u6C47\u603B\u7ED3\u679C\u3002\u5B50 Agent \u4F7F\u7528\u540C\u4E00\u4E2A\u6A21\u578B\u548C\u540C\u6837\u7684\u6743\u9650\u8BBE\u7F6E\uFF0C\u4F1A\u6D88\u8017\u66F4\u591A token\u3002",
  systemControlDesc: "\u5141\u8BB8 Agent \u542F\u52A8\u672C\u5730\u5E94\u7528\u3001\u7528\u9ED8\u8BA4\u7A0B\u5E8F\u6253\u5F00\u6587\u4EF6\u6216\u7F51\u5740\u3001\u6267\u884C shell \u547D\u4EE4\uFF08macOS \u4E0A\u8FD8\u53EF\u901A\u8FC7 AppleScript \u63A7\u5236\u5176\u4ED6\u5E94\u7528\uFF09\u3002\u6BCF\u6B21\u64CD\u4F5C\u90FD\u4F1A\u5148\u5F39\u7A97\u663E\u793A\u5177\u4F53\u547D\u4EE4\uFF0C\u7531\u4F60\u786E\u8BA4\u540E\u624D\u6267\u884C\u3002\u547D\u4EE4\u4EE5\u4F60\u7684\u7528\u6237\u6743\u9650\u8FD0\u884C\uFF0C\u8BF7\u53EA\u5728\u4FE1\u4EFB\u6240\u7528\u6A21\u578B\u65F6\u5F00\u542F\u3002\u4EC5\u684C\u9762\u7248\u53EF\u7528\u3002",
  kindDesc: "OpenAI \u5B98\u65B9\uFF08\u5C24\u5176\u662F\u63A8\u7406\u6A21\u578B\uFF09\u9009\u7B2C\u4E00\u9879\uFF1B\u5176\u4ED6\u7B2C\u4E09\u65B9\u670D\u52A1\u9009\u517C\u5BB9\u63A5\u53E3\uFF1BClaude \u5B98\u65B9\u9009 Anthropic",
  modelDesc: "\u9700\u8981\u652F\u6301\u5DE5\u5177\u8C03\u7528\uFF08function calling\uFF09\u7684\u6A21\u578B",
  reasoningDesc: "\u4EC5\u5BF9\u63A8\u7406\u6A21\u578B\uFF08\u5982 GPT-5 / o \u7CFB\u5217\uFF09\u6709\u6548\u3002\u8D8A\u9AD8\u8D8A\u806A\u660E\u4F46\u8D8A\u6162\u8D8A\u8D35\uFF1B\u6539\u7B14\u8BB0\u8FD9\u7C7B\u4EFB\u52A1\u901A\u5E38 low \u6216 medium \u5C31\u591F\u3002",
  tempDesc: "\u6E29\u5EA6\u586B -1 \u8868\u793A\u4F7F\u7528\u6A21\u578B\u9ED8\u8BA4\u503C\uFF1B\u6700\u5927 token \u586B 0 \u8868\u793A\u9ED8\u8BA4"
};
function isLocalUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)/.test(url);
}
var AgentSettingTab = class extends import_obsidian5.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.presetIndex = 0;
    this.activeSelect = null;
    this.plugin = plugin;
  }
  // =====================================================================
  // Obsidian 1.13+：声明式设置。设置项会出现在 Obsidian 的设置搜索里。
  // =====================================================================
  getSettingDefinitions() {
    const s = this.plugin.settings;
    return [
      {
        type: "group",
        heading: "\u6A21\u578B\u63D0\u4F9B\u5546",
        items: [
          {
            name: "\u5F53\u524D\u4F7F\u7528",
            desc: TEXT.activeDesc,
            aliases: ["provider", "model", "AI", "\u63D0\u4F9B\u5546", "\u6A21\u578B"],
            control: { type: "dropdown", key: "activeProviderId", options: this.providerOptions() }
          }
        ]
      },
      {
        type: "list",
        heading: "\u5DF2\u914D\u7F6E\u7684\u63D0\u4F9B\u5546",
        emptyState: "\u8FD8\u6CA1\u6709\u63D0\u4F9B\u5546\uFF0C\u70B9\u51FB\u53F3\u4E0A\u89D2\u7684 \uFF0B \u6DFB\u52A0",
        addItem: {
          name: "\u6DFB\u52A0\u63D0\u4F9B\u5546",
          action: () => new PresetPickerModal(this.app, (preset) => void this.addProvider(preset)).open()
        },
        onDelete: (index) => void this.deleteProvider(index),
        items: s.providers.map((p) => ({
          type: "page",
          name: p.name || "\u672A\u547D\u540D\u63D0\u4F9B\u5546",
          desc: KIND_LABELS[p.kind],
          displayValue: () => p.model || "\u672A\u8BBE\u7F6E\u6A21\u578B",
          status: () => !readApiKey(this.app, p) && !isLocalUrl(p.baseUrl) ? "warning" : null,
          items: [
            {
              type: "group",
              items: this.providerRows(p).map((row) => ({
                name: row.name,
                desc: row.desc,
                aliases: row.aliases,
                render: (setting) => row.render(setting)
              }))
            }
          ]
        }))
      },
      {
        type: "group",
        heading: "\u754C\u9762",
        items: [
          {
            name: "\u9762\u677F\u4F4D\u7F6E",
            desc: TEXT.panelDesc,
            aliases: ["panel", "sidebar", "\u4FA7\u8FB9\u680F", "\u5E03\u5C40"],
            control: { type: "dropdown", key: "panelPosition", options: PANEL_OPTIONS }
          }
        ]
      },
      {
        type: "group",
        heading: "Agent \u884C\u4E3A",
        extraButtons: [
          (b) => b.setIcon("rotate-ccw").setTooltip("\u6062\u590D\u9ED8\u8BA4\u7CFB\u7EDF\u63D0\u793A\u8BCD").onClick(async () => {
            s.systemPrompt = DEFAULT_SYSTEM_PROMPT;
            await this.plugin.saveSettings();
            this.rerender();
          })
        ],
        items: [
          {
            name: "\u6743\u9650\u6A21\u5F0F",
            desc: TEXT.confirmDesc,
            aliases: ["confirm", "permission", "auto", "\u786E\u8BA4", "\u6743\u9650", "\u6388\u6743", "\u81EA\u52A8"],
            control: { type: "dropdown", key: "confirmMode", options: CONFIRM_OPTIONS }
          },
          {
            name: "\u5355\u6B21\u6700\u591A\u6B65\u9AA4\u6570",
            desc: TEXT.maxStepsDesc,
            control: {
              type: "number",
              key: "maxSteps",
              min: 1,
              max: 200,
              step: 1,
              defaultValue: DEFAULT_SETTINGS.maxSteps,
              validate: (v) => Number.isInteger(v) && v > 0 ? void 0 : "\u8BF7\u8F93\u5165\u5927\u4E8E 0 \u7684\u6574\u6570"
            }
          },
          {
            name: "\u81EA\u52A8\u538B\u7F29\u4E0A\u4E0B\u6587\u7684\u9608\u503C\uFF08token\uFF09",
            desc: TEXT.contextDesc,
            aliases: ["context", "compact", "token", "rate limit", "\u4E0A\u4E0B\u6587", "\u538B\u7F29", "\u9650\u6D41"],
            control: {
              type: "number",
              key: "contextBudget",
              min: 0,
              step: 1e4,
              defaultValue: DEFAULT_SETTINGS.contextBudget,
              validate: (v) => Number.isInteger(v) && (v === 0 || v >= 1e4) ? void 0 : "\u8BF7\u8F93\u5165 0 \u6216\u4E0D\u5C0F\u4E8E 10000 \u7684\u6574\u6570"
            }
          },
          {
            name: "\u5355\u7BC7\u7B14\u8BB0\u6700\u591A\u8BFB\u53D6\u5B57\u7B26\u6570",
            desc: TEXT.maxReadDesc,
            control: {
              type: "number",
              key: "maxReadChars",
              min: 1e3,
              step: 1e3,
              defaultValue: DEFAULT_SETTINGS.maxReadChars,
              validate: (v) => Number.isInteger(v) && v >= 1e3 ? void 0 : "\u8BF7\u8F93\u5165\u4E0D\u5C0F\u4E8E 1000 \u7684\u6574\u6570"
            }
          },
          {
            name: "\u663E\u793A\u5DE5\u5177\u8C03\u7528\u8BE6\u60C5",
            control: { type: "toggle", key: "showToolDetails" }
          },
          {
            name: "\u5141\u8BB8\u63A7\u5236 Obsidian",
            desc: TEXT.obsidianControlDesc,
            aliases: ["command", "plugin", "settings", "\u547D\u4EE4", "\u63D2\u4EF6", "\u8BBE\u7F6E"],
            control: { type: "toggle", key: "allowObsidianControl" }
          },
          {
            name: "\u5141\u8BB8\u6D3E\u51FA\u5B50\u4EE3\u7406",
            desc: TEXT.subAgentsDesc,
            aliases: ["multi agent", "sub agent", "\u591A agent", "\u5B50 agent", "\u5E76\u884C"],
            control: { type: "toggle", key: "allowSubAgents" }
          },
          {
            name: "\u5141\u8BB8\u63A7\u5236\u672C\u5730\u8F6F\u4EF6",
            desc: TEXT.systemControlDesc,
            aliases: ["shell", "command", "terminal", "app", "\u672C\u5730", "\u547D\u4EE4", "\u7EC8\u7AEF", "\u5E94\u7528"],
            control: { type: "toggle", key: "allowSystemControl" }
          },
          {
            name: "\u7CFB\u7EDF\u63D0\u793A\u8BCD",
            desc: TEXT.promptDesc,
            aliases: ["system prompt", "prompt", "\u63D0\u793A\u8BCD"],
            control: { type: "textarea", key: "systemPrompt", rows: 12 }
          }
        ]
      },
      {
        type: "group",
        heading: "\u6388\u6743\u7684\u64CD\u4F5C",
        items: PERMISSION_KEYS.map((k) => ({
          name: PERMISSION_LABELS[k],
          aliases: ["permission", "\u6388\u6743", "\u6743\u9650"],
          control: { type: "toggle", key: GRANT_PREFIX + k }
        }))
      },
      {
        name: "API key \u7684\u5B58\u50A8\u4F4D\u7F6E",
        desc: this.keyStorageNote(),
        aliases: ["api key", "\u5BC6\u94A5", "\u5B89\u5168"]
      }
    ];
  }
  getControlValue(key) {
    if (key.startsWith(GRANT_PREFIX)) return this.plugin.settings.grantedPermissions.includes(key.slice(GRANT_PREFIX.length));
    return this.plugin.settings[key];
  }
  async setControlValue(key, value) {
    if (key.startsWith(GRANT_PREFIX)) {
      await this.setGranted(key.slice(GRANT_PREFIX.length), value === true);
      return;
    }
    this.plugin.settings[key] = value;
    await this.plugin.saveSettings();
    if (key === "panelPosition") await this.plugin.relocateView();
  }
  async setGranted(key, on) {
    const s = this.plugin.settings;
    s.grantedPermissions = s.grantedPermissions.filter((k) => k !== key);
    if (on) s.grantedPermissions.push(key);
    await this.plugin.saveSettings();
  }
  /**
   * 结构性变化（增删提供商等）后重新渲染。
   * Obsidian 1.13+ 提供 update()（重新读取 getSettingDefinitions 并渲染）；更早的版本没有该方法，退回 display()。
   * 用运行时特性检测而不是直接调用，保证在 minAppVersion（1.7.2）以上的所有版本都能正常工作。
   */
  rerender() {
    const tab = this;
    if (typeof tab.update === "function" && (0, import_obsidian5.requireApiVersion)("1.13.0")) tab.update();
    else tab.display();
  }
  providerOptions() {
    const options = {};
    for (const p of this.plugin.settings.providers) options[p.id] = `${p.name} \xB7 ${p.model || "\u672A\u8BBE\u7F6E\u6A21\u578B"}`;
    return options;
  }
  keyStorageNote() {
    return keyStorageDescription(this.app, this.plugin.manifest.id);
  }
  async addProvider(preset) {
    const s = this.plugin.settings;
    const p = newProviderFromPreset(preset);
    s.providers.push(p);
    if (!s.activeProviderId) s.activeProviderId = p.id;
    await this.plugin.saveSettings();
    this.rerender();
  }
  async deleteProvider(index) {
    const s = this.plugin.settings;
    const [removed] = s.providers.splice(index, 1);
    if (removed) clearApiKey(this.app, removed);
    if (removed && s.activeProviderId === removed.id) s.activeProviderId = s.providers[0]?.id ?? "";
    await this.plugin.saveSettings();
    this.rerender();
  }
  /** 名称/模型改动后，立即刷新旧版设置页里的“当前使用”下拉框（聊天面板由 saveSettings 刷新） */
  refreshActiveSelect() {
    const sel = this.activeSelect;
    if (!sel) return;
    sel.empty();
    for (const [id, label] of Object.entries(this.providerOptions())) sel.createEl("option", { value: id, text: label });
    sel.value = this.plugin.activeProvider()?.id ?? "";
  }
  /** 单个提供商的所有设置行。新旧两套设置页共用这一份定义。 */
  providerRows(p) {
    const save = () => this.plugin.saveSettings();
    let modelInput = null;
    return [
      {
        name: "\u540D\u79F0",
        render: (setting) => {
          setting.addText(
            (t) => t.setValue(p.name).onChange(async (v) => {
              p.name = v;
              await save();
              this.refreshActiveSelect();
            })
          );
        }
      },
      {
        name: "\u63A5\u53E3\u534F\u8BAE",
        desc: TEXT.kindDesc,
        render: (setting) => {
          setting.addDropdown((d) => {
            for (const [k, label] of Object.entries(KIND_LABELS)) d.addOption(k, label);
            d.setValue(p.kind).onChange(async (v) => {
              p.kind = v;
              await save();
              this.rerender();
            });
          });
        }
      },
      {
        name: "Base URL",
        desc: p.kind === "anthropic" ? "\u4F8B\u5982 https://api.anthropic.com" : "\u4F8B\u5982 https://api.openai.com/v1\uFF08\u4E0D\u8981\u5E26 /chat/completions\uFF09",
        aliases: ["endpoint", "url", "\u63A5\u53E3\u5730\u5740"],
        render: (setting) => {
          setting.addText((t) => t.setValue(p.baseUrl).onChange(async (v) => {
            p.baseUrl = v.trim();
            await save();
          }));
        }
      },
      {
        name: "API key",
        aliases: ["key", "token", "\u5BC6\u94A5"],
        render: (setting) => {
          setting.addText((t) => {
            t.inputEl.type = "password";
            t.setValue(readApiKey(this.app, p)).onChange(async (v) => {
              try {
                writeApiKey(this.app, p, v.trim());
              } catch (e) {
                new import_obsidian5.Notice(`API key \u4FDD\u5B58\u5931\u8D25\uFF1A${e.message}`, 8e3);
                return;
              }
              await save();
            });
          });
        }
      },
      {
        name: "\u6A21\u578B",
        desc: TEXT.modelDesc,
        aliases: ["model"],
        render: (setting) => {
          setting.addText((t) => {
            modelInput = t.inputEl;
            t.setValue(p.model).onChange(async (v) => {
              p.model = v.trim();
              await save();
              this.refreshActiveSelect();
            });
          });
          setting.addButton(
            (b) => b.setButtonText("\u5E94\u7528").setCta().onClick(async () => {
              if (modelInput) p.model = modelInput.value.trim();
              this.plugin.settings.activeProviderId = p.id;
              await save();
              new import_obsidian5.Notice(`\u2705 \u5DF2\u5207\u6362\u4E3A ${p.name} \xB7 ${p.model || "\u672A\u8BBE\u7F6E\u6A21\u578B"}`);
              this.rerender();
            })
          );
          setting.addButton(
            (b) => b.setButtonText("\u9009\u62E9\u6A21\u578B").onClick(async () => {
              b.setDisabled(true).setButtonText("\u83B7\u53D6\u4E2D\u2026");
              try {
                const models = await listModels(withApiKey(this.app, p));
                new ModelPickerModal(this.app, models, async (m) => {
                  p.model = m;
                  if (modelInput) modelInput.value = m;
                  await save();
                  this.refreshActiveSelect();
                  new import_obsidian5.Notice(`\u5DF2\u9009\u62E9\u6A21\u578B\uFF1A${m}`);
                }).open();
              } catch (e) {
                new import_obsidian5.Notice(`\u83B7\u53D6\u6A21\u578B\u5931\u8D25\uFF1A${e.message}`, 8e3);
              } finally {
                b.setDisabled(false).setButtonText("\u9009\u62E9\u6A21\u578B");
              }
            })
          );
        }
      },
      {
        name: "\u63A8\u7406\u5F3A\u5EA6",
        desc: TEXT.reasoningDesc,
        aliases: ["reasoning effort", "reasoning"],
        render: (setting) => {
          setting.addDropdown((d) => {
            for (const [k, label] of Object.entries(REASONING_OPTIONS)) d.addOption(k, label);
            d.setValue(p.reasoningEffort ?? "").onChange(async (v) => {
              p.reasoningEffort = v;
              await save();
            });
          });
        }
      },
      {
        name: "\u6E29\u5EA6 / \u6700\u5927\u8F93\u51FA token",
        desc: TEXT.tempDesc,
        aliases: ["temperature", "max tokens"],
        render: (setting) => {
          setting.addText(
            (t) => t.setValue(String(p.temperature)).onChange(async (v) => {
              const n = parseFloat(v);
              if (!isNaN(n)) {
                p.temperature = n;
                await save();
              }
            })
          ).addText(
            (t) => t.setValue(String(p.maxTokens)).onChange(async (v) => {
              const n = parseInt(v);
              if (!isNaN(n)) {
                p.maxTokens = n;
                await save();
              }
            })
          );
        }
      },
      {
        name: "\u6D4B\u8BD5\u8FDE\u63A5",
        desc: "\u53D1\u9001\u4E00\u6761\u7B80\u77ED\u8BF7\u6C42\uFF0C\u68C0\u67E5\u5730\u5740\u3001API key \u548C\u6A21\u578B\u662F\u5426\u53EF\u7528",
        render: (setting) => {
          setting.addButton(
            (b) => b.setButtonText("\u6D4B\u8BD5\u8FDE\u63A5").onClick(async () => {
              b.setDisabled(true).setButtonText("\u6D4B\u8BD5\u4E2D\u2026");
              try {
                const r = await chat(withApiKey(this.app, p), "You are a helpful assistant.", [{ role: "user", content: "Reply with: OK" }], []);
                new import_obsidian5.Notice(`\u2705 ${p.name} \u8FDE\u63A5\u6210\u529F\uFF1A${r.content.slice(0, 60)}`);
              } catch (e) {
                new import_obsidian5.Notice(`\u274C ${p.name} \u8FDE\u63A5\u5931\u8D25\uFF1A${e.message}`, 1e4);
              } finally {
                b.setDisabled(false).setButtonText("\u6D4B\u8BD5\u8FDE\u63A5");
              }
            })
          );
        }
      }
    ];
  }
  // =====================================================================
  // Obsidian < 1.13：传统的命令式设置页（1.13+ 不会调用）
  // =====================================================================
  display() {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();
    new import_obsidian5.Setting(containerEl).setName("\u6A21\u578B\u63D0\u4F9B\u5546").setHeading();
    new import_obsidian5.Setting(containerEl).setName("\u5F53\u524D\u4F7F\u7528").setDesc(TEXT.activeDesc).addDropdown((d) => {
      for (const [id, label] of Object.entries(this.providerOptions())) d.addOption(id, label);
      d.setValue(this.plugin.activeProvider()?.id ?? "");
      this.activeSelect = d.selectEl;
      d.onChange(async (v) => {
        s.activeProviderId = v;
        await this.plugin.saveSettings();
        this.rerender();
      });
    });
    new import_obsidian5.Setting(containerEl).setName("\u6DFB\u52A0\u63D0\u4F9B\u5546").setDesc("\u4ECE\u9884\u8BBE\u521B\u5EFA\uFF0C\u4E4B\u540E\u53EF\u4FEE\u6539\u5730\u5740\u548C\u6A21\u578B").addDropdown((d) => {
      for (const [i, p] of PRESETS.entries()) d.addOption(String(i), p.label);
      d.setValue(String(this.presetIndex));
      d.onChange((v) => this.presetIndex = Number(v));
    }).addButton(
      (b) => b.setButtonText("\u6DFB\u52A0").setCta().onClick(async () => {
        await this.addProvider(PRESETS[this.presetIndex]);
      })
    );
    s.providers.forEach((p, index) => {
      const box = containerEl.createDiv({ cls: "aiac-provider-box" });
      const isActive = this.plugin.activeProvider()?.id === p.id;
      new import_obsidian5.Setting(box).setName(`${p.name}${isActive ? "\uFF08\u5F53\u524D\uFF09" : ""}`).setHeading().addExtraButton(
        (b) => b.setIcon("trash").setTooltip("\u5220\u9664\u8BE5\u63D0\u4F9B\u5546").onClick(async () => {
          await this.deleteProvider(index);
        })
      );
      for (const row of this.providerRows(p)) {
        const setting = new import_obsidian5.Setting(box).setName(row.name);
        if (row.desc) setting.setDesc(row.desc);
        row.render(setting);
      }
    });
    new import_obsidian5.Setting(containerEl).setName("\u754C\u9762").setHeading();
    new import_obsidian5.Setting(containerEl).setName("\u9762\u677F\u4F4D\u7F6E").setDesc(TEXT.panelDesc).addDropdown((d) => {
      for (const [k, label] of Object.entries(PANEL_OPTIONS)) d.addOption(k, label);
      d.setValue(s.panelPosition).onChange(async (v) => {
        await this.setControlValue("panelPosition", v);
      });
    });
    new import_obsidian5.Setting(containerEl).setName("Agent \u884C\u4E3A").setHeading();
    new import_obsidian5.Setting(containerEl).setName("\u6743\u9650\u6A21\u5F0F").setDesc(TEXT.confirmDesc).addDropdown((d) => {
      for (const [k, label] of Object.entries(CONFIRM_OPTIONS)) d.addOption(k, label);
      d.setValue(s.confirmMode).onChange(async (v) => {
        s.confirmMode = v;
        await this.plugin.saveSettings();
      });
    });
    for (const k of PERMISSION_KEYS) {
      new import_obsidian5.Setting(containerEl).setName(`\u6388\u6743\uFF1A${PERMISSION_LABELS[k]}`).setDesc(k === PERMISSION_KEYS[0] ? TEXT.grantDesc : "").addToggle((t) => t.setValue(s.grantedPermissions.includes(k)).onChange((v) => this.setGranted(k, v)));
    }
    new import_obsidian5.Setting(containerEl).setName("\u5355\u6B21\u6700\u591A\u6B65\u9AA4\u6570").setDesc(TEXT.maxStepsDesc).addText(
      (t) => t.setValue(String(s.maxSteps)).onChange(async (v) => {
        const n = parseInt(v);
        if (n > 0) {
          s.maxSteps = n;
          await this.plugin.saveSettings();
        }
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u81EA\u52A8\u538B\u7F29\u4E0A\u4E0B\u6587\u7684\u9608\u503C\uFF08token\uFF09").setDesc(TEXT.contextDesc).addText(
      (t) => t.setValue(String(s.contextBudget)).onChange(async (v) => {
        const n = parseInt(v);
        if (n === 0 || n >= 1e4) {
          s.contextBudget = n;
          await this.plugin.saveSettings();
        }
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u5355\u7BC7\u7B14\u8BB0\u6700\u591A\u8BFB\u53D6\u5B57\u7B26\u6570").setDesc(TEXT.maxReadDesc).addText(
      (t) => t.setValue(String(s.maxReadChars)).onChange(async (v) => {
        const n = parseInt(v);
        if (n > 0) {
          s.maxReadChars = n;
          await this.plugin.saveSettings();
        }
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u663E\u793A\u5DE5\u5177\u8C03\u7528\u8BE6\u60C5").addToggle(
      (t) => t.setValue(s.showToolDetails).onChange(async (v) => {
        s.showToolDetails = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u5141\u8BB8\u63A7\u5236 Obsidian").setDesc(TEXT.obsidianControlDesc).addToggle(
      (t) => t.setValue(s.allowObsidianControl).onChange(async (v) => {
        s.allowObsidianControl = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u5141\u8BB8\u6D3E\u51FA\u5B50\u4EE3\u7406").setDesc(TEXT.subAgentsDesc).addToggle(
      (t) => t.setValue(s.allowSubAgents).onChange(async (v) => {
        s.allowSubAgents = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u5141\u8BB8\u63A7\u5236\u672C\u5730\u8F6F\u4EF6").setDesc(TEXT.systemControlDesc).addToggle(
      (t) => t.setValue(s.allowSystemControl).onChange(async (v) => {
        s.allowSystemControl = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian5.Setting(containerEl).setName("\u7CFB\u7EDF\u63D0\u793A\u8BCD").setDesc(TEXT.promptDesc).addExtraButton(
      (b) => b.setIcon("rotate-ccw").setTooltip("\u6062\u590D\u9ED8\u8BA4").onClick(async () => {
        s.systemPrompt = DEFAULT_SYSTEM_PROMPT;
        await this.plugin.saveSettings();
        this.rerender();
      })
    );
    const ta = containerEl.createEl("textarea", { cls: "aiac-system-prompt" });
    ta.value = s.systemPrompt;
    ta.addEventListener("change", () => {
      s.systemPrompt = ta.value;
      void this.plugin.saveSettings();
    });
    containerEl.createEl("p", { cls: "setting-item-description", text: `\u63D0\u793A\uFF1A${this.keyStorageNote()}` });
  }
};
var PresetPickerModal = class extends import_obsidian5.FuzzySuggestModal {
  constructor(app, onPick) {
    super(app);
    this.onPick = onPick;
    this.setPlaceholder("\u9009\u62E9\u8981\u6DFB\u52A0\u7684\u6A21\u578B\u63D0\u4F9B\u5546");
  }
  getItems() {
    return PRESETS;
  }
  getItemText(p) {
    return p.label;
  }
  onChooseItem(p) {
    this.onPick(p);
  }
};
var NON_CHAT = /(tts|transcribe|whisper|embedding|embed|dall-e|image|moderation|realtime|audio|search-preview|davinci|babbage)/i;
var ModelPickerModal = class extends import_obsidian5.FuzzySuggestModal {
  constructor(app, models, onPick) {
    super(app);
    this.onPick = onPick;
    this.models = [...models].sort((a, b) => {
      const na = NON_CHAT.test(a) ? 1 : 0, nb = NON_CHAT.test(b) ? 1 : 0;
      return na - nb || b.localeCompare(a, void 0, { numeric: true });
    });
    this.setPlaceholder(`\u5171 ${models.length} \u4E2A\u6A21\u578B\uFF0C\u8F93\u5165\u5173\u952E\u8BCD\u641C\u7D22\uFF08\u5982 sol\u30016.1\u3001mini\uFF09`);
  }
  getItems() {
    return this.models;
  }
  getItemText(m) {
    return m;
  }
  onChooseItem(m) {
    void this.onPick(m);
  }
};

// src/tools.ts
var import_obsidian9 = require("obsidian");

// src/attachments.ts
var import_obsidian6 = require("obsidian");
var IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
var TEXT_EXTS = /* @__PURE__ */ new Set([
  "md",
  "markdown",
  "txt",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "yaml",
  "yml",
  "toml",
  "ini",
  "xml",
  "html",
  "htm",
  "css",
  "svg",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "py",
  "java",
  "kt",
  "go",
  "rs",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "rb",
  "php",
  "swift",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "bat",
  "sql",
  "log",
  "tex",
  "bib",
  "org",
  "rst",
  "canvas",
  "env",
  "gitignore"
]);
var MAX_FILE_BYTES = 30 * 1024 * 1024;
var MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;
var MAX_IMAGE_DIM = 2048;
function extOf(name) {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}
function isDocumentExt(ext) {
  return ext === "pdf" || ext === "docx" || ext === "pptx" || ext === "xlsx";
}
function isImageExt(ext) {
  return ext in IMAGE_TYPES;
}
async function parseAttachment(name, bytes) {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error(`${name} \u8D85\u8FC7 ${MAX_FILE_BYTES / 1024 / 1024}MB\uFF0C\u65E0\u6CD5\u6DFB\u52A0`);
  const id = Math.random().toString(36).slice(2, 10);
  const ext = extOf(name);
  const base = { id, name, size: bytes.byteLength };
  if (isImageExt(ext)) return { ...base, kind: "image", image: await prepareImage(bytes, IMAGE_TYPES[ext]) };
  return { ...base, kind: "text", text: await extractText(name, bytes) };
}
async function extractText(name, bytes) {
  const ext = extOf(name);
  switch (ext) {
    case "pdf":
      return pdfText(bytes);
    case "docx":
      return docxText(bytes);
    case "pptx":
      return pptxText(bytes);
    case "xlsx":
      return xlsxText(bytes);
    case "doc":
    case "ppt":
    case "xls":
      throw new Error(`\u4E0D\u652F\u6301\u65E7\u7248 Office \u683C\u5F0F .${ext}\uFF0C\u8BF7\u53E6\u5B58\u4E3A .${ext}x \u540E\u518D\u6DFB\u52A0`);
  }
  if (TEXT_EXTS.has(ext) || looksLikeText(bytes)) return new TextDecoder("utf-8").decode(bytes);
  throw new Error(`\u4E0D\u652F\u6301\u7684\u6587\u4EF6\u7C7B\u578B\uFF1A${name}`);
}
function looksLikeText(bytes) {
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 8192));
  return !head.includes(0);
}
function toBase64(bytes) {
  const u8 = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
  return btoa(s);
}
async function prepareImage(bytes, mediaType) {
  if (mediaType === "image/gif") return { mediaType, data: toBase64(bytes) };
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mediaType }));
  const { width, height } = bitmap;
  if (bytes.byteLength <= MAX_IMAGE_BYTES && Math.max(width, height) <= MAX_IMAGE_DIM) {
    bitmap.close();
    return { mediaType, data: toBase64(bytes) };
  }
  const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(width, height));
  const canvas = createEl("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("\u65E0\u6CD5\u538B\u7F29\u56FE\u7247");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { mediaType: "image/jpeg", data: dataUrl.slice(dataUrl.indexOf(",") + 1) };
}
async function pdfText(bytes) {
  const pdfjs = await (0, import_obsidian6.loadPdfJs)();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  try {
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      const text = items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : "")).join("").replace(/[⺀-⿟]/g, (c) => c.normalize("NFKC")).trim();
      pages.push(`--- \u7B2C ${i} \u9875 ---
${text}`);
    }
    const all = pages.join("\n\n");
    if (!all.replace(/--- 第 \d+ 页 ---/g, "").trim()) return all + "\n\n\uFF08\u8FD9\u4EFD PDF \u6CA1\u6709\u53EF\u63D0\u53D6\u7684\u6587\u5B57\uFF0C\u53EF\u80FD\u662F\u626B\u63CF\u4EF6\uFF1B\u53EF\u4EE5\u628A\u9875\u9762\u622A\u56FE\u4F5C\u4E3A\u56FE\u7247\u6DFB\u52A0\uFF09";
    return all;
  } finally {
    await doc.destroy();
  }
}
async function unzip(bytes, want) {
  const view = new DataView(bytes);
  let eocd = -1;
  for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("\u6587\u4EF6\u5DF2\u635F\u574F\u6216\u4E0D\u662F Office \u6587\u6863");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");
  const out = /* @__PURE__ */ new Map();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 33639248) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(new Uint8Array(bytes, p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = new Uint8Array(bytes, dataStart, compSize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    else continue;
    out.set(name, decoder.decode(data));
  }
  return out;
}
function xml(text) {
  return new DOMParser().parseFromString(text, "application/xml");
}
function paragraphs(doc, ns) {
  const out = [];
  for (const p of Array.from(doc.getElementsByTagName(`${ns}:p`))) {
    let line = "";
    const walk = (el) => {
      for (const c of Array.from(el.children)) {
        if (c.tagName === `${ns}:t`) line += c.textContent ?? "";
        else if (c.tagName === `${ns}:tab`) line += "	";
        else if (c.tagName === `${ns}:br`) line += "\n";
        else if (c.tagName !== `${ns}:p`) walk(c);
      }
    };
    walk(p);
    out.push(line);
  }
  return out;
}
async function docxText(bytes) {
  const files = await unzip(bytes, (n) => n === "word/document.xml");
  const body = files.get("word/document.xml");
  if (!body) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 Word \u6587\u6863");
  return paragraphs(xml(body), "w").join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
var numOf = (name) => Number(name.match(/(\d+)\.xml$/)?.[1] ?? 0);
async function pptxText(bytes) {
  const files = await unzip(bytes, (n) => /^ppt\/(slides|notesSlides)\/\w+?\d+\.xml$/.test(n));
  const slides = [...files.keys()].filter((n) => n.startsWith("ppt/slides/")).sort((a, b) => numOf(a) - numOf(b));
  if (!slides.length) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 PowerPoint \u6587\u6863");
  return slides.map((n) => {
    const i = numOf(n);
    let s = `--- \u5E7B\u706F\u7247 ${i} ---
` + paragraphs(xml(files.get(n) ?? ""), "a").filter((l) => l.trim()).join("\n");
    const notes = files.get(`ppt/notesSlides/notesSlide${i}.xml`);
    if (notes) {
      const lines = paragraphs(xml(notes), "a").filter((l) => l.trim() && !/^\d+$/.test(l.trim()));
      if (lines.length) s += `
\u5907\u6CE8\uFF1A${lines.join("\n")}`;
    }
    return s;
  }).join("\n\n");
}
function colIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
async function xlsxText(bytes) {
  const files = await unzip(bytes, (n) => n === "xl/sharedStrings.xml" || n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const shared = Array.from(xml(files.get("xl/sharedStrings.xml") ?? "<sst/>").getElementsByTagName("si")).map(
    (si) => Array.from(si.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("")
  );
  const rels = /* @__PURE__ */ new Map();
  for (const r of Array.from(xml(files.get("xl/_rels/workbook.xml.rels") ?? "<Relationships/>").getElementsByTagName("Relationship"))) {
    const target = (r.getAttribute("Target") ?? "").replace(/^\/?xl\//, "");
    rels.set(r.getAttribute("Id") ?? "", "xl/" + target);
  }
  const sheets = Array.from(xml(files.get("xl/workbook.xml") ?? "<workbook/>").getElementsByTagName("sheet")).map((s, i) => ({
    name: s.getAttribute("name") ?? `Sheet${i + 1}`,
    path: rels.get(s.getAttribute("r:id") ?? "") ?? `xl/worksheets/sheet${i + 1}.xml`
  }));
  if (!sheets.length) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 Excel \u6587\u6863");
  const out = [];
  for (const sheet of sheets) {
    const doc = xml(files.get(sheet.path) ?? "<worksheet/>");
    const rows = [];
    for (const row of Array.from(doc.getElementsByTagName("row"))) {
      const cells = [];
      for (const c of Array.from(row.getElementsByTagName("c"))) {
        const t = c.getAttribute("t");
        const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
        let value;
        if (t === "s") value = shared[Number(v)] ?? "";
        else if (t === "inlineStr") value = Array.from(c.getElementsByTagName("t")).map((x) => x.textContent ?? "").join("");
        else if (t === "b") value = v === "1" ? "TRUE" : "FALSE";
        else value = v;
        const idx = colIndex(c.getAttribute("r") ?? "");
        while (cells.length < idx) cells.push("");
        cells[idx] = value.replace(/[\t\n]/g, " ");
      }
      if (cells.some((x) => x)) rows.push(cells.join("	"));
    }
    out.push(`--- \u5DE5\u4F5C\u8868\uFF1A${sheet.name} ---
${rows.join("\n") || "\uFF08\u7A7A\uFF09"}`);
  }
  return out.join("\n\n");
}

// src/control.ts
var import_obsidian7 = require("obsidian");
var str = (description) => ({ type: "string", description });
var SECRET_KEY = /(api[-_]?key|apikey|token|secret|password|passwd|credential|cookie|auth|private[-_]?key)/i;
var MASK = "[\u5DF2\u9690\u85CF]";
var COMMON_APP_KEYS = [
  "theme",
  "cssTheme",
  "accentColor",
  "baseFontSize",
  "interfaceFontFamily",
  "textFontFamily",
  "monospaceFontFamily",
  "enabledCssSnippets",
  "translucency",
  "nativeMenus",
  "showViewHeader",
  "showRibbon",
  "showInlineTitle",
  "livePreview",
  "defaultViewMode",
  "readableLineLength",
  "showLineNumber",
  "spellcheck",
  "vimMode",
  "strictLineBreaks",
  "showFrontmatter",
  "foldHeading",
  "foldIndent",
  "autoPairBrackets",
  "autoPairMarkdown",
  "smartIndentList",
  "useTab",
  "tabSize",
  "rightToLeft",
  "newFileLocation",
  "newFileFolderPath",
  "attachmentFolderPath",
  "alwaysUpdateLinks",
  "useMarkdownLinks",
  "newLinkFormat",
  "promptDelete",
  "trashOption",
  "showUnsupportedFiles",
  "userIgnoreFilters"
];
var CONTROL_TOOL_SPECS = [
  {
    name: "list_commands",
    description: "\u5217\u51FA Obsidian \u4E2D\u53EF\u6267\u884C\u7684\u547D\u4EE4\uFF08\u6838\u5FC3\u529F\u80FD\u548C\u63D2\u4EF6\u63D0\u4F9B\u7684\u547D\u4EE4\uFF09\uFF0C\u8FD4\u56DE\u547D\u4EE4 ID \u548C\u540D\u79F0\u3002\u53EF\u7528 query \u6309\u540D\u79F0\u6216 ID \u8FC7\u6EE4\u3002",
    parameters: {
      type: "object",
      properties: { query: str("\u53EF\u9009\uFF1A\u8FC7\u6EE4\u5173\u952E\u8BCD\uFF0C\u591A\u4E2A\u8BCD\u7528\u7A7A\u683C\u5206\u9694\uFF0C\u9700\u5168\u90E8\u547D\u4E2D"), limit: { type: "number", description: "\u6700\u591A\u8FD4\u56DE\u6761\u6570\uFF0C\u9ED8\u8BA4 100" } },
      required: []
    }
  },
  {
    name: "run_command",
    description: "\u6267\u884C\u4E00\u6761 Obsidian \u547D\u4EE4\uFF08\u9700\u7528\u6237\u786E\u8BA4\uFF09\u3002\u5148\u7528 list_commands \u627E\u5230\u51C6\u786E\u7684\u547D\u4EE4 ID\u3002\u7F16\u8F91\u5668\u7C7B\u547D\u4EE4\u4F1A\u4F5C\u7528\u4E8E\u7528\u6237\u6700\u540E\u6253\u5F00\u7684\u7B14\u8BB0\u3002",
    parameters: { type: "object", properties: { id: str("\u547D\u4EE4 ID\uFF0C\u4F8B\u5982 'editor:toggle-bold'") }, required: ["id"] }
  },
  {
    name: "list_plugins",
    description: "\u5217\u51FA\u6240\u6709\u6838\u5FC3\u63D2\u4EF6\u548C\u5DF2\u5B89\u88C5\u7684\u7B2C\u4E09\u65B9\u63D2\u4EF6\uFF0C\u4EE5\u53CA\u5B83\u4EEC\u662F\u5426\u542F\u7528\u3002",
    parameters: { type: "object", properties: {}, required: [] }
  },
  {
    name: "set_plugin_enabled",
    description: "\u542F\u7528\u6216\u505C\u7528\u4E00\u4E2A\u6838\u5FC3\u63D2\u4EF6\u6216\u7B2C\u4E09\u65B9\u63D2\u4EF6\uFF08\u9700\u7528\u6237\u786E\u8BA4\uFF09\u3002\u4E0D\u80FD\u505C\u7528\u672C\u63D2\u4EF6\u81EA\u8EAB\u3002",
    parameters: {
      type: "object",
      properties: { id: str("\u63D2\u4EF6 ID\uFF08\u6765\u81EA list_plugins\uFF09"), enabled: { type: "boolean", description: "true \u542F\u7528\uFF0Cfalse \u505C\u7528" } },
      required: ["id", "enabled"]
    }
  },
  {
    name: "get_settings",
    description: "\u8BFB\u53D6\u8BBE\u7F6E\u3002target \u4E3A 'app' \u65F6\u8FD4\u56DE Obsidian \u5E94\u7528\u8BBE\u7F6E\uFF08\u5916\u89C2\u3001\u7F16\u8F91\u5668\u3001\u6587\u4EF6\u4E0E\u94FE\u63A5\u7B49\uFF09\uFF1B\u4E3A\u63D2\u4EF6 ID \u65F6\u8FD4\u56DE\u8BE5\u6838\u5FC3\u63D2\u4EF6\u6216\u7B2C\u4E09\u65B9\u63D2\u4EF6\u7684\u8BBE\u7F6E\u3002\u7591\u4F3C\u5BC6\u94A5\u7684\u5B57\u6BB5\u4F1A\u663E\u793A\u4E3A [\u5DF2\u9690\u85CF]\u3002",
    parameters: { type: "object", properties: { target: str("'app' \u6216\u63D2\u4EF6 ID") }, required: ["target"] }
  },
  {
    name: "update_settings",
    description: "\u4FEE\u6539\u8BBE\u7F6E\uFF08\u9700\u7528\u6237\u786E\u8BA4\uFF0C\u53EF\u64A4\u9500\uFF09\u3002values \u4E2D\u7684\u6BCF\u4E2A\u9876\u5C42\u952E\u4F1A\u8986\u76D6\u539F\u503C\uFF0C\u672A\u5217\u51FA\u7684\u952E\u4FDD\u6301\u4E0D\u53D8\uFF1B\u503C\u4E3A [\u5DF2\u9690\u85CF] \u7684\u952E\u4FDD\u7559\u539F\u503C\u3002\u4FEE\u6539\u524D\u5148\u7528 get_settings \u8BFB\u53D6\u5F53\u524D\u8BBE\u7F6E\u3002\u7B2C\u4E09\u65B9\u63D2\u4EF6\u7684\u8BBE\u7F6E\u4F1A\u5728\u4FDD\u5B58\u540E\u91CD\u65B0\u52A0\u8F7D\u8BE5\u63D2\u4EF6\u4EE5\u751F\u6548\u3002",
    parameters: {
      type: "object",
      properties: {
        target: str("'app' \u6216\u63D2\u4EF6 ID"),
        values: { type: "object", description: '\u8981\u4FEE\u6539\u7684\u8BBE\u7F6E\u9879\uFF0C\u4F8B\u5982 {"showLineNumber": true}' }
      },
      required: ["target", "values"]
    }
  },
  {
    name: "open_settings",
    description: "\u6253\u5F00 Obsidian \u8BBE\u7F6E\u7A97\u53E3\uFF0C\u53EF\u6307\u5B9A\u6807\u7B7E\u9875\uFF08\u5982 'appearance'\u3001'editor'\u3001'hotkeys'\u3001'community-plugins' \u6216\u63D2\u4EF6 ID\uFF09\u3002",
    parameters: { type: "object", properties: { tab: str("\u53EF\u9009\uFF1A\u8BBE\u7F6E\u6807\u7B7E\u9875 ID") }, required: [] }
  }
];
var CONTROL_TOOL_NAMES = new Set(CONTROL_TOOL_SPECS.map((t) => t.name));
var CONTROL_WRITE_TOOLS = ["run_command", "set_plugin_enabled", "update_settings"];
function maskSecrets(v) {
  if (Array.isArray(v)) return v.map(maskSecrets);
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = SECRET_KEY.test(k) && typeof x === "string" && x ? MASK : maskSecrets(x);
    return out;
  }
  return v;
}
function unmask(next, prev) {
  if (next === MASK) return prev;
  if (next && typeof next === "object" && !Array.isArray(next) && prev && typeof prev === "object" && !Array.isArray(prev)) {
    const out = {};
    for (const [k, x] of Object.entries(next)) out[k] = unmask(x, prev[k]);
    return out;
  }
  return next;
}
var pretty = (v) => JSON.stringify(v, null, 2);
var changedKeys = (before, after) => Object.keys(after).filter((k) => pretty(before[k]) !== pretty(after[k]));
var ObsidianTools = class {
  constructor(app, gate, selfId, getMarkdownView) {
    this.app = app;
    this.gate = gate;
    this.selfId = selfId;
    this.getMarkdownView = getMarkdownView;
  }
  // ---------- 内部对象（运行时检测） ----------
  internals() {
    const a = this.app;
    return a;
  }
  commands() {
    const c = this.internals().commands;
    if (!c || typeof c.executeCommandById !== "function") throw new Error("\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u652F\u6301\u547D\u4EE4\u63A7\u5236");
    return c;
  }
  core() {
    const c = this.internals().internalPlugins;
    if (!c?.plugins) throw new Error("\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u652F\u6301\u6838\u5FC3\u63D2\u4EF6\u63A7\u5236");
    return c;
  }
  community() {
    const c = this.internals().plugins;
    if (!c?.manifests) throw new Error("\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u652F\u6301\u7B2C\u4E09\u65B9\u63D2\u4EF6\u63A7\u5236");
    return c;
  }
  vault() {
    const v = this.app.vault;
    if (typeof v.getConfig !== "function" || typeof v.setConfig !== "function") throw new Error("\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u652F\u6301\u4FEE\u6539\u5E94\u7528\u8BBE\u7F6E");
    return v;
  }
  /** 解析插件 ID：返回核心插件或第三方插件 */
  findPlugin(id) {
    if (!id) throw new Error("\u63D2\u4EF6 ID \u4E0D\u80FD\u4E3A\u7A7A");
    if (id === this.selfId) throw new Error("\u4E0D\u80FD\u901A\u8FC7 Agent \u63A7\u5236\u672C\u63D2\u4EF6\u81EA\u8EAB\uFF0C\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u624B\u52A8\u4FEE\u6539\u3002");
    const corePlugin = this.core().plugins[id];
    if (corePlugin) return { core: true, plugin: corePlugin, name: corePlugin.instance?.name ?? id };
    const m = this.community().manifests[id];
    if (m) return { core: false, name: m.name };
    throw new Error(`\u627E\u4E0D\u5230\u63D2\u4EF6\uFF1A${id}\u3002\u53EF\u5148\u7528 list_plugins \u67E5\u770B\u63D2\u4EF6 ID\u3002`);
  }
  confirm(key, title, desc, before, after, code) {
    return this.gate.confirm(key, title, desc, before, after, { code, okText: code ? "\u5141\u8BB8\u6267\u884C" : "\u5E94\u7528\u4FEE\u6539" });
  }
  // ---------- 执行 ----------
  async run(name, argsJson) {
    let args;
    try {
      const parsed = argsJson ? JSON.parse(argsJson) : {};
      args = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return { output: `\u53C2\u6570\u4E0D\u662F\u5408\u6CD5 JSON\uFF1A${argsJson.slice(0, 200)}`, isError: true };
    }
    const text = (k) => {
      const v = args[k];
      return typeof v === "string" ? v.trim() : "";
    };
    try {
      switch (name) {
        case "list_commands":
          return this.listCommands(text("query"), Number(args.limit) || 100);
        case "run_command":
          return await this.runCommand(text("id"));
        case "list_plugins":
          return this.listPlugins();
        case "set_plugin_enabled":
          return await this.setPluginEnabled(text("id"), args.enabled === true);
        case "get_settings":
          return await this.getSettings(text("target"));
        case "update_settings": {
          const values = args.values;
          if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("values \u5FC5\u987B\u662F\u5BF9\u8C61");
          return await this.updateSettings(text("target"), values);
        }
        case "open_settings":
          return this.openSettings(text("tab"));
        default:
          return { output: `\u672A\u77E5\u5DE5\u5177\uFF1A${name}`, isError: true };
      }
    } catch (e) {
      return { output: `\u9519\u8BEF\uFF1A${e.message}`, isError: true };
    }
  }
  listCommands(query, limit) {
    const api = this.commands();
    const all = Object.values(api.commands).sort((a, b) => a.id.localeCompare(b.id));
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = all.filter((c) => terms.every((t) => `${c.id} ${c.name}`.toLowerCase().includes(t)));
    if (!hits.length) return { output: query ? `\u6CA1\u6709\u540D\u79F0\u6216 ID \u5305\u542B\u201C${query}\u201D\u7684\u547D\u4EE4\u3002` : "\u6CA1\u6709\u53EF\u7528\u7684\u547D\u4EE4\u3002" };
    const lines = hits.slice(0, limit).map((c) => `- ${c.id} \xB7 ${c.name}`);
    return { output: lines.join("\n") + (hits.length > limit ? `
\u2026\u5171 ${hits.length} \u6761\uFF0C\u5DF2\u663E\u793A\u524D ${limit} \u6761\uFF0C\u53EF\u7528 query \u7F29\u5C0F\u8303\u56F4` : "") };
  }
  async runCommand(id) {
    const api = this.commands();
    const cmd = api.commands[id];
    if (!cmd) throw new Error(`\u627E\u4E0D\u5230\u547D\u4EE4\uFF1A${id}\u3002\u53EF\u5148\u7528 list_commands \u67E5\u627E\u3002`);
    if (id.startsWith(this.selfId + ":")) throw new Error("\u4E0D\u80FD\u901A\u8FC7 Agent \u6267\u884C\u672C\u63D2\u4EF6\u81EA\u8EAB\u7684\u547D\u4EE4\u3002");
    if (!await this.confirm("obsidian-command", "\u6267\u884C Obsidian \u547D\u4EE4", `Agent \u60F3\u8981\u6267\u884C\u547D\u4EE4\u300C${cmd.name}\u300D`, null, null, id)) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u6267\u884C\u8BE5\u547D\u4EE4\u3002" };
    }
    if (cmd.editorCallback || cmd.editorCheckCallback) {
      const fallback = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view).find((v) => v instanceof import_obsidian7.MarkdownView);
      const view = this.getMarkdownView() ?? (fallback instanceof import_obsidian7.MarkdownView ? fallback : null);
      if (!view) throw new Error("\u8FD9\u662F\u7F16\u8F91\u5668\u547D\u4EE4\uFF0C\u4F46\u7528\u6237\u5F53\u524D\u6CA1\u6709\u6253\u5F00\u4EFB\u4F55\u7B14\u8BB0\u3002");
      this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
    }
    const ok = api.executeCommandById(id);
    return ok ? { output: `\u5DF2\u6267\u884C\u547D\u4EE4\u300C${cmd.name}\u300D\u3002` } : { output: `\u547D\u4EE4\u300C${cmd.name}\u300D\u5F53\u524D\u4E0D\u53EF\u7528\uFF08\u53EF\u80FD\u9700\u8981\u5148\u6253\u5F00\u7B14\u8BB0\u6216\u6EE1\u8DB3\u5176\u4ED6\u6761\u4EF6\uFF09\u3002`, isError: true };
  }
  listPlugins() {
    const core = Object.entries(this.core().plugins).map(([id, p]) => `- ${id} \xB7 ${p.instance?.name ?? id} \xB7 ${p.enabled ? "\u5DF2\u542F\u7528" : "\u672A\u542F\u7528"}`).sort();
    const cp = this.community();
    const community = Object.values(cp.manifests).filter((m) => m.id !== this.selfId).map((m) => `- ${m.id} \xB7 ${m.name}${m.version ? " v" + m.version : ""} \xB7 ${cp.enabledPlugins.has(m.id) ? "\u5DF2\u542F\u7528" : "\u672A\u542F\u7528"}`).sort();
    return { output: `\u6838\u5FC3\u63D2\u4EF6\uFF1A
${core.join("\n")}

\u7B2C\u4E09\u65B9\u63D2\u4EF6\uFF1A
${community.join("\n") || "\uFF08\u65E0\uFF09"}` };
  }
  async setPluginEnabled(id, enabled) {
    const found = this.findPlugin(id);
    const before = found.core ? found.plugin.enabled : this.community().enabledPlugins.has(id);
    if (before === enabled) return { output: `\u63D2\u4EF6\u300C${found.name}\u300D\u5DF2\u7ECF\u662F${enabled ? "\u542F\u7528" : "\u505C\u7528"}\u72B6\u6001\u3002` };
    const kind = found.core ? "\u6838\u5FC3\u63D2\u4EF6" : "\u7B2C\u4E09\u65B9\u63D2\u4EF6";
    if (!await this.confirm("obsidian-plugin", `${enabled ? "\u542F\u7528" : "\u505C\u7528"}\u63D2\u4EF6`, `Agent \u60F3\u8981${enabled ? "\u542F\u7528" : "\u505C\u7528"}${kind}\u300C${found.name}\u300D\uFF08${id}\uFF09`, null, null)) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u8FD9\u6B21\u64CD\u4F5C\u3002" };
    }
    await this.applyPluginEnabled(id, found.core, enabled);
    return {
      output: `\u5DF2${enabled ? "\u542F\u7528" : "\u505C\u7528"}${kind}\u300C${found.name}\u300D\u3002`,
      change: this.record(`${enabled ? "\u542F\u7528" : "\u505C\u7528"}\u63D2\u4EF6 ${found.name}`, { type: "plugin-enabled", id, core: found.core, before })
    };
  }
  async applyPluginEnabled(id, core, enabled) {
    if (core) {
      const api = this.core();
      const p = api.plugins[id];
      if (enabled) await p.enable(true);
      else p.disable(true);
      await api.saveConfig?.();
    } else {
      const cp = this.community();
      if (enabled) {
        if (!await cp.enablePluginAndSave(id)) throw new Error("\u63D2\u4EF6\u542F\u7528\u5931\u8D25\uFF0C\u53EF\u80FD\u4E0E\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u517C\u5BB9");
      } else await cp.disablePluginAndSave(id);
    }
  }
  // ---------- 设置 ----------
  appConfig() {
    const v = this.vault();
    const out = {};
    for (const k of COMMON_APP_KEYS) {
      const x = v.getConfig(k);
      if (x !== void 0) out[k] = x;
    }
    for (const [k, x] of Object.entries(v.config ?? {})) if (!(k in out)) out[k] = x;
    return out;
  }
  /** 读取插件设置：核心插件读 .obsidian/<id>.json，第三方插件读 data.json */
  async pluginData(id) {
    const found = this.findPlugin(id);
    if (found.core) {
      const data2 = await found.plugin.loadData() ?? found.plugin.instance?.options ?? null;
      return { core: true, name: found.name, data: data2 };
    }
    const loaded = this.community().plugins[id];
    let data = null;
    if (loaded) data = await loaded.loadData();
    else {
      const path = `${this.app.vault.configDir}/plugins/${id}/data.json`;
      if (await this.app.vault.adapter.exists(path)) data = JSON.parse(await this.app.vault.adapter.read(path));
    }
    if (data !== null && (typeof data !== "object" || Array.isArray(data))) throw new Error("\u8BE5\u63D2\u4EF6\u7684\u8BBE\u7F6E\u4E0D\u662F\u5BF9\u8C61\u683C\u5F0F\uFF0C\u65E0\u6CD5\u4FEE\u6539");
    return { core: false, name: found.name, data };
  }
  async getSettings(target) {
    if (!target) throw new Error("target \u4E0D\u80FD\u4E3A\u7A7A\uFF08'app' \u6216\u63D2\u4EF6 ID\uFF09");
    if (target === "app") return { output: `Obsidian \u5E94\u7528\u8BBE\u7F6E\uFF1A
${pretty(this.appConfig())}` };
    const { name, data } = await this.pluginData(target);
    if (data === null) return { output: `\u63D2\u4EF6\u300C${name}\u300D\u8FD8\u6CA1\u6709\u4FDD\u5B58\u8FC7\u4EFB\u4F55\u8BBE\u7F6E\u3002` };
    return { output: `\u63D2\u4EF6\u300C${name}\u300D\u7684\u8BBE\u7F6E\uFF1A
${pretty(maskSecrets(data))}` };
  }
  async updateSettings(target, values) {
    if (!target) throw new Error("target \u4E0D\u80FD\u4E3A\u7A7A\uFF08'app' \u6216\u63D2\u4EF6 ID\uFF09");
    if (!Object.keys(values).length) throw new Error("values \u4E0D\u80FD\u4E3A\u7A7A");
    if (target === "app") {
      const v = this.vault();
      const before2 = {};
      for (const k of Object.keys(values)) before2[k] = v.getConfig(k);
      const after2 = unmask(values, before2);
      if (pretty(before2) === pretty(after2)) return { output: "\u8BBE\u7F6E\u6CA1\u6709\u53D8\u5316\u3002" };
      if (!await this.confirm("obsidian-settings", "\u4FEE\u6539 Obsidian \u8BBE\u7F6E", "\u4EE5\u4E0B\u662F Agent \u8BA1\u5212\u4FEE\u6539\u7684\u5E94\u7528\u8BBE\u7F6E\uFF1A", pretty(maskSecrets(before2)), pretty(maskSecrets(after2)))) {
        return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u8FD9\u6B21\u4FEE\u6539\u3002" };
      }
      for (const [k, x] of Object.entries(after2)) v.setConfig(k, x);
      return { output: `\u5DF2\u4FEE\u6539\u5E94\u7528\u8BBE\u7F6E\uFF1A${changedKeys(before2, after2).join("\u3001")}\u3002`, change: this.record("\u4FEE\u6539\u5E94\u7528\u8BBE\u7F6E", { type: "app-config", before: before2 }) };
    }
    const { core, name, data } = await this.pluginData(target);
    const before = data ?? {};
    const after = { ...before, ...unmask(values, before) };
    if (pretty(before) === pretty(after)) return { output: "\u8BBE\u7F6E\u6CA1\u6709\u53D8\u5316\u3002" };
    if (!await this.confirm("obsidian-settings", `\u4FEE\u6539\u63D2\u4EF6\u300C${name}\u300D\u7684\u8BBE\u7F6E`, "\u4EE5\u4E0B\u662F Agent \u8BA1\u5212\u8FDB\u884C\u7684\u4FEE\u6539\uFF1A", pretty(maskSecrets(before)), pretty(maskSecrets(after)))) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u8FD9\u6B21\u4FEE\u6539\u3002" };
    }
    await this.writePluginData(target, core, after);
    return {
      output: `\u5DF2\u4FEE\u6539\u63D2\u4EF6\u300C${name}\u300D\u7684\u8BBE\u7F6E\uFF1A${changedKeys(before, after).join("\u3001")}\u3002`,
      change: this.record(`\u4FEE\u6539\u63D2\u4EF6 ${name} \u7684\u8BBE\u7F6E`, { type: "plugin-data", id: target, core, before: data })
    };
  }
  async writePluginData(id, core, data) {
    if (core) {
      const p = this.core().plugins[id];
      const next = data ?? {};
      await p.saveData(next);
      if (p.instance) p.instance.options = { ...next };
      return;
    }
    const cp = this.community();
    const loaded = cp.plugins[id];
    if (loaded) {
      await loaded.saveData(data ?? {});
      await cp.disablePlugin(id);
      await cp.enablePlugin(id);
    } else {
      const path = `${this.app.vault.configDir}/plugins/${id}/data.json`;
      await this.app.vault.adapter.write(path, pretty(data ?? {}));
    }
  }
  openSettings(tab) {
    const s = this.internals().setting;
    if (!s) throw new Error("\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u652F\u6301\u6253\u5F00\u8BBE\u7F6E");
    s.open();
    if (tab) {
      const ids = [...s.settingTabs ?? [], ...s.pluginTabs ?? []].map((t) => t.id);
      if (!ids.includes(tab)) return { output: `\u5DF2\u6253\u5F00\u8BBE\u7F6E\uFF0C\u4F46\u6CA1\u6709 ID \u4E3A\u201C${tab}\u201D\u7684\u6807\u7B7E\u9875\u3002\u53EF\u7528\u7684\u6709\uFF1A${ids.join("\u3001")}`, isError: true };
      s.openTabById(tab);
    }
    return { output: tab ? `\u5DF2\u6253\u5F00\u8BBE\u7F6E\u7684\u300C${tab}\u300D\u9875\u3002` : "\u5DF2\u6253\u5F00\u8BBE\u7F6E\u3002" };
  }
  // ---------- 撤销 ----------
  record(label, control) {
    return { kind: "control", path: label, before: null, after: null, control };
  }
  async undo(u) {
    switch (u.type) {
      case "app-config": {
        const v = this.vault();
        for (const [k, x] of Object.entries(u.before)) v.setConfig(k, x);
        return "\u5DF2\u6062\u590D\u4FEE\u6539\u524D\u7684\u5E94\u7528\u8BBE\u7F6E";
      }
      case "plugin-data":
        await this.writePluginData(u.id, u.core, u.before);
        return "\u5DF2\u6062\u590D\u63D2\u4EF6\u4FEE\u6539\u524D\u7684\u8BBE\u7F6E";
      case "plugin-enabled":
        await this.applyPluginEnabled(u.id, u.core, u.before);
        return u.before ? "\u5DF2\u91CD\u65B0\u542F\u7528\u63D2\u4EF6" : "\u5DF2\u91CD\u65B0\u505C\u7528\u63D2\u4EF6";
    }
  }
};

// src/system.ts
var import_obsidian8 = require("obsidian");
function nodeRequire(id) {
  const req = window.require;
  if (!import_obsidian8.Platform.isDesktopApp || typeof req !== "function") throw new Error("\u672C\u5730\u63A7\u5236\u4EC5\u5728\u684C\u9762\u7248 Obsidian \u4E2D\u53EF\u7528");
  return req(id);
}
function env(name) {
  return nodeRequire("process").env[name];
}
function nodeProcess() {
  return nodeRequire("process");
}
var str2 = (description) => ({ type: "string", description });
var MAX_OUTPUT = 2e4;
var SYSTEM_TOOL_SPECS = [
  {
    name: "get_system_info",
    description: "\u83B7\u53D6\u672C\u673A\u64CD\u4F5C\u7CFB\u7EDF\u3001CPU \u67B6\u6784\u3001\u9ED8\u8BA4 shell \u548C\u4ED3\u5E93\u5728\u78C1\u76D8\u4E0A\u7684\u7EDD\u5BF9\u8DEF\u5F84\u3002\u6267\u884C\u672C\u5730\u547D\u4EE4\u524D\u5148\u8C03\u7528\u5B83\uFF0C\u4EE5\u9009\u62E9\u6B63\u786E\u7684\u547D\u4EE4\u8BED\u6CD5\u3002",
    parameters: { type: "object", properties: {}, required: [] }
  },
  {
    name: "open_app",
    description: "\u542F\u52A8\u672C\u5730\u5E94\u7528\u7A0B\u5E8F\uFF0C\u53EF\u9009\u5730\u8BA9\u5B83\u6253\u5F00\u4E00\u4E2A\u6587\u4EF6\u6216\u7F51\u5740\u3002macOS \u4E0A app \u4E3A\u5E94\u7528\u540D\uFF08\u5982 'Safari'\u3001'Visual Studio Code'\uFF09\uFF1BWindows \u4E0A\u4E3A\u53EF\u6267\u884C\u6587\u4EF6\u540D\u6216\u5B8C\u6574\u8DEF\u5F84\uFF08\u5982 'notepad'\u3001'C:\\\\Program Files\\\\...\\\\app.exe'\uFF09\uFF1BLinux \u4E0A\u4E3A\u547D\u4EE4\u540D\uFF08\u5982 'firefox'\uFF09\u3002",
    parameters: {
      type: "object",
      properties: {
        app: str2("\u5E94\u7528\u540D\u6216\u53EF\u6267\u884C\u6587\u4EF6\u8DEF\u5F84"),
        target: str2("\u53EF\u9009\uFF1A\u8981\u7528\u8BE5\u5E94\u7528\u6253\u5F00\u7684\u6587\u4EF6\u8DEF\u5F84\uFF08\u4ED3\u5E93\u5185\u76F8\u5BF9\u8DEF\u5F84\u6216\u7EDD\u5BF9\u8DEF\u5F84\uFF09\u6216\u7F51\u5740")
      },
      required: ["app"]
    }
  },
  {
    name: "open_with_default_app",
    description: "\u7528\u7CFB\u7EDF\u9ED8\u8BA4\u7A0B\u5E8F\u6253\u5F00\u6587\u4EF6\u3001\u6587\u4EF6\u5939\u6216\u7F51\u5740\uFF08\u5982\u7528\u9ED8\u8BA4\u6D4F\u89C8\u5668\u6253\u5F00\u94FE\u63A5\u3001\u7528 Finder/\u8D44\u6E90\u7BA1\u7406\u5668\u6253\u5F00\u6587\u4EF6\u5939\uFF09\u3002\u8DEF\u5F84\u53EF\u4EE5\u662F\u4ED3\u5E93\u5185\u76F8\u5BF9\u8DEF\u5F84\u6216\u7EDD\u5BF9\u8DEF\u5F84\u3002",
    parameters: { type: "object", properties: { target: str2("\u6587\u4EF6/\u6587\u4EF6\u5939\u8DEF\u5F84\u6216\u7F51\u5740\uFF08http\u3001https\u3001mailto \u7B49\uFF09") }, required: ["target"] }
  },
  {
    name: "run_shell_command",
    description: "\u5728\u672C\u673A\u6267\u884C\u4E00\u6761 shell \u547D\u4EE4\u5E76\u8FD4\u56DE\u8F93\u51FA\uFF08stdout\u3001stderr\u3001\u9000\u51FA\u7801\uFF09\u3002macOS/Linux \u4F7F\u7528\u7528\u6237\u7684\u9ED8\u8BA4 shell\uFF0CWindows \u4F7F\u7528 cmd.exe\u3002\u9ED8\u8BA4\u5DE5\u4F5C\u76EE\u5F55\u4E3A\u4ED3\u5E93\u6839\u76EE\u5F55\u3002macOS \u4E0A\u53EF\u4EE5\u7528 osascript \u6267\u884C AppleScript \u63A7\u5236\u5176\u4ED6\u5E94\u7528\u3002\u4E0D\u8981\u6267\u884C\u4EA4\u4E92\u5F0F\u547D\u4EE4\uFF08\u4F1A\u7B49\u5F85\u8F93\u5165\u76F4\u5230\u8D85\u65F6\uFF09\u3002",
    parameters: {
      type: "object",
      properties: {
        command: str2("\u8981\u6267\u884C\u7684\u547D\u4EE4"),
        cwd: str2("\u53EF\u9009\uFF1A\u5DE5\u4F5C\u76EE\u5F55\uFF08\u4ED3\u5E93\u5185\u76F8\u5BF9\u8DEF\u5F84\u6216\u7EDD\u5BF9\u8DEF\u5F84\uFF09\uFF0C\u9ED8\u8BA4\u4ED3\u5E93\u6839\u76EE\u5F55"),
        timeout_seconds: { type: "number", description: "\u8D85\u65F6\u65F6\u95F4\uFF08\u79D2\uFF09\uFF0C\u9ED8\u8BA4 60\uFF0C\u6700\u5927 600" }
      },
      required: ["command"]
    }
  }
];
var SYSTEM_TOOL_NAMES = new Set(SYSTEM_TOOL_SPECS.map((t) => t.name));
function systemControlSupported() {
  return import_obsidian8.Platform.isDesktopApp;
}
var SystemTools = class {
  constructor(app, gate) {
    this.app = app;
    this.gate = gate;
  }
  // Node / Electron 模块只在桌面端按需加载，避免移动端加载插件时报错
  cp() {
    return nodeRequire("child_process");
  }
  shell() {
    return nodeRequire("electron").shell;
  }
  vaultPath() {
    const adapter = this.app.vault.adapter;
    if (adapter instanceof import_obsidian8.FileSystemAdapter) return adapter.getBasePath();
    throw new Error("\u65E0\u6CD5\u83B7\u53D6\u4ED3\u5E93\u5728\u78C1\u76D8\u4E0A\u7684\u8DEF\u5F84");
  }
  /** 把仓库相对路径转换成绝对路径；绝对路径、~ 开头的路径和网址原样返回 */
  resolve(p) {
    const s = p.trim();
    if (!s || this.isUrl(s)) return s;
    if (s.startsWith("/") || /^[a-z]:[\\/]/i.test(s) || s.startsWith("\\\\")) return s;
    if (s === "~" || s.startsWith("~/")) return (env("HOME") ?? "") + s.slice(1);
    const sep = import_obsidian8.Platform.isWin ? "\\" : "/";
    return this.vaultPath() + sep + s.replace(/[\\/]/g, sep);
  }
  isUrl(s) {
    return /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s);
  }
  confirm(key, title, desc, detail) {
    return this.gate.confirm(key, title, desc, null, null, { code: detail, okText: "\u5141\u8BB8\u6267\u884C" });
  }
  async run(name, argsJson) {
    if (!systemControlSupported()) return { output: "\u672C\u5730\u63A7\u5236\u4EC5\u5728\u684C\u9762\u7248 Obsidian \u4E2D\u53EF\u7528\u3002", isError: true };
    let args;
    try {
      const parsed = argsJson ? JSON.parse(argsJson) : {};
      args = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return { output: `\u53C2\u6570\u4E0D\u662F\u5408\u6CD5 JSON\uFF1A${argsJson.slice(0, 200)}`, isError: true };
    }
    const text = (k) => {
      const v = args[k];
      return typeof v === "string" ? v : "";
    };
    try {
      switch (name) {
        case "get_system_info":
          return this.systemInfo();
        case "open_app":
          return await this.openApp(text("app"), text("target"));
        case "open_with_default_app":
          return await this.openDefault(text("target"));
        case "run_shell_command":
          return await this.runCommand(text("command"), text("cwd"), Number(args.timeout_seconds) || 60);
        default:
          return { output: `\u672A\u77E5\u5DE5\u5177\uFF1A${name}`, isError: true };
      }
    } catch (e) {
      return { output: `\u9519\u8BEF\uFF1A${e.message}`, isError: true };
    }
  }
  systemInfo() {
    const os = import_obsidian8.Platform.isMacOS ? "macOS" : import_obsidian8.Platform.isWin ? "Windows" : import_obsidian8.Platform.isLinux ? "Linux" : "\u672A\u77E5";
    const shell = import_obsidian8.Platform.isWin ? env("ComSpec") ?? "cmd.exe" : env("SHELL") ?? "/bin/sh";
    return {
      output: [
        `\u64CD\u4F5C\u7CFB\u7EDF\uFF1A${os}\uFF08${nodeProcess().platform} ${nodeProcess().arch}\uFF09`,
        `\u9ED8\u8BA4 shell\uFF1A${shell}`,
        `\u4ED3\u5E93\u8DEF\u5F84\uFF1A${this.vaultPath()}`,
        `\u7528\u6237\u4E3B\u76EE\u5F55\uFF1A${env("HOME") ?? env("USERPROFILE") ?? "?"}`
      ].join("\n")
    };
  }
  async openApp(app, target) {
    if (!app.trim()) throw new Error("app \u4E0D\u80FD\u4E3A\u7A7A");
    const t = target.trim() ? this.isUrl(target.trim()) ? target.trim() : this.resolve(target) : "";
    let file, argv;
    if (import_obsidian8.Platform.isMacOS) {
      file = "open";
      argv = ["-a", app, ...t ? [t] : []];
    } else if (import_obsidian8.Platform.isWin) {
      file = "cmd.exe";
      argv = ["/c", "start", '""', ...[app, ...t ? [t] : []].map((a) => /\s/.test(a) ? `"${a}"` : a)];
    } else {
      file = app;
      argv = t ? [t] : [];
    }
    const display = [file, ...argv].map((a) => /\s/.test(a) ? JSON.stringify(a) : a).join(" ");
    if (!await this.confirm("system-open", "\u542F\u52A8\u672C\u5730\u5E94\u7528", `Agent \u60F3\u8981\u542F\u52A8\u300C${app}\u300D${t ? "\u5E76\u6253\u5F00\uFF1A" + t : ""}`, display)) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u542F\u52A8\u8BE5\u5E94\u7528\u3002" };
    }
    await new Promise((resolve, reject) => {
      const child = this.cp().spawn(file, argv, { detached: true, stdio: "ignore", windowsVerbatimArguments: import_obsidian8.Platform.isWin });
      child.once("error", reject);
      child.once("exit", (code) => code ? reject(new Error(`\u542F\u52A8\u5931\u8D25\uFF08\u9000\u51FA\u7801 ${code}\uFF09\uFF0C\u8BF7\u68C0\u67E5\u5E94\u7528\u540D\u662F\u5426\u6B63\u786E`)) : resolve());
      window.setTimeout(resolve, 1500);
      child.unref();
    });
    return { output: `\u5DF2\u542F\u52A8 ${app}${t ? `\uFF0C\u6253\u5F00 ${t}` : ""}\u3002` };
  }
  async openDefault(target) {
    const raw = target.trim();
    if (!raw) throw new Error("target \u4E0D\u80FD\u4E3A\u7A7A");
    const url = this.isUrl(raw);
    const t = url ? raw : this.resolve(raw);
    if (!await this.confirm("system-open", "\u7528\u9ED8\u8BA4\u7A0B\u5E8F\u6253\u5F00", url ? "Agent \u60F3\u8981\u6253\u5F00\u7F51\u5740\uFF1A" : "Agent \u60F3\u8981\u7528\u7CFB\u7EDF\u9ED8\u8BA4\u7A0B\u5E8F\u6253\u5F00\uFF1A", t)) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u6253\u5F00\u3002" };
    }
    if (url) await this.shell().openExternal(t);
    else {
      const err = await this.shell().openPath(t);
      if (err) throw new Error(err);
    }
    return { output: `\u5DF2\u6253\u5F00 ${t}` };
  }
  async runCommand(command, cwd, timeoutSec) {
    if (!command.trim()) throw new Error("command \u4E0D\u80FD\u4E3A\u7A7A");
    const dir = cwd.trim() ? this.resolve(cwd) : this.vaultPath();
    const timeout = Math.min(Math.max(timeoutSec, 1), 600) * 1e3;
    if (!await this.confirm("system-shell", "\u6267\u884C\u672C\u5730\u547D\u4EE4", `\u5DE5\u4F5C\u76EE\u5F55\uFF1A${dir}`, command)) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u6267\u884C\u8BE5\u547D\u4EE4\u3002" };
    }
    const shell = import_obsidian8.Platform.isWin ? void 0 : env("SHELL") ?? "/bin/sh";
    const { stdout, stderr, code, killed } = await new Promise((resolve) => {
      this.cp().exec(command, { cwd: dir, timeout, shell, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, so, se) => {
        const e = err;
        resolve({
          stdout: String(so),
          stderr: String(se) || (e && typeof e.code !== "number" ? e.message : ""),
          code: e ? typeof e.code === "number" ? e.code : -1 : 0,
          killed: !!e?.killed
        });
      });
    });
    const clip2 = (s) => s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + `
\u2026[\u8F93\u51FA\u8FC7\u957F\uFF0C\u5DF2\u622A\u65AD\uFF0C\u5171 ${s.length} \u5B57\u7B26]` : s;
    let out = killed ? `\u547D\u4EE4\u8D85\u65F6\uFF08${timeout / 1e3} \u79D2\uFF09\u88AB\u7EC8\u6B62\u3002
` : `\u9000\u51FA\u7801\uFF1A${code}
`;
    if (stdout.trim()) out += `
<stdout>
${clip2(stdout)}
</stdout>`;
    if (stderr.trim()) out += `
<stderr>
${clip2(stderr)}
</stderr>`;
    if (!stdout.trim() && !stderr.trim()) out += "\uFF08\u6CA1\u6709\u8F93\u51FA\uFF09";
    return { output: out, isError: killed || code !== 0 };
  }
};

// src/tools.ts
var str3 = (description) => ({ type: "string", description });
var TOOL_SPECS = [
  {
    name: "get_current_note",
    description: "\u83B7\u53D6\u7528\u6237\u5F53\u524D\u6253\u5F00\u7684\u7B14\u8BB0\u7684\u8DEF\u5F84\u3001\u5B8C\u6574\u5185\u5BB9\uFF0C\u4EE5\u53CA\u7528\u6237\u5728\u7F16\u8F91\u5668\u91CC\u9009\u4E2D\u7684\u6587\u672C\u3002",
    parameters: { type: "object", properties: {}, required: [] }
  },
  {
    name: "read_note",
    description: "\u8BFB\u53D6\u6307\u5B9A\u8DEF\u5F84\u7684\u7B14\u8BB0\u5168\u6587\u3002\u8DEF\u5F84\u76F8\u5BF9\u4E8E\u4ED3\u5E93\u6839\u76EE\u5F55\uFF0C\u4F8B\u5982 'Projects/\u8BA1\u5212.md'\u3002\u53EF\u7701\u7565 .md \u540E\u7F00\uFF0C\u4E5F\u53EF\u53EA\u7ED9\u6587\u4EF6\u540D\u3002\u4E5F\u53EF\u4EE5\u8BFB\u53D6\u4ED3\u5E93\u91CC\u7684 PDF\u3001Word\uFF08.docx\uFF09\u3001PowerPoint\uFF08.pptx\uFF09\u3001Excel\uFF08.xlsx\uFF09\u548C\u5176\u4ED6\u6587\u672C\u6587\u4EF6\uFF08\u63D0\u53D6\u4E3A\u7EAF\u6587\u672C\uFF09\u3002",
    parameters: { type: "object", properties: { path: str3("\u7B14\u8BB0\u8DEF\u5F84") }, required: ["path"] }
  },
  {
    name: "list_files",
    description: "\u5217\u51FA\u67D0\u4E2A\u6587\u4EF6\u5939\u4E0B\u7684\u6587\u4EF6\u548C\u5B50\u6587\u4EF6\u5939\u3002folder \u4E3A\u7A7A\u8868\u793A\u4ED3\u5E93\u6839\u76EE\u5F55\u3002",
    parameters: {
      type: "object",
      properties: {
        folder: str3("\u6587\u4EF6\u5939\u8DEF\u5F84\uFF0C\u7559\u7A7A\u4E3A\u6839\u76EE\u5F55"),
        recursive: { type: "boolean", description: "\u662F\u5426\u9012\u5F52\u5217\u51FA\u5B50\u6587\u4EF6\u5939\uFF0C\u9ED8\u8BA4 false" }
      },
      required: []
    }
  },
  {
    name: "search_notes",
    description: "\u5728\u6240\u6709 Markdown \u7B14\u8BB0\u7684\u6587\u4EF6\u540D\u548C\u6B63\u6587\u4E2D\u641C\u7D22\u5173\u952E\u8BCD\uFF08\u4E0D\u533A\u5206\u5927\u5C0F\u5199\uFF09\uFF0C\u8FD4\u56DE\u5339\u914D\u7684\u8DEF\u5F84\u548C\u7247\u6BB5\u3002\u591A\u4E2A\u5173\u952E\u8BCD\u7528\u7A7A\u683C\u5206\u9694\uFF0C\u9700\u5168\u90E8\u547D\u4E2D\u3002",
    parameters: {
      type: "object",
      properties: { query: str3("\u641C\u7D22\u5173\u952E\u8BCD"), limit: { type: "number", description: "\u6700\u591A\u8FD4\u56DE\u6761\u6570\uFF0C\u9ED8\u8BA4 20" } },
      required: ["query"]
    }
  },
  {
    name: "edit_note",
    description: "\u5BF9\u7B14\u8BB0\u505A\u5C40\u90E8\u4FEE\u6539\uFF1A\u6309\u987A\u5E8F\u628A\u6BCF\u4E2A old_text \u7CBE\u786E\u66FF\u6362\u4E3A new_text\u3002old_text \u5FC5\u987B\u4E0E\u539F\u6587\u9010\u5B57\u4E00\u81F4\uFF08\u542B\u7A7A\u683C\u3001\u6362\u884C\uFF09\u4E14\u5728\u7B14\u8BB0\u4E2D\u53EA\u51FA\u73B0\u4E00\u6B21\uFF1B\u4E0D\u552F\u4E00\u65F6\u8BF7\u591A\u5E26\u4E00\u4E9B\u4E0A\u4E0B\u6587\u3002\u8FD9\u662F\u4FEE\u6539\u5DF2\u6709\u7B14\u8BB0\u7684\u9996\u9009\u65B9\u5F0F\u3002",
    parameters: {
      type: "object",
      properties: {
        path: str3("\u7B14\u8BB0\u8DEF\u5F84"),
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: { old_text: str3("\u8981\u88AB\u66FF\u6362\u7684\u539F\u6587"), new_text: str3("\u66FF\u6362\u540E\u7684\u65B0\u6587\u672C") },
            required: ["old_text", "new_text"]
          }
        }
      },
      required: ["path", "edits"]
    }
  },
  {
    name: "write_note",
    description: "\u7528\u65B0\u5185\u5BB9\u5B8C\u6574\u8986\u76D6\u4E00\u7BC7\u7B14\u8BB0\uFF08\u4E0D\u5B58\u5728\u5219\u521B\u5EFA\uFF09\u3002\u4EC5\u5728\u9700\u8981\u6574\u4F53\u91CD\u5199\u65F6\u4F7F\u7528\uFF1B\u5C40\u90E8\u4FEE\u6539\u8BF7\u7528 edit_note\u3002",
    parameters: { type: "object", properties: { path: str3("\u7B14\u8BB0\u8DEF\u5F84"), content: str3("\u5B8C\u6574\u7684\u65B0\u5185\u5BB9") }, required: ["path", "content"] }
  },
  {
    name: "create_note",
    description: "\u65B0\u5EFA\u7B14\u8BB0\u3002\u5982\u679C\u6587\u4EF6\u5DF2\u5B58\u5728\u4F1A\u62A5\u9519\u3002\u4F1A\u81EA\u52A8\u521B\u5EFA\u7F3A\u5931\u7684\u7236\u6587\u4EF6\u5939\u3002",
    parameters: { type: "object", properties: { path: str3("\u65B0\u7B14\u8BB0\u8DEF\u5F84\uFF0C\u5982 'Inbox/\u65B0\u60F3\u6CD5.md'"), content: str3("\u7B14\u8BB0\u5185\u5BB9") }, required: ["path", "content"] }
  },
  {
    name: "append_to_note",
    description: "\u5728\u7B14\u8BB0\u672B\u5C3E\u8FFD\u52A0\u5185\u5BB9\uFF1B\u82E5\u63D0\u4F9B heading\uFF0C\u5219\u8FFD\u52A0\u5230\u8BE5\u6807\u9898\u6240\u5728\u7AE0\u8282\u7684\u672B\u5C3E\u3002",
    parameters: {
      type: "object",
      properties: { path: str3("\u7B14\u8BB0\u8DEF\u5F84"), content: str3("\u8981\u8FFD\u52A0\u7684\u5185\u5BB9"), heading: str3("\u53EF\u9009\uFF1A\u6807\u9898\u6587\u5B57\uFF08\u4E0D\u542B #\uFF09\uFF0C\u8FFD\u52A0\u5230\u8BE5\u7AE0\u8282\u672B\u5C3E") },
      required: ["path", "content"]
    }
  },
  {
    name: "move_note",
    description: "\u91CD\u547D\u540D\u6216\u79FB\u52A8\u7B14\u8BB0\uFF0CObsidian \u4F1A\u81EA\u52A8\u66F4\u65B0\u6307\u5411\u5B83\u7684\u53CC\u94FE\u3002",
    parameters: { type: "object", properties: { path: str3("\u539F\u8DEF\u5F84"), new_path: str3("\u65B0\u8DEF\u5F84") }, required: ["path", "new_path"] }
  },
  {
    name: "delete_note",
    description: "\u628A\u7B14\u8BB0\u79FB\u5230\u56DE\u6536\u7AD9\uFF08\u59CB\u7EC8\u9700\u8981\u7528\u6237\u786E\u8BA4\uFF09\u3002",
    parameters: { type: "object", properties: { path: str3("\u7B14\u8BB0\u8DEF\u5F84") }, required: ["path"] }
  },
  {
    name: "create_folder",
    description: "\u521B\u5EFA\u6587\u4EF6\u5939\uFF08\u542B\u7236\u6587\u4EF6\u5939\uFF09\u3002",
    parameters: { type: "object", properties: { path: str3("\u6587\u4EF6\u5939\u8DEF\u5F84") }, required: ["path"] }
  }
];
var WRITE_TOOLS = /* @__PURE__ */ new Set(["edit_note", "write_note", "create_note", "append_to_note", "move_note", "delete_note", "create_folder", ...[...SYSTEM_TOOL_NAMES].filter((n) => n !== "get_system_info"), ...CONTROL_WRITE_TOOLS]);
var VaultTools = class {
  constructor(app, getSettings, getEditorCtx, gate, selfId, getMarkdownView) {
    this.app = app;
    this.getSettings = getSettings;
    this.getEditorCtx = getEditorCtx;
    this.gate = gate;
    this.system = new SystemTools(app, gate);
    this.obsidian = new ObsidianTools(app, gate, selfId, getMarkdownView);
  }
  /** 是否向模型提供本地控制工具：设置已开启且运行在桌面端 */
  systemEnabled() {
    return this.getSettings().allowSystemControl && systemControlSupported();
  }
  /** 本轮请求提供给模型的工具 */
  specs() {
    return [
      ...TOOL_SPECS,
      ...this.getSettings().allowObsidianControl ? CONTROL_TOOL_SPECS : [],
      ...this.systemEnabled() ? SYSTEM_TOOL_SPECS : []
    ];
  }
  // ---------- 路径辅助 ----------
  clean(p) {
    let s = (p ?? "").trim().replace(/^\/+/, "").replace(/^\[\[|\]\]$/g, "");
    if (s.includes("..")) throw new Error("\u8DEF\u5F84\u4E0D\u80FD\u5305\u542B ..");
    return s === "" ? "" : (0, import_obsidian9.normalizePath)(s);
  }
  withMd(p) {
    return /\.[a-z0-9]+$/i.test(p) ? p : p + ".md";
  }
  /** 找到已存在的文件：精确路径 → 补 .md → 按文件名/链接解析 */
  findFile(raw) {
    const p = this.clean(raw);
    const direct = this.app.vault.getAbstractFileByPath(p) ?? this.app.vault.getAbstractFileByPath(this.withMd(p));
    if (direct instanceof import_obsidian9.TFile) return direct;
    const linked = this.app.metadataCache.getFirstLinkpathDest(p.replace(/\.md$/, ""), "");
    if (linked) return linked;
    throw new Error(`\u627E\u4E0D\u5230\u7B14\u8BB0\uFF1A${raw}\u3002\u53EF\u5148\u7528 search_notes \u6216 list_files \u67E5\u627E\u6B63\u786E\u8DEF\u5F84\u3002`);
  }
  async ensureParent(path) {
    const idx = path.lastIndexOf("/");
    if (idx <= 0) return;
    const folder = path.slice(0, idx);
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
  }
  truncate(text) {
    const max = this.getSettings().maxReadChars;
    return text.length > max ? text.slice(0, max) + `

\u2026[\u5185\u5BB9\u8FC7\u957F\uFF0C\u5DF2\u622A\u65AD\uFF0C\u5171 ${text.length} \u5B57\u7B26]` : text;
  }
  confirm(key, title, desc, before, after) {
    return this.gate.confirm(key, title, desc, before, after);
  }
  // ---------- 执行 ----------
  async run(name, argsJson) {
    if (SYSTEM_TOOL_NAMES.has(name)) {
      if (!this.systemEnabled()) return { output: "\u672C\u5730\u63A7\u5236\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\uFF0C\u65E0\u6CD5\u6267\u884C\u3002", isError: true };
      return this.system.run(name, argsJson);
    }
    if (CONTROL_TOOL_NAMES.has(name)) {
      if (!this.getSettings().allowObsidianControl) return { output: "\u63A7\u5236 Obsidian \u5DF2\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\uFF0C\u65E0\u6CD5\u6267\u884C\u3002", isError: true };
      return this.obsidian.run(name, argsJson);
    }
    let args;
    try {
      const parsed = argsJson ? JSON.parse(argsJson) : {};
      args = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return { output: `\u53C2\u6570\u4E0D\u662F\u5408\u6CD5 JSON\uFF1A${argsJson.slice(0, 200)}`, isError: true };
    }
    const text = (k) => {
      const v = args[k];
      return typeof v === "string" ? v : v == null ? "" : JSON.stringify(v);
    };
    try {
      switch (name) {
        case "get_current_note":
          return await this.getCurrentNote();
        case "read_note":
          return await this.readNote(text("path"));
        case "list_files":
          return this.listFiles(text("folder"), args.recursive === true);
        case "search_notes":
          return await this.searchNotes(text("query"), Number(args.limit) || 20);
        case "edit_note":
          return await this.editNote(text("path"), Array.isArray(args.edits) ? args.edits : []);
        case "write_note":
          return await this.writeNote(text("path"), text("content"));
        case "create_note":
          return await this.createNote(text("path"), text("content"));
        case "append_to_note":
          return await this.appendToNote(text("path"), text("content"), text("heading") || void 0);
        case "move_note":
          return await this.moveNote(text("path"), text("new_path"));
        case "delete_note":
          return await this.deleteNote(text("path"));
        case "create_folder":
          return await this.createFolder(text("path"));
        default:
          return { output: `\u672A\u77E5\u5DE5\u5177\uFF1A${name}`, isError: true };
      }
    } catch (e) {
      return { output: `\u9519\u8BEF\uFF1A${e.message}`, isError: true };
    }
  }
  async getCurrentNote() {
    const ctx = this.getEditorCtx();
    if (!ctx.file) return { output: "\u7528\u6237\u5F53\u524D\u6CA1\u6709\u6253\u5F00\u4EFB\u4F55\u7B14\u8BB0\u3002" };
    const content = await this.app.vault.read(ctx.file);
    let out = `\u8DEF\u5F84\uFF1A${ctx.file.path}

<content>
${this.truncate(content)}
</content>`;
    if (ctx.selection) out += `

\u7528\u6237\u9009\u4E2D\u7684\u6587\u672C\uFF1A
<selection>
${ctx.selection}
</selection>`;
    return { output: out };
  }
  async readNote(path) {
    const f = this.findFile(path);
    const ext = extOf(f.name);
    if (isImageExt(ext)) throw new Error(`${f.path} \u662F\u56FE\u7247\uFF0C\u65E0\u6CD5\u4F5C\u4E3A\u6587\u672C\u8BFB\u53D6\u3002\u53EF\u4EE5\u8BF7\u7528\u6237\u628A\u5B83\u4F5C\u4E3A\u9644\u4EF6\u6DFB\u52A0\u5230\u5BF9\u8BDD\u4E2D\u3002`);
    const content = isDocumentExt(ext) ? await extractText(f.name, await this.app.vault.readBinary(f)) : await this.app.vault.read(f);
    return { output: `\u8DEF\u5F84\uFF1A${f.path}

<content>
${this.truncate(content)}
</content>` };
  }
  listFiles(folder, recursive) {
    const p = this.clean(folder);
    const root = p ? this.app.vault.getAbstractFileByPath(p) : this.app.vault.getRoot();
    if (!(root instanceof import_obsidian9.TFolder)) throw new Error(`\u6587\u4EF6\u5939\u4E0D\u5B58\u5728\uFF1A${folder}`);
    const lines = [];
    const walk = (f, depth) => {
      const children = [...f.children].sort((a, b) => a.name.localeCompare(b.name));
      for (const c of children) {
        if (lines.length >= 500) return;
        if (c.name.startsWith(".")) continue;
        if (c instanceof import_obsidian9.TFolder) {
          lines.push(`${"  ".repeat(depth)}\u{1F4C1} ${c.path}/`);
          if (recursive) walk(c, depth + 1);
        } else {
          lines.push(`${"  ".repeat(depth)}${c.path}`);
        }
      }
    };
    walk(root, 0);
    if (!lines.length) return { output: "\uFF08\u7A7A\u6587\u4EF6\u5939\uFF09" };
    return { output: lines.join("\n") + (lines.length >= 500 ? "\n\u2026\uFF08\u7ED3\u679C\u8FC7\u591A\uFF0C\u5DF2\u622A\u65AD\u5230 500 \u6761\uFF09" : "") };
  }
  async searchNotes(query, limit) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) throw new Error("query \u4E0D\u80FD\u4E3A\u7A7A");
    const results = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (results.length >= limit) break;
      const text = await this.app.vault.cachedRead(f);
      const hay = (f.path + "\n" + text).toLowerCase();
      if (!terms.every((t) => hay.includes(t))) continue;
      const idx = text.toLowerCase().indexOf(terms[0]);
      const snippet = idx >= 0 ? text.slice(Math.max(0, idx - 60), idx + 120).replace(/\s+/g, " ") : text.slice(0, 120).replace(/\s+/g, " ");
      results.push(`- ${f.path}
  \u2026${snippet}\u2026`);
    }
    return { output: results.length ? results.join("\n") : `\u6CA1\u6709\u627E\u5230\u5305\u542B\u201C${query}\u201D\u7684\u7B14\u8BB0\u3002` };
  }
  async editNote(path, edits) {
    const f = this.findFile(path);
    const before = await this.app.vault.read(f);
    if (!Array.isArray(edits) || !edits.length) throw new Error("edits \u4E0D\u80FD\u4E3A\u7A7A");
    let after = before;
    edits.forEach((e, i) => {
      const oldT = typeof e.old_text === "string" ? e.old_text : "";
      const newT = typeof e.new_text === "string" ? e.new_text : "";
      if (!oldT) throw new Error(`\u7B2C ${i + 1} \u5904\u4FEE\u6539\u7684 old_text \u4E3A\u7A7A`);
      const first = after.indexOf(oldT);
      if (first < 0) throw new Error(`\u7B2C ${i + 1} \u5904\u4FEE\u6539\uFF1A\u5728\u7B14\u8BB0\u4E2D\u627E\u4E0D\u5230 old_text\uFF0C\u8BF7\u5148\u91CD\u65B0 read_note \u83B7\u53D6\u6700\u65B0\u539F\u6587\u3002`);
      if (after.indexOf(oldT, first + 1) >= 0) throw new Error(`\u7B2C ${i + 1} \u5904\u4FEE\u6539\uFF1Aold_text \u51FA\u73B0\u4E86\u591A\u6B21\uFF0C\u8BF7\u5305\u542B\u66F4\u591A\u4E0A\u4E0B\u6587\u4F7F\u5176\u552F\u4E00\u3002`);
      after = after.slice(0, first) + newT + after.slice(first + oldT.length);
    });
    return this.applyWrite(f.path, before, after, `\u4FEE\u6539 ${f.path}`);
  }
  async writeNote(path, content) {
    const p = this.withMd(this.clean(path));
    const existing = this.app.vault.getAbstractFileByPath(p);
    const before = existing instanceof import_obsidian9.TFile ? await this.app.vault.read(existing) : null;
    return this.applyWrite(p, before, content, before === null ? `\u65B0\u5EFA ${p}` : `\u8986\u76D6 ${p}`);
  }
  async createNote(path, content) {
    const p = this.withMd(this.clean(path));
    if (!p) throw new Error("path \u4E0D\u80FD\u4E3A\u7A7A");
    if (this.app.vault.getAbstractFileByPath(p)) throw new Error(`\u6587\u4EF6\u5DF2\u5B58\u5728\uFF1A${p}\u3002\u5982\u9700\u4FEE\u6539\u8BF7\u7528 edit_note \u6216 write_note\u3002`);
    return await this.applyWrite(p, null, content, `\u65B0\u5EFA ${p}`);
  }
  async appendToNote(path, content, heading) {
    const f = this.findFile(path);
    const before = await this.app.vault.read(f);
    let after;
    if (heading) {
      const lines = before.split("\n");
      const target = heading.replace(/^#+\s*/, "").trim();
      const hIdx = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, "").trim() === target);
      if (hIdx < 0) throw new Error(`\u627E\u4E0D\u5230\u6807\u9898\uFF1A${heading}`);
      const level = lines[hIdx].match(/^#+/)[0].length;
      let end = lines.length;
      for (let i = hIdx + 1; i < lines.length; i++) {
        const m = lines[i].match(/^(#{1,6})\s/);
        if (m && m[1].length <= level) {
          end = i;
          break;
        }
      }
      let ins = end;
      while (ins > hIdx + 1 && lines[ins - 1].trim() === "") ins--;
      lines.splice(ins, 0, content);
      after = lines.join("\n");
    } else {
      after = before.replace(/\s*$/, "") + (before.trim() ? "\n\n" : "") + content + "\n";
    }
    return this.applyWrite(f.path, before, after, `\u8FFD\u52A0\u5185\u5BB9\u5230 ${f.path}`);
  }
  async moveNote(path, newPath) {
    const f = this.findFile(path);
    const np = this.withMd(this.clean(newPath));
    if (this.app.vault.getAbstractFileByPath(np)) throw new Error(`\u76EE\u6807\u5DF2\u5B58\u5728\uFF1A${np}`);
    if (!await this.confirm("note-move", "\u79FB\u52A8 / \u91CD\u547D\u540D\u7B14\u8BB0", `${f.path}  \u2192  ${np}`, null, null)) return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u8FD9\u6B21\u79FB\u52A8\u3002" };
    const from = f.path;
    await this.ensureParent(np);
    await this.app.fileManager.renameFile(f, np);
    return { output: `\u5DF2\u79FB\u52A8\uFF1A${from} \u2192 ${np}`, change: { kind: "move", path: np, fromPath: from, before: null, after: null } };
  }
  async deleteNote(path) {
    const f = this.findFile(path);
    const before = await this.app.vault.read(f);
    if (!await this.confirm("note-delete", "\u5220\u9664\u7B14\u8BB0\uFF08\u79FB\u5230\u56DE\u6536\u7AD9\uFF09", f.path, before, "")) return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u5220\u9664\u3002" };
    await this.trash(f);
    return { output: `\u5DF2\u5C06 ${f.path} \u79FB\u5230\u56DE\u6536\u7AD9\u3002`, change: { kind: "delete", path: f.path, before, after: null } };
  }
  async createFolder(path) {
    const p = this.clean(path);
    if (!p) throw new Error("path \u4E0D\u80FD\u4E3A\u7A7A");
    if (this.app.vault.getAbstractFileByPath(p)) return { output: `\u6587\u4EF6\u5939\u5DF2\u5B58\u5728\uFF1A${p}` };
    await this.app.vault.createFolder(p);
    return { output: `\u5DF2\u521B\u5EFA\u6587\u4EF6\u5939\uFF1A${p}` };
  }
  async applyWrite(path, before, after, title) {
    if (before === after) return { output: "\u5185\u5BB9\u6CA1\u6709\u53D8\u5316\uFF0C\u672A\u5199\u5165\u3002" };
    if (!await this.confirm("note-edit", title, "\u4EE5\u4E0B\u662F Agent \u8BA1\u5212\u8FDB\u884C\u7684\u4FEE\u6539\uFF1A", before, after)) {
      return { output: "\u7528\u6237\u62D2\u7EDD\u4E86\u8FD9\u6B21\u4FEE\u6539\uFF0C\u6587\u4EF6\u672A\u6539\u52A8\u3002\u8BF7\u8BE2\u95EE\u7528\u6237\u5E0C\u671B\u5982\u4F55\u8C03\u6574\u3002" };
    }
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof import_obsidian9.TFile) await this.app.vault.process(existing, () => after);
    else {
      await this.ensureParent(path);
      await this.app.vault.create(path, after);
    }
    return { output: `\u5DF2\u5199\u5165 ${path}\uFF08${after.length} \u5B57\u7B26\uFF09\u3002`, change: { kind: "write", path, before, after } };
  }
  /** 按用户在 Obsidian 中设置的删除方式（系统回收站 / .trash / 永久删除）处理 */
  async trash(f) {
    await this.app.fileManager.trashFile(f);
  }
  // ---------- 撤销 ----------
  async undo(c) {
    if (c.kind === "control") {
      if (!c.control) throw new Error("\u7F3A\u5C11\u64A4\u9500\u4FE1\u606F");
      return this.obsidian.undo(c.control);
    }
    const vault = this.app.vault;
    const get = (p) => vault.getAbstractFileByPath(p);
    if (c.kind === "move") {
      const f2 = get(c.path);
      if (!(f2 instanceof import_obsidian9.TFile) || !c.fromPath) throw new Error("\u6587\u4EF6\u5DF2\u4E0D\u5728\u539F\u4F4D\u7F6E\uFF0C\u65E0\u6CD5\u64A4\u9500");
      await this.app.fileManager.renameFile(f2, c.fromPath);
      return `\u5DF2\u79FB\u56DE ${c.fromPath}`;
    }
    if (c.kind === "delete") {
      if (get(c.path)) throw new Error("\u540C\u540D\u6587\u4EF6\u5DF2\u5B58\u5728\uFF0C\u65E0\u6CD5\u6062\u590D");
      await this.ensureParent(c.path);
      await vault.create(c.path, c.before ?? "");
      return `\u5DF2\u6062\u590D ${c.path}`;
    }
    const f = get(c.path);
    if (c.before === null) {
      if (f instanceof import_obsidian9.TFile) await this.trash(f);
      return `\u5DF2\u5220\u9664\u65B0\u5EFA\u7684 ${c.path}\uFF08\u79FB\u5230\u56DE\u6536\u7AD9\uFF09`;
    }
    if (f instanceof import_obsidian9.TFile) {
      const before = c.before;
      await vault.process(f, () => before);
    } else {
      await this.ensureParent(c.path);
      await vault.create(c.path, c.before);
    }
    return `\u5DF2\u6062\u590D ${c.path} \u4FEE\u6539\u524D\u7684\u5185\u5BB9`;
  }
};

// src/view.ts
var import_obsidian10 = require("obsidian");

// src/compact.ts
var KEEP_RECENT_TOOL_RESULTS = 6;
var TRIM_OVER_CHARS = 2e3;
var TRIM_KEEP_CHARS = 800;
var TAIL_RATIO = 0.3;
var MIN_SUMMARY_RATIO = 0.2;
var MAX_TRANSCRIPT_CHARS = 12e4;
var IMAGE_TOKENS = 1500;
function estimateTokens(text) {
  let cjk = 0;
  for (const ch of text) if ((ch.codePointAt(0) ?? 0) >= 11904) cjk++;
  return cjk + Math.ceil((text.length - cjk) / 4);
}
function messageTokens(m) {
  if (m.role === "user") return estimateTokens(m.content) + (m.images?.length ?? 0) * IMAGE_TOKENS;
  if (m.role === "tool") return estimateTokens(m.content) + 10;
  let n = estimateTokens(m.content) + estimateTokens(m.reasoning ?? "");
  for (const c of m.toolCalls ?? []) n += estimateTokens(c.name + c.arguments);
  if (m.rawOutput?.length) n += Math.ceil(JSON.stringify(m.rawOutput).length / 4);
  return n;
}
function conversationTokens(system, tools, messages) {
  return estimateTokens(system) + estimateTokens(JSON.stringify(tools)) + messages.reduce((n, m) => n + messageTokens(m), 0);
}
function clip(text, note) {
  return `${text.slice(0, TRIM_KEEP_CHARS)}
\u2026[${note}\uFF0C\u5DF2\u7701\u7565 ${text.length - TRIM_KEEP_CHARS} \u5B57\u3002\u9700\u8981\u539F\u6587\u65F6\u8BF7\u91CD\u65B0\u8BFB\u53D6]`;
}
function trim(messages) {
  let changed = false;
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  let toolSeen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "tool") {
      toolSeen++;
      if (toolSeen > KEEP_RECENT_TOOL_RESULTS && m.content.length > TRIM_OVER_CHARS) {
        messages[i] = { ...m, content: clip(m.content, "\u8F83\u65E9\u7684\u5DE5\u5177\u7ED3\u679C") };
        changed = true;
      }
    } else if (m.role === "user" && i < lastUser) {
      let content = m.content.replace(/(<attachment name="[^"]*">\n)([\s\S]*?)(\n<\/attachment>)/g, (all, open, body, close) => {
        if (body.length <= TRIM_OVER_CHARS) return all;
        changed = true;
        return open + clip(body, "\u8F83\u65E9\u7684\u9644\u4EF6\u5185\u5BB9") + close;
      });
      if (m.images?.length) {
        content += `
[\u8F83\u65E9\u6D88\u606F\u4E2D\u7684 ${m.images.length} \u5F20\u56FE\u7247\u5DF2\u7701\u7565]`;
        changed = true;
      }
      if (content !== m.content || m.images?.length) messages[i] = { role: "user", content };
    } else if (m.role === "assistant" && i < lastUser && (m.rawOutput?.length || m.reasoning)) {
      messages[i] = { role: "assistant", content: m.content, toolCalls: m.toolCalls };
      changed = true;
    }
  }
  return changed;
}
function cutIndex(messages, tailBudget) {
  let n = 0;
  let i = messages.length;
  while (i > 0 && n + messageTokens(messages[i - 1]) <= tailBudget) n += messageTokens(messages[--i]);
  if (i === messages.length) i = messages.length - 1;
  for (let k = messages.length - 1; k >= 0; k--) {
    const m = messages[k];
    if (m.role === "assistant" && m.toolCalls?.length) {
      i = Math.min(i, k);
      break;
    }
  }
  while (i < messages.length && messages[i].role === "tool") i++;
  return i;
}
function transcript(messages) {
  const lines = messages.map((m) => {
    const c = (t) => t.length > 3e3 ? t.slice(0, 3e3) + "\u2026" : t;
    if (m.role === "user") return `\u3010\u7528\u6237\u3011${c(m.content)}`;
    if (m.role === "tool") return `\u3010\u5DE5\u5177\u7ED3\u679C ${m.name}\u3011${c(m.content)}`;
    const calls = (m.toolCalls ?? []).map((t) => `\u8C03\u7528 ${t.name}(${c(t.arguments)})`).join("\uFF1B");
    return `\u3010\u52A9\u624B\u3011${c(m.content)}${calls ? `
${calls}` : ""}`;
  });
  const all = lines.join("\n\n");
  return all.length > MAX_TRANSCRIPT_CHARS ? "\u2026\uFF08\u66F4\u65E9\u7684\u5185\u5BB9\u5DF2\u7701\u7565\uFF09\n" + all.slice(-MAX_TRANSCRIPT_CHARS) : all;
}
var SUMMARY_SYSTEM = `\u4F60\u8D1F\u8D23\u538B\u7F29\u4E00\u6BB5 AI \u7B14\u8BB0\u52A9\u624B\u4E0E\u7528\u6237\u7684\u5BF9\u8BDD\u5386\u53F2\uFF0C\u4F9B\u52A9\u624B\u7EE7\u7EED\u5DE5\u4F5C\u65F6\u53C2\u8003\u3002\u8BF7\u7528\u4E2D\u6587\u5199\u4E00\u4EFD\u7B80\u6D01\u4F46\u5B8C\u6574\u7684\u6458\u8981\uFF0C\u5305\u62EC\uFF1A
1. \u7528\u6237\u7684\u76EE\u6807\u548C\u6240\u6709\u8981\u6C42\u3001\u504F\u597D\uFF08\u7528\u6237\u6700\u65B0\u7684\u8BF7\u6C42\u8BF7\u5C3D\u91CF\u4FDD\u7559\u539F\u8BDD\uFF09\uFF1B
2. \u5DF2\u7ECF\u5B8C\u6210\u7684\u64CD\u4F5C\uFF1A\u8BFB\u53D6\u3001\u521B\u5EFA\u3001\u4FEE\u6539\u3001\u79FB\u52A8\u3001\u5220\u9664\u4E86\u54EA\u4E9B\u7B14\u8BB0\uFF08\u5199\u51FA\u8DEF\u5F84\uFF09\u4EE5\u53CA\u6539\u4E86\u4EC0\u4E48\uFF1B
3. \u5DF2\u7ECF\u5F97\u5230\u7684\u5173\u952E\u4FE1\u606F\u548C\u7ED3\u8BBA\uFF1B
4. \u8FD8\u6CA1\u5B8C\u6210\u7684\u4E8B\u9879\u548C\u4E0B\u4E00\u6B65\u3002
\u4E0D\u8981\u7F16\u9020\u5BF9\u8BDD\u91CC\u6CA1\u6709\u7684\u5185\u5BB9\uFF1B\u4E0D\u8981\u5BD2\u6684\uFF0C\u76F4\u63A5\u8F93\u51FA\u6458\u8981\u3002`;
async function compactConversation(provider, system, tools, messages, budget, retry, onStart) {
  if (budget <= 0) return null;
  const before = conversationTokens(system, tools, messages);
  if (before <= budget / 2) return null;
  trim(messages);
  let after = conversationTokens(system, tools, messages);
  if (after <= budget) return after < before ? { mode: "trim", before, after } : null;
  const cut = cutIndex(messages, budget * TAIL_RATIO);
  const olderTokens = messages.slice(0, cut).reduce((n, m) => n + messageTokens(m), 0);
  if (cut <= 0 || olderTokens < budget * MIN_SUMMARY_RATIO) return after < before ? { mode: "trim", before, after } : null;
  onStart();
  const older = messages.slice(0, cut);
  let summary;
  try {
    const res = await chat(provider, SUMMARY_SYSTEM, [{ role: "user", content: `\u4EE5\u4E0B\u662F\u9700\u8981\u538B\u7F29\u7684\u5BF9\u8BDD\u5386\u53F2\uFF1A

${transcript(older)}` }], [], retry);
    summary = res.content.trim();
  } catch {
    summary = "";
  }
  const head = [{
    role: "user",
    content: summary ? `\uFF08\u4EE5\u4E0B\u662F\u4E4B\u524D\u5BF9\u8BDD\u7684\u538B\u7F29\u6458\u8981\uFF0C\u539F\u59CB\u5185\u5BB9\u5DF2\u7701\u7565\uFF09
${summary}` : "\uFF08\u4E4B\u524D\u7684\u5BF9\u8BDD\u8FC7\u957F\uFF0C\u5DF2\u7701\u7565\u8F83\u65E9\u7684\u5185\u5BB9\u3002\u5982\u9700\u4E4B\u524D\u8BFB\u8FC7\u7684\u7B14\u8BB0\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u3002\uFF09"
  }];
  const tail = messages.slice(cut);
  if (tail[0]?.role === "user") head.push({ role: "assistant", content: "\u597D\u7684\uFF0C\u6211\u5DF2\u4E86\u89E3\u4E4B\u524D\u7684\u8FDB\u5C55\u3002" });
  messages.splice(0, messages.length, ...head, ...tail);
  after = conversationTokens(system, tools, messages);
  return { mode: "summary", before, after };
}

// src/agent.ts
var DELEGATE_TOOL = "delegate_tasks";
var MAX_SUB_AGENTS = 6;
var DELEGATE_SPEC = {
  name: DELEGATE_TOOL,
  description: `\u628A\u4E00\u4E2A\u5927\u4EFB\u52A1\u62C6\u6210\u591A\u4E2A\u4E92\u76F8\u72EC\u7ACB\u7684\u5B50\u4EFB\u52A1\uFF0C\u540C\u65F6\u6D3E\u7ED9\u591A\u4E2A\u5B50 Agent \u5E76\u884C\u6267\u884C\uFF0C\u5168\u90E8\u5B8C\u6210\u540E\u8FD4\u56DE\u6BCF\u4E2A\u5B50\u4EFB\u52A1\u7684\u7ED3\u679C\u3002\u9002\u5408\uFF1A\u6279\u91CF\u5904\u7406\u591A\u7BC7\u7B14\u8BB0\u3001\u5206\u522B\u8C03\u7814\u591A\u4E2A\u4E3B\u9898\u3001\u540C\u65F6\u6574\u7406\u591A\u4E2A\u6587\u4EF6\u5939\u7B49\u3002\u5B50 Agent \u62E5\u6709\u548C\u4F60\u76F8\u540C\u7684\u5DE5\u5177\uFF0C\u4F46\u770B\u4E0D\u5230\u5F53\u524D\u5BF9\u8BDD\uFF0C\u6240\u4EE5 instructions \u5FC5\u987B\u5199\u6E05\u695A\u5B8C\u6574\u80CC\u666F\u3001\u6D89\u53CA\u7684\u7B14\u8BB0\u8DEF\u5F84\u548C\u671F\u671B\u7684\u4EA7\u51FA\u3002\u4E0D\u540C\u5B50\u4EFB\u52A1\u4E0D\u8981\u4FEE\u6539\u540C\u4E00\u7BC7\u7B14\u8BB0\u3002\u4E00\u6B21\u6700\u591A ${MAX_SUB_AGENTS} \u4E2A\u3002\u7B80\u5355\u4EFB\u52A1\u76F4\u63A5\u81EA\u5DF1\u505A\uFF0C\u4E0D\u8981\u59D4\u6D3E\u3002`,
  parameters: {
    type: "object",
    properties: {
      tasks: {
        type: "array",
        maxItems: MAX_SUB_AGENTS,
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "\u5B50\u4EFB\u52A1\u7684\u7B80\u77ED\u6807\u9898\uFF0810 \u5B57\u4EE5\u5185\uFF09" },
            instructions: { type: "string", description: "\u4EA4\u7ED9\u5B50 Agent \u7684\u5B8C\u6574\u6307\u4EE4" }
          },
          required: ["title", "instructions"]
        }
      }
    },
    required: ["tasks"]
  }
};
var SUB_AGENT_PROMPT = `

\u4F60\u73B0\u5728\u662F\u4E00\u4E2A\u5B50 Agent\uFF0C\u7531\u4E3B Agent \u6D3E\u6765\u5B8C\u6210\u4E0B\u9762\u7684\u5355\u4E2A\u5B50\u4EFB\u52A1\u3002\u53EA\u505A\u8FD9\u4E2A\u5B50\u4EFB\u52A1\uFF0C\u4E0D\u8981\u505A\u989D\u5916\u7684\u4E8B\u3002\u5B8C\u6210\u540E\u7528\u7B80\u6D01\u7684\u4E2D\u6587\u62A5\u544A\u7ED3\u679C\uFF08\u505A\u4E86\u4EC0\u4E48\u3001\u6539\u4E86\u54EA\u4E9B\u7B14\u8BB0\u3001\u53D1\u73B0\u4E86\u4EC0\u4E48\uFF09\uFF0C\u8FD9\u4EFD\u62A5\u544A\u4F1A\u4EA4\u56DE\u7ED9\u4E3B Agent\u3002`;
var Agent = class _Agent {
  constructor(tools, canDelegate = () => false, getContextBudget = () => 0) {
    this.tools = tools;
    this.canDelegate = canDelegate;
    this.getContextBudget = getContextBudget;
    this.messages = [];
    this.aborted = false;
    this.running = false;
    /** 正在运行的子 Agent，停止时一并停止 */
    this.children = /* @__PURE__ */ new Set();
    /** 运行中用户追加、还没送达模型的消息 */
    this.queue = [];
  }
  reset() {
    this.messages = [];
  }
  stop() {
    this.aborted = true;
    for (const c of this.children) c.stop();
  }
  /** 运行中追加一条消息：当前这一步结束后送达模型，不打断正在执行的工具 */
  enqueue(msg) {
    this.queue.push(msg);
  }
  /** 撤回一条还没送达的消息，成功返回 true */
  cancelQueued(id) {
    const n = this.queue.length;
    this.queue = this.queue.filter((m) => m.id !== id);
    return this.queue.length < n;
  }
  /** 取出全部未送达的消息（例如停止任务时退回输入框） */
  takeQueue() {
    const q = this.queue;
    this.queue = [];
    return q;
  }
  get queued() {
    return this.queue;
  }
  /** 把排队的消息作为用户消息加入对话，返回是否有新消息 */
  deliverQueue(cb) {
    if (!this.queue.length) return false;
    const q = this.takeQueue();
    for (const m of q) {
      this.messages.push({
        role: "user",
        content: `\uFF08\u7528\u6237\u5728\u4F60\u6267\u884C\u4EFB\u52A1\u7684\u8FC7\u7A0B\u4E2D\u8865\u5145\u4E86\u4EE5\u4E0B\u5185\u5BB9\uFF0C\u8BF7\u7ED3\u5408\u5B83\u7EE7\u7EED\uFF1A\uFF09
${m.content}`,
        ...m.images?.length ? { images: m.images } : {}
      });
    }
    cb.onQueueDelivered?.(q.map((m) => m.id));
    return true;
  }
  async run(provider, system, userText, maxSteps, cb, images = []) {
    this.aborted = false;
    this.running = true;
    const userMsg = { role: "user", content: userText, ...images.length ? { images } : {} };
    this.messages.push(userMsg);
    try {
      for (let step = 0; step < maxSteps; step++) {
        if (this.aborted) {
          cb.onStatus("\u5DF2\u505C\u6B62");
          return;
        }
        this.deliverQueue(cb);
        cb.onStatus(step === 0 ? "\u601D\u8003\u4E2D\u2026" : `\u7B2C ${step + 1} \u6B65\uFF1A\u601D\u8003\u4E2D\u2026`);
        const specs = this.canDelegate() ? [...this.tools.specs(), DELEGATE_SPEC] : this.tools.specs();
        const retry = {
          isAborted: () => this.aborted,
          onRetry: (n, ms, reason) => cb.onStatus(`${reason}\uFF0C${Math.ceil(ms / 1e3)} \u79D2\u540E\u81EA\u52A8\u91CD\u8BD5\uFF08\u7B2C ${n} \u6B21\uFF09\u2026`)
        };
        let res;
        try {
          const compacted = await compactConversation(
            provider,
            system,
            specs,
            this.messages,
            this.getContextBudget(),
            retry,
            () => cb.onStatus("\u5BF9\u8BDD\u8F83\u957F\uFF0C\u6B63\u5728\u538B\u7F29\u8F83\u65E9\u7684\u5386\u53F2\u2026")
          );
          if (compacted) cb.onCompacted?.(compacted);
          if (this.aborted) {
            cb.onStatus("\u5DF2\u505C\u6B62");
            this.closeDanglingToolCalls();
            return;
          }
          res = await chat(provider, system, this.messages, specs, retry);
        } catch (e) {
          if (this.aborted) {
            cb.onStatus("\u5DF2\u505C\u6B62");
            this.closeDanglingToolCalls();
            return;
          }
          throw e;
        }
        if (this.aborted) {
          cb.onStatus("\u5DF2\u505C\u6B62");
          this.closeDanglingToolCalls();
          return;
        }
        this.messages.push({ role: "assistant", content: res.content, toolCalls: res.toolCalls, reasoning: res.reasoning, rawOutput: res.rawOutput });
        if (res.content.trim()) cb.onAssistant(res.content, { model: res.model, usage: res.usage });
        if (!res.toolCalls.length) {
          if (this.queue.length && !this.aborted) continue;
          return;
        }
        for (const call of res.toolCalls) {
          if (this.aborted) {
            this.messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: "\u7528\u6237\u4E2D\u6B62\u4E86\u64CD\u4F5C\u3002" });
            continue;
          }
          cb.onToolStart(call);
          cb.onStatus(`\u7B2C ${step + 1} \u6B65\uFF1A\u6267\u884C\u5DE5\u5177\u2026`);
          const result = call.name === DELEGATE_TOOL && this.canDelegate() ? await this.delegate(call, provider, system, maxSteps, cb) : await this.tools.run(call.name, call.arguments);
          this.messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: result.output });
          cb.onToolEnd(call, result);
        }
      }
      cb.onStatus(`\u5DF2\u8FBE\u5230\u6700\u5927\u6B65\u9AA4\u6570\uFF08${maxSteps}\uFF09\uFF0C\u53EF\u4EE5\u53D1\u9001\u201C\u7EE7\u7EED\u201D\u8BA9\u5B83\u63A5\u7740\u505A\u3002`);
    } catch (e) {
      this.closeDanglingToolCalls();
      if (this.messages[this.messages.length - 1] === userMsg) this.messages.pop();
      throw e;
    } finally {
      this.running = false;
    }
  }
  /** 并行运行多个子 Agent，汇总各自的最终回复 */
  async delegate(call, provider, system, maxSteps, cb) {
    let tasks;
    try {
      const args = JSON.parse(call.arguments || "{}");
      tasks = Array.isArray(args.tasks) ? args.tasks : [];
    } catch {
      return { output: "\u53C2\u6570\u4E0D\u662F\u5408\u6CD5\u7684 JSON\u3002", isError: true };
    }
    tasks = tasks.filter((t) => t && typeof t.instructions === "string" && t.instructions.trim());
    if (!tasks.length) return { output: "tasks \u4E0D\u80FD\u4E3A\u7A7A\u3002", isError: true };
    if (tasks.length > MAX_SUB_AGENTS) return { output: `\u4E00\u6B21\u6700\u591A\u6D3E\u51FA ${MAX_SUB_AGENTS} \u4E2A\u5B50 Agent\u3002`, isError: true };
    const results = await Promise.all(tasks.map(async (t, i) => {
      const title = typeof t.title === "string" && t.title.trim() ? t.title.trim() : `\u5B50\u4EFB\u52A1 ${i + 1}`;
      const emit = (e) => cb.onSubAgent?.(call, i, e);
      const child = new _Agent(this.tools, () => false, this.getContextBudget);
      this.children.add(child);
      emit({ type: "start", title });
      let last = "";
      try {
        await child.run(provider, system + SUB_AGENT_PROMPT, String(t.instructions), maxSteps, {
          onAssistant: (text) => {
            last = text;
          },
          onToolStart: (c) => emit({ type: "tool-start", call: c }),
          onToolEnd: (c, r) => emit({ type: "tool-end", call: c, result: r }),
          onStatus: (s) => emit({ type: "status", text: s })
        });
        const ok = !this.aborted;
        emit({ type: "end", ok, text: ok ? last : "\u5DF2\u505C\u6B62" });
        return `## ${title}
${ok ? last || "\uFF08\u5B50 Agent \u6CA1\u6709\u7ED9\u51FA\u6587\u5B57\u62A5\u544A\uFF09" : "\u5DF2\u88AB\u7528\u6237\u505C\u6B62\u3002"}`;
      } catch (e) {
        const msg = e.message;
        emit({ type: "end", ok: false, text: msg });
        return `## ${title}
\u5931\u8D25\uFF1A${msg}`;
      } finally {
        this.children.delete(child);
      }
    }));
    return { output: results.join("\n\n") };
  }
  /** 保证每个 tool_call 都有对应的 tool 结果，否则 API 会拒绝后续请求 */
  closeDanglingToolCalls() {
    const answered = new Set(this.messages.flatMap((m) => m.role === "tool" ? [m.toolCallId] : []));
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.role === "assistant" && m.toolCalls?.length) {
        for (const c of m.toolCalls) if (!answered.has(c.id)) this.messages.push({ role: "tool", toolCallId: c.id, name: c.name, content: "\u5DF2\u4E2D\u6B62\u3002" });
        break;
      }
    }
  }
};

// src/view.ts
var VIEW_TYPE = "ai-note-agent-view";
var MAX_FOLDER_FILES = 100;
var TOOL_LABELS = {
  get_current_note: "\u8BFB\u53D6\u5F53\u524D\u7B14\u8BB0",
  read_note: "\u8BFB\u53D6\u7B14\u8BB0",
  list_files: "\u5217\u51FA\u6587\u4EF6",
  search_notes: "\u641C\u7D22\u7B14\u8BB0",
  edit_note: "\u4FEE\u6539\u7B14\u8BB0",
  write_note: "\u91CD\u5199\u7B14\u8BB0",
  create_note: "\u65B0\u5EFA\u7B14\u8BB0",
  append_to_note: "\u8FFD\u52A0\u5185\u5BB9",
  move_note: "\u79FB\u52A8\u7B14\u8BB0",
  delete_note: "\u5220\u9664\u7B14\u8BB0",
  create_folder: "\u65B0\u5EFA\u6587\u4EF6\u5939",
  get_system_info: "\u67E5\u770B\u7CFB\u7EDF\u4FE1\u606F",
  open_app: "\u542F\u52A8\u5E94\u7528",
  open_with_default_app: "\u6253\u5F00\u6587\u4EF6 / \u7F51\u5740",
  run_shell_command: "\u6267\u884C\u547D\u4EE4",
  list_commands: "\u5217\u51FA Obsidian \u547D\u4EE4",
  run_command: "\u6267\u884C Obsidian \u547D\u4EE4",
  list_plugins: "\u5217\u51FA\u63D2\u4EF6",
  set_plugin_enabled: "\u542F\u7528 / \u505C\u7528\u63D2\u4EF6",
  get_settings: "\u8BFB\u53D6\u8BBE\u7F6E",
  update_settings: "\u4FEE\u6539\u8BBE\u7F6E",
  open_settings: "\u6253\u5F00\u8BBE\u7F6E",
  [DELEGATE_TOOL]: "\u6D3E\u51FA\u5B50 Agent"
};
var MAX_SESSIONS = 10;
var QUICK_PROMPTS = [
  { label: "\u603B\u7ED3\u5F53\u524D\u7B14\u8BB0", text: "\u8BF7\u603B\u7ED3\u5F53\u524D\u7B14\u8BB0\u7684\u8981\u70B9\uFF0C\u5E76\u628A\u603B\u7ED3\u4EE5\u201C## \u6458\u8981\u201D\u7AE0\u8282\u63D2\u5165\u5230\u7B14\u8BB0\u5F00\u5934\uFF08frontmatter \u4E4B\u540E\uFF09\u3002" },
  { label: "\u6DA6\u8272\u9009\u4E2D\u5185\u5BB9", text: "\u8BF7\u6DA6\u8272\u6211\u9009\u4E2D\u7684\u6587\u672C\uFF0C\u8BA9\u8868\u8FBE\u66F4\u6E05\u6670\u6D41\u7545\uFF0C\u76F4\u63A5\u5728\u7B14\u8BB0\u4E2D\u66FF\u6362\u3002" },
  { label: "\u6574\u7406\u683C\u5F0F", text: "\u8BF7\u6574\u7406\u5F53\u524D\u7B14\u8BB0\u7684 Markdown \u683C\u5F0F\uFF08\u6807\u9898\u5C42\u7EA7\u3001\u5217\u8868\u3001\u7A7A\u884C\uFF09\uFF0C\u4E0D\u8981\u6539\u53D8\u5185\u5BB9\u542B\u4E49\u3002" },
  { label: "\u6DFB\u52A0\u6807\u7B7E", text: "\u8BF7\u9605\u8BFB\u5F53\u524D\u7B14\u8BB0\uFF0C\u5728 frontmatter \u7684 tags \u4E2D\u6DFB\u52A0 3-5 \u4E2A\u5408\u9002\u7684\u6807\u7B7E\u3002" }
];
var STATE_TEXT = {
  idle: "",
  running: "\u8FD0\u884C\u4E2D",
  done: "\u5DF2\u5B8C\u6210",
  error: "\u51FA\u9519\u4E86",
  stopped: "\u5DF2\u505C\u6B62"
};
function formatElapsed(ms) {
  const sec = Math.max(0, Math.round(ms / 1e3));
  return sec < 60 ? `${sec} \u79D2` : `${Math.floor(sec / 60)} \u5206 ${sec % 60} \u79D2`;
}
var AgentView = class extends import_obsidian10.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.sessions = [];
    this.nextId = 1;
    this.includeContext = true;
    /** 待随下一条消息发送的附件 */
    this.attachments = [];
    /** 子 Agent 行里各工具卡片，按 tool_call id 索引 */
    this.subToolEls = /* @__PURE__ */ new WeakMap();
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "AI \u52A9\u624B";
  }
  getIcon() {
    return "bot";
  }
  /** 当前标签的 Agent */
  get agent() {
    return this.active.agent;
  }
  async onOpen() {
    const root = this.containerEl.children[1];
    root.empty();
    root.addClass("aiac-root");
    const header = root.createDiv({ cls: "aiac-header" });
    this.providerSelect = header.createEl("select", { cls: "dropdown aiac-provider-select" });
    this.providerSelect.onchange = async () => {
      this.plugin.settings.activeProviderId = this.providerSelect.value;
      await this.plugin.saveSettings();
    };
    const actions = header.createDiv({ cls: "aiac-header-actions" });
    this.iconButton(actions, "plus", "\u65B0\u5BF9\u8BDD\uFF08\u65B0\u6807\u7B7E\uFF0C\u53EF\u4E0E\u5176\u4ED6\u5BF9\u8BDD\u540C\u65F6\u8FD0\u884C\uFF09", () => this.newChat());
    this.iconButton(actions, "settings", "\u8BBE\u7F6E", () => {
      const setting = this.app.setting;
      setting?.open();
      setting?.openTabById(this.plugin.manifest.id);
    });
    this.tabsEl = root.createDiv({ cls: "aiac-tabs" });
    this.sessionsEl = root.createDiv({ cls: "aiac-sessions" });
    this.switchTo(this.createSession());
    const footer = root.createDiv({ cls: "aiac-footer" });
    this.runbarEl = footer.createDiv({ cls: "aiac-runbar" });
    this.ctxEl = footer.createDiv({ cls: "aiac-context" });
    this.queueEl = footer.createDiv({ cls: "aiac-queue" });
    this.attachEl = footer.createDiv({ cls: "aiac-attachments" });
    this.inputEl = footer.createEl("textarea", {
      cls: "aiac-input",
      attr: { placeholder: "\u544A\u8BC9 Agent \u4F60\u60F3\u5BF9\u7B14\u8BB0\u505A\u4EC0\u4E48\u2026\uFF08Enter \u53D1\u9001\uFF0CShift+Enter \u6362\u884C\uFF09", rows: "3" }
    });
    this.inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void this.onSend();
      }
    });
    this.inputEl.addEventListener("paste", (e) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      void this.addFiles(files);
    });
    footer.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      footer.addClass("is-dragover");
    });
    footer.addEventListener("dragleave", () => footer.removeClass("is-dragover"));
    footer.addEventListener("drop", (e) => {
      footer.removeClass("is-dragover");
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      void this.addFiles(files);
    });
    const bar = footer.createDiv({ cls: "aiac-input-bar" });
    const tools = bar.createDiv({ cls: "aiac-hint" });
    const fileInput = tools.createEl("input", { type: "file", attr: { multiple: "" } });
    const folderInput = tools.createEl("input", { type: "file" });
    folderInput.webkitdirectory = true;
    for (const input of [fileInput, folderInput]) {
      input.hide();
      input.onchange = () => {
        const files = Array.from(input.files ?? []);
        input.value = "";
        void this.addFiles(files, input === folderInput);
      };
    }
    this.iconButton(tools, "paperclip", "\u6DFB\u52A0\u9644\u4EF6\uFF08\u56FE\u7247\u3001PDF\u3001Word\u3001PowerPoint\u3001Excel\u3001\u6587\u672C\uFF09", () => fileInput.click());
    this.iconButton(tools, "folder-open", "\u6DFB\u52A0\u6587\u4EF6\u5939", () => folderInput.click());
    this.modeSelect = tools.createEl("select", { cls: "dropdown aiac-mode-select" });
    for (const [k, label] of Object.entries(MODE_LABELS)) this.modeSelect.createEl("option", { value: k, text: label });
    this.modeSelect.onchange = async () => {
      this.plugin.settings.confirmMode = this.modeSelect.value;
      await this.plugin.saveSettings();
    };
    this.refreshPermissionMode();
    const btns = bar.createDiv({ cls: "aiac-send-buttons" });
    this.stopBtn = btns.createEl("button", { cls: "mod-warning", text: "\u505C\u6B62" });
    this.stopBtn.onclick = () => this.active.agent.stop();
    this.sendBtn = btns.createEl("button", { cls: "mod-cta", text: "\u53D1\u9001" });
    this.sendBtn.onclick = () => void this.onSend();
    this.refreshProviders();
    this.refreshContext();
    this.refreshRunState();
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refreshContext()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.refreshContext()));
    this.registerInterval(window.setInterval(() => {
      if (this.sessions.some((s) => s.state === "running")) this.refreshRunState();
    }, 1e3));
  }
  onClose() {
    for (const s of this.sessions) s.agent.stop();
    return Promise.resolve();
  }
  iconButton(parent, icon, tip, onClick) {
    const b = parent.createDiv({ cls: "clickable-icon", attr: { "aria-label": tip } });
    (0, import_obsidian10.setIcon)(b, icon);
    b.onclick = onClick;
    return b;
  }
  /** 三个跳动的点，表示正在运行 */
  renderDots(el) {
    el.addClass("aiac-dots");
    for (let i = 0; i < 3; i++) el.createSpan();
  }
  // ---------- 多对话标签 ----------
  createSession(agent, el) {
    const s = {
      id: this.nextId++,
      title: "\u65B0\u5BF9\u8BDD",
      renamed: false,
      agent: agent ?? new Agent(this.plugin.tools, () => this.plugin.settings.allowSubAgents, () => this.plugin.settings.contextBudget),
      el: el ?? createDiv({ cls: "aiac-messages" }),
      tabEl: null,
      thinkingEl: null,
      state: "idle",
      status: "",
      startedAt: 0,
      endedAt: 0,
      toolCount: 0,
      unread: false,
      queued: /* @__PURE__ */ new Map(),
      sendNowId: null
    };
    this.sessionsEl.appendChild(s.el);
    if (!el) this.renderWelcome(s);
    this.sessions.push(s);
    return s;
  }
  switchTo(s) {
    this.active = s;
    s.unread = false;
    for (const x of this.sessions) x.el.toggle(x === s);
    this.renderTabs();
    if (this.runbarEl) this.refreshRunState();
    this.scroll(s);
  }
  closeSession(s) {
    if (s.agent.running) s.agent.stop();
    s.el.remove();
    const idx = this.sessions.indexOf(s);
    this.sessions.splice(idx, 1);
    if (!this.sessions.length) this.createSession();
    if (this.active === s) this.switchTo(this.sessions[Math.min(idx, this.sessions.length - 1)]);
    else this.renderTabs();
  }
  /** 标签栏：每个对话一个标签，末尾是“新对话”按钮 */
  renderTabs() {
    this.tabsEl.empty();
    const list = this.tabsEl.createDiv({ cls: "aiac-tabs-list" });
    for (const s of this.sessions) {
      const tab = list.createDiv({ cls: `aiac-tab is-${s.state}` + (s === this.active ? " is-active" : "") + (s.unread ? " is-unread" : "") });
      tab.createSpan({ cls: "aiac-tab-dot" });
      const title = tab.createSpan({ cls: "aiac-tab-title", text: s.title });
      tab.setAttr("aria-label", `${s.title}${s.state === "idle" ? "" : " \xB7 " + STATE_TEXT[s.state]}\uFF08\u53CC\u51FB\u91CD\u547D\u540D\uFF09`);
      tab.onclick = () => this.switchTo(s);
      tab.ondblclick = (e) => {
        e.stopPropagation();
        this.renameSession(s, title);
      };
      const x = tab.createSpan({ cls: "aiac-tab-close", attr: { "aria-label": s.agent.running ? "\u505C\u6B62\u5E76\u5173\u95ED" : "\u5173\u95ED" } });
      (0, import_obsidian10.setIcon)(x, "x");
      x.onclick = (e) => {
        e.stopPropagation();
        this.closeSession(s);
      };
      s.tabEl = tab;
    }
    this.active.tabEl?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const add = this.tabsEl.createDiv({ cls: "aiac-tab aiac-tab-new", attr: { "aria-label": "\u65B0\u5F00\u4E00\u4E2A\u5BF9\u8BDD\uFF0C\u53EF\u4E0E\u5176\u4ED6\u6B63\u5728\u8FD0\u884C\u7684\u5BF9\u8BDD\u540C\u65F6\u6267\u884C" } });
    (0, import_obsidian10.setIcon)(add.createSpan({ cls: "aiac-tab-new-icon" }), "plus");
    add.createSpan({ text: "\u65B0\u5BF9\u8BDD" });
    add.onclick = () => this.newChat();
  }
  /** 在标签上就地重命名：回车或失焦保存，Esc 取消 */
  renameSession(s, titleEl) {
    const input = createEl("input", { type: "text", cls: "aiac-tab-rename", value: s.title });
    titleEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v) {
        s.title = v;
        s.renamed = true;
      }
      this.renderTabs();
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) finish(true);
      else if (e.key === "Escape") finish(false);
    };
    input.onblur = () => finish(true);
    input.onclick = (e) => e.stopPropagation();
  }
  /** 输入框上方的运行状态条和发送按钮，跟随当前标签 */
  refreshRunState() {
    const s = this.active;
    const bar = this.runbarEl;
    bar.empty();
    bar.className = `aiac-runbar is-${s.state}`;
    const elapsed = formatElapsed((s.state === "running" ? Date.now() : s.endedAt) - s.startedAt);
    if (s.state !== "idle") {
      const icon = bar.createSpan({ cls: "aiac-runbar-icon" });
      if (s.state === "running") this.renderDots(icon);
      else (0, import_obsidian10.setIcon)(icon, s.state === "done" ? "check-circle" : s.state === "error" ? "x-circle" : "pause-circle");
      bar.createSpan({ cls: "aiac-runbar-text", text: s.state === "running" ? s.status || "\u8FD0\u884C\u4E2D\u2026" : STATE_TEXT[s.state] });
      const parts = [elapsed];
      if (s.toolCount) parts.push(`\u8C03\u7528 ${s.toolCount} \u6B21\u5DE5\u5177`);
      if (s.state === "done" && s.status) parts.push(s.status);
      bar.createSpan({ cls: "aiac-runbar-meta", text: parts.join(" \xB7 ") });
    }
    const others = this.sessions.filter((x) => x !== s && x.state === "running").length;
    if (others) bar.createSpan({ cls: "aiac-runbar-others", text: `\u53E6\u6709 ${others} \u4E2A\u5BF9\u8BDD\u5728\u540E\u53F0\u8FD0\u884C` });
    bar.toggle(s.state !== "idle" || others > 0);
    const r = s.agent.running;
    this.stopBtn.toggle(r);
    this.sendBtn.setText(r ? "\u6392\u961F" : "\u53D1\u9001");
    this.sendBtn.setAttr("aria-label", r ? "\u52A0\u5165\u8FD9\u4E2A\u5BF9\u8BDD\u7684\u6392\u961F\uFF1A\u5F53\u524D\u8FD9\u4E00\u6B65\u5B8C\u6210\u540E\u9001\u8FBE" : "\u53D1\u9001\uFF08Enter\uFF09");
    this.inputEl.setAttr("placeholder", r ? "\u4EFB\u52A1\u8FD0\u884C\u4E2D\u2026\u8F93\u5165\u8865\u5145\u8BF4\u660E\uFF0C\u4F1A\u6392\u961F\u5E76\u5728\u5F53\u524D\u6B65\u9AA4\u5B8C\u6210\u540E\u9001\u8FBE\u8FD9\u4E2A\u5BF9\u8BDD" : "\u544A\u8BC9 Agent \u4F60\u60F3\u5BF9\u7B14\u8BB0\u505A\u4EC0\u4E48\u2026\uFF08Enter \u53D1\u9001\uFF0CShift+Enter \u6362\u884C\uFF09");
    this.renderQueue();
    if (s.tabEl && s.state === "running") s.tabEl.setAttr("aria-label", `${s.title} \xB7 \u8FD0\u884C\u4E2D ${elapsed}`);
  }
  setSessionState(s, state) {
    s.state = state;
    if (state === "running") {
      s.startedAt = Date.now();
      s.toolCount = 0;
      s.status = "";
    } else s.endedAt = Date.now();
    if (state !== "running" && s !== this.active) {
      s.unread = true;
      new import_obsidian10.Notice(`\u5BF9\u8BDD\u300C${s.title}\u300D${STATE_TEXT[state]}`);
    }
    this.updateThinking(s);
    this.renderTabs();
    this.refreshRunState();
  }
  setStatus(s, text) {
    s.status = text;
    this.updateThinking(s);
    if (s === this.active) this.refreshRunState();
  }
  /** 消息末尾的“正在思考”动画，运行结束后移除 */
  updateThinking(s) {
    if (s.state !== "running") {
      s.thinkingEl?.remove();
      s.thinkingEl = null;
      return;
    }
    if (!s.thinkingEl) {
      s.thinkingEl = createDiv({ cls: "aiac-thinking" });
      this.renderDots(s.thinkingEl.createSpan());
      s.thinkingEl.createSpan({ cls: "aiac-thinking-text" });
    }
    s.thinkingEl.querySelector(".aiac-thinking-text").setText(s.status || "\u601D\u8003\u4E2D\u2026");
    s.el.appendChild(s.thinkingEl);
    this.scroll(s);
  }
  /** 用于挪动面板位置时保留对话：交出所有空闲的标签 */
  takeSessions() {
    return this.sessions.filter((s) => s.agent.messages.length && !s.agent.running).map((s) => {
      s.el.detach();
      return { agent: s.agent, el: s.el, title: s.title };
    });
  }
  restoreSessions(list) {
    if (!list.length) return;
    for (const s of this.sessions) s.el.remove();
    this.sessions = [];
    for (const x of list) {
      const s = this.createSession(x.agent, x.el);
      s.title = x.title;
      s.state = "done";
    }
    this.switchTo(this.sessions[this.sessions.length - 1]);
  }
  // ---------- 设置同步 ----------
  /** 同步底部的权限模式下拉框，并在提示中列出已授权的操作 */
  refreshPermissionMode() {
    if (!this.modeSelect) return;
    const s = this.plugin.settings;
    this.modeSelect.value = s.confirmMode;
    const granted = s.grantedPermissions.map((k) => PERMISSION_LABELS[k]);
    const tips = {
      manual: "\u624B\u52A8\u786E\u8BA4\uFF1A\u6BCF\u6B21\u64CD\u4F5C\u90FD\u5F39\u7A97\u8BE2\u95EE",
      grant: `\u6309\u6388\u6743\u6267\u884C\uFF1A${granted.length ? "\u4EE5\u4E0B\u64CD\u4F5C\u76F4\u63A5\u6267\u884C\u2014\u2014" + granted.join("\u3001") : "\u5C1A\u672A\u6388\u6743\u4EFB\u4F55\u64CD\u4F5C"}\uFF1B\u5176\u4F59\u4ECD\u5F39\u7A97\u8BE2\u95EE\u3002\u53EF\u5728\u8BBE\u7F6E\u4E2D\u8C03\u6574`,
      auto: "\u81EA\u52A8\u6267\u884C\uFF1A\u6240\u6709\u64CD\u4F5C\u76F4\u63A5\u6267\u884C\uFF0C\u4E0D\u518D\u8BE2\u95EE\uFF08\u4ECD\u53EF\u64A4\u9500\uFF09"
    };
    this.modeSelect.setAttr("aria-label", tips[s.confirmMode]);
    this.modeSelect.toggleClass("is-auto", s.confirmMode === "auto");
  }
  refreshProviders() {
    if (!this.providerSelect) return;
    this.providerSelect.empty();
    const s = this.plugin.settings;
    for (const p of s.providers) this.providerSelect.createEl("option", { value: p.id, text: `${p.name} \xB7 ${p.model || "?"}` });
    const active = this.plugin.activeProvider();
    if (active) this.providerSelect.value = active.id;
    if (!s.providers.length) this.providerSelect.createEl("option", { text: "\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u6DFB\u52A0\u63D0\u4F9B\u5546", value: "" });
  }
  refreshContext() {
    if (!this.ctxEl) return;
    this.ctxEl.empty();
    const ctx = this.plugin.editorContext();
    const chip = this.ctxEl.createDiv({ cls: "aiac-chip" + (this.includeContext ? "" : " is-off") });
    (0, import_obsidian10.setIcon)(chip.createSpan(), "file-text");
    chip.createSpan({ text: ctx.file ? ctx.file.basename : "\u672A\u6253\u5F00\u7B14\u8BB0" });
    if (ctx.selection) chip.createSpan({ cls: "aiac-chip-sel", text: ` \xB7 \u9009\u4E2D ${ctx.selection.length} \u5B57` });
    chip.setAttr("aria-label", this.includeContext ? "\u70B9\u51FB\uFF1A\u4E0D\u628A\u5F53\u524D\u7B14\u8BB0\u4F5C\u4E3A\u4E0A\u4E0B\u6587" : "\u70B9\u51FB\uFF1A\u628A\u5F53\u524D\u7B14\u8BB0\u4F5C\u4E3A\u4E0A\u4E0B\u6587");
    chip.onclick = () => {
      this.includeContext = !this.includeContext;
      this.refreshContext();
    };
  }
  // ---------- 附件 ----------
  /** 读取并解析用户选择的文件；不支持的文件给出提示后跳过 */
  async addFiles(files, fromFolder = false) {
    let list = files;
    if (fromFolder) {
      list = files.filter((f) => {
        const path = f.webkitRelativePath || f.name;
        if (path.split("/").some((seg) => seg.startsWith("."))) return false;
        const ext = extOf(f.name);
        return isImageExt(ext) || isDocumentExt(ext) || !/^(zip|gz|tar|7z|rar|exe|dmg|bin|dll|so|mp3|mp4|mov|wav|woff2?|ttf|otf|ico|doc|ppt|xls)$/.test(ext);
      });
      if (!list.length) {
        new import_obsidian10.Notice("\u6587\u4EF6\u5939\u91CC\u6CA1\u6709\u53EF\u4EE5\u8BFB\u53D6\u7684\u6587\u4EF6");
        return;
      }
      if (list.length > MAX_FOLDER_FILES) {
        new import_obsidian10.Notice(`\u6587\u4EF6\u5939\u4E2D\u6587\u4EF6\u8FC7\u591A\uFF0C\u53EA\u8BFB\u53D6\u524D ${MAX_FOLDER_FILES} \u4E2A`);
        list = list.slice(0, MAX_FOLDER_FILES);
      }
    }
    const notice = new import_obsidian10.Notice(`\u6B63\u5728\u8BFB\u53D6 ${list.length} \u4E2A\u6587\u4EF6\u2026`, 0);
    const failed = [];
    for (const f of list) {
      try {
        const name = fromFolder && f.webkitRelativePath || f.name || "\u7C98\u8D34\u7684\u56FE\u7247.png";
        this.attachments.push(await parseAttachment(name, await f.arrayBuffer()));
      } catch (e) {
        failed.push(e.message);
      }
      this.renderAttachments();
    }
    notice.hide();
    if (failed.length) new import_obsidian10.Notice(failed.slice(0, 5).join("\n") + (failed.length > 5 ? `
\u2026\u7B49 ${failed.length} \u4E2A\u6587\u4EF6\u65E0\u6CD5\u8BFB\u53D6` : ""), 8e3);
  }
  renderAttachments() {
    this.attachEl.empty();
    for (const a of this.attachments) {
      const chip = this.attachEl.createDiv({ cls: "aiac-chip aiac-attachment" });
      if (a.image) chip.createEl("img", { attr: { src: `data:${a.image.mediaType};base64,${a.image.data}` } });
      else (0, import_obsidian10.setIcon)(chip.createSpan(), extOf(a.name) === "pdf" ? "file-text" : "file");
      chip.createSpan({ text: a.name, attr: { "aria-label": `${a.name} \xB7 ${(a.size / 1024).toFixed(0)} KB` } });
      const x = chip.createSpan({ cls: "aiac-chip-remove", attr: { "aria-label": "\u79FB\u9664" } });
      (0, import_obsidian10.setIcon)(x, "x");
      x.onclick = () => {
        this.attachments = this.attachments.filter((b) => b !== a);
        this.renderAttachments();
      };
    }
  }
  setInput(text) {
    this.inputEl.value = text;
    this.inputEl.focus();
  }
  /** 新建对话：当前对话还是空的就直接用它，否则开一个新标签 */
  newChat() {
    const s = this.active;
    if (!s.agent.messages.length && !s.agent.running) {
      this.inputEl?.focus();
      return;
    }
    if (this.sessions.length >= MAX_SESSIONS) {
      const idle = this.sessions.find((x) => !x.agent.running && x !== s);
      if (!idle) {
        new import_obsidian10.Notice(`\u6700\u591A\u540C\u65F6\u4FDD\u7559 ${MAX_SESSIONS} \u4E2A\u5BF9\u8BDD\uFF0C\u8BF7\u5148\u5173\u95ED\u4E00\u4E9B`);
        return;
      }
      this.closeSession(idle);
    }
    this.switchTo(this.createSession());
    this.inputEl?.focus();
  }
  renderWelcome(s) {
    const w = s.el.createDiv({ cls: "aiac-welcome" });
    w.createEl("h4", { text: "\u{1F44B} \u6211\u662F\u4F60\u7684\u7B14\u8BB0\u52A9\u624B" });
    w.createEl("p", { text: "\u6211\u53EF\u4EE5\u8BFB\u53D6\u3001\u641C\u7D22\u3001\u65B0\u5EFA\u548C\u4FEE\u6539\u4ED3\u5E93\u91CC\u7684\u7B14\u8BB0\u3002\u8BD5\u8BD5\uFF1A" });
    const list = w.createDiv({ cls: "aiac-quick" });
    for (const q of QUICK_PROMPTS) {
      const b = list.createEl("button", { text: q.label });
      b.onclick = () => this.setInput(q.text);
    }
  }
  buildUserMessage(text, attachments) {
    const max = this.plugin.settings.maxReadChars;
    const docs = attachments.filter((a) => a.kind === "text").map((a) => {
      const t = a.text ?? "";
      const body = t.length > max ? t.slice(0, max) + `

\u2026[\u5185\u5BB9\u8FC7\u957F\uFF0C\u5DF2\u622A\u65AD\uFF0C\u5171 ${t.length} \u5B57\u7B26]` : t;
      return `<attachment name="${a.name}">
${body}
</attachment>`;
    });
    const images = attachments.filter((a) => a.kind === "image").map((a) => a.name);
    if (docs.length || images.length) {
      const head = images.length ? `\uFF08\u7528\u6237\u9644\u5E26\u4E86 ${images.length} \u5F20\u56FE\u7247\uFF1A${images.join("\u3001")}\uFF09
` : "";
      text = `${text || "\u8BF7\u67E5\u770B\u6211\u6DFB\u52A0\u7684\u9644\u4EF6\u3002"}

${head}${docs.join("\n\n")}`.trimEnd();
    }
    if (!this.includeContext) return text;
    const ctx = this.plugin.editorContext();
    const parts = [];
    if (ctx.file) parts.push(`\u5F53\u524D\u6253\u5F00\u7684\u7B14\u8BB0\uFF1A${ctx.file.path}`);
    if (ctx.selection) parts.push(`\u7528\u6237\u9009\u4E2D\u7684\u6587\u672C\uFF1A
<selection>
${ctx.selection}
</selection>`);
    if (!parts.length) return text;
    return `${text}

<context>
${parts.join("\n")}
</context>`;
  }
  systemPrompt() {
    const now = /* @__PURE__ */ new Date();
    const p = this.plugin.activeProvider();
    return `${this.plugin.settings.systemPrompt}

\u73AF\u5883\u4FE1\u606F\uFF1A\u4ED3\u5E93\u540D\u300C${this.app.vault.getName()}\u300D\uFF1B\u5F53\u524D\u65F6\u95F4 ${now.toLocaleString()}\uFF1B\u4F60\u662F\u901A\u8FC7 ${p?.name ?? "?"} \u7684 API \u8C03\u7528\u7684\u6A21\u578B\u300C${p?.model ?? "?"}\u300D\uFF08\u7528\u6237\u95EE\u8D77\u4F60\u662F\u4EC0\u4E48\u6A21\u578B\u65F6\uFF0C\u636E\u6B64\u56DE\u7B54\uFF09\u3002`;
  }
  /** 当前模型提供商（带 API key）；没配置好时提示并返回 null */
  provider() {
    const configured = this.plugin.activeProvider();
    const provider = configured ? withApiKey(this.app, configured) : void 0;
    if (!provider) {
      new import_obsidian10.Notice("\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u6DFB\u52A0\u6A21\u578B\u63D0\u4F9B\u5546");
      return null;
    }
    if (!provider.apiKey && !/localhost|127\.0\.0\.1/.test(provider.baseUrl)) {
      new import_obsidian10.Notice(`\u300C${provider.name}\u300D\u8FD8\u6CA1\u6709\u586B\u5199 API Key`);
      return null;
    }
    return provider;
  }
  /** 输入只归属当前选中的对话：它在运行时排队，否则直接开始 */
  async onSend() {
    const text = this.inputEl.value.trim();
    if (!text && !this.attachments.length) return;
    const s = this.active;
    if (s.agent.running) {
      this.enqueue(s, text);
      return;
    }
    if (!this.provider()) return;
    s.el.querySelector(".aiac-welcome")?.remove();
    const attachments = this.attachments;
    this.attachments = [];
    this.renderAttachments();
    this.inputEl.value = "";
    if (!s.renamed && !s.agent.messages.length) {
      const t = (text || attachments[0]?.name || "").replace(/\s+/g, " ");
      s.title = (t.length > 40 ? t.slice(0, 40) + "\u2026" : t) || "\u65B0\u5BF9\u8BDD";
    }
    this.renderUser(s, text, attachments);
    await this.runAgent(s, this.buildUserMessage(text, attachments), attachments.flatMap((a) => a.image ? [a.image] : []));
  }
  /** 在对话 s 中运行一轮 Agent */
  async runAgent(s, content, images) {
    const provider = this.provider();
    if (!provider) return;
    this.setSessionState(s, "running");
    const toolEls = /* @__PURE__ */ new Map();
    let state = "done";
    try {
      await s.agent.run(provider, this.systemPrompt(), content, this.plugin.settings.maxSteps, {
        onAssistant: (t, meta) => void this.renderAssistant(s, t, meta),
        onToolStart: (c) => {
          s.toolCount++;
          toolEls.set(c.id, this.renderToolStart(s, s.el, c));
        },
        onToolEnd: (c, r) => this.renderToolEnd(s, toolEls.get(c.id), c, r),
        onStatus: (t) => this.setStatus(s, t),
        onSubAgent: (c, i, e) => this.renderSubAgent(s, toolEls.get(c.id), i, e),
        onQueueDelivered: (ids) => this.markDelivered(s, ids),
        onCompacted: (r) => this.renderCompacted(s, r)
      }, images);
      if (/已停止/.test(s.status)) state = "stopped";
      else if (!/最大步骤/.test(s.status)) s.status = "";
    } catch (e) {
      this.renderError(s, e.message);
      s.status = "";
      state = "error";
    } finally {
      const next = this.takeSendNow(s);
      if (!next) this.returnQueue(s);
      this.setSessionState(s, state);
      if (next) void this.runAgent(s, next.content, next.images ?? []);
    }
  }
  /** 对话里的一条分隔提示：较早的历史已压缩 */
  renderCompacted(s, r) {
    const k = (n) => n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n);
    const el = s.el.createDiv({ cls: "aiac-compacted" });
    (0, import_obsidian10.setIcon)(el.createSpan({ cls: "aiac-compacted-icon" }), "fold-vertical");
    el.createSpan({
      text: r.mode === "summary" ? `\u8F83\u65E9\u7684\u5BF9\u8BDD\u5DF2\u538B\u7F29\u6210\u6458\u8981\uFF08\u7EA6 ${k(r.before)} \u2192 ${k(r.after)} token\uFF09` : `\u5DF2\u7CBE\u7B80\u8F83\u65E9\u7684\u5DE5\u5177\u7ED3\u679C\u548C\u9644\u4EF6\uFF08\u7EA6 ${k(r.before)} \u2192 ${k(r.after)} token\uFF09`
    });
    el.setAttr("aria-label", "\u5BF9\u8BDD\u8FC7\u957F\u65F6\u81EA\u52A8\u538B\u7F29\uFF0C\u4EE5\u51CF\u5C11\u6BCF\u6B21\u8BF7\u6C42\u7684 token\u3001\u907F\u514D\u89E6\u53D1\u9650\u6D41\u3002\u53EF\u5728\u8BBE\u7F6E\u4E2D\u8C03\u6574\u9608\u503C");
    this.scroll(s);
  }
  // ---------- 消息排队 ----------
  /** 当前对话运行中发送的消息：显示在对话里并排队，当前这一步完成后送达模型 */
  enqueue(s, text) {
    const attachments = this.attachments;
    this.attachments = [];
    this.renderAttachments();
    this.inputEl.value = "";
    const id = Math.random().toString(36).slice(2, 10);
    const el = this.renderUser(s, text, attachments);
    el.addClass("is-queued");
    el.createDiv({ cls: "aiac-queued-badge", text: "\u6392\u961F\u4E2D \xB7 \u5F53\u524D\u6B65\u9AA4\u5B8C\u6210\u540E\u9001\u8FBE" });
    s.queued.set(id, { text, el });
    s.agent.enqueue({ id, content: this.buildUserMessage(text, attachments), images: attachments.flatMap((a) => a.image ? [a.image] : []) });
    this.renderQueue();
  }
  markDelivered(s, ids) {
    for (const id of ids) {
      const q = s.queued.get(id);
      if (!q) continue;
      q.el.removeClass("is-queued");
      q.el.querySelector(".aiac-queued-badge")?.remove();
      s.queued.delete(id);
    }
    if (s === this.active) this.renderQueue();
  }
  cancelQueued(s, id) {
    if (!s.agent.cancelQueued(id)) return;
    const q = s.queued.get(id);
    q?.el.remove();
    s.queued.delete(id);
    if (q && s === this.active && !this.inputEl.value.trim()) this.inputEl.value = q.text;
    this.renderQueue();
  }
  /** 排队消息的“发送”：停下当前任务，停下后立即把这条作为新需求执行 */
  sendNow(s, id) {
    if (!s.agent.running || !s.queued.has(id)) return;
    s.sendNowId = id;
    s.agent.stop();
    this.setStatus(s, "\u6B63\u5728\u505C\u6B62\u5F53\u524D\u4EFB\u52A1\uFF0C\u505C\u4E0B\u540E\u7ACB\u5373\u53D1\u9001\u65B0\u9700\u6C42\u2026");
    this.renderQueue();
  }
  /** 取出要立即发送的那条；其余排队消息继续排在新任务后面 */
  takeSendNow(s) {
    const id = s.sendNowId;
    s.sendNowId = null;
    if (!id) return null;
    const left = s.agent.takeQueue();
    const next = left.find((m) => m.id === id) ?? null;
    for (const m of left) if (m !== next) s.agent.enqueue(m);
    if (!next) return null;
    const el = s.queued.get(id)?.el;
    this.markDelivered(s, [id]);
    if (el) s.el.appendChild(el);
    return next;
  }
  /** 任务结束（停止、出错或达到步骤上限）时还没送达的消息退回输入框 */
  returnQueue(s) {
    const left = s.agent.takeQueue();
    if (!left.length) return;
    const texts = left.map((m) => s.queued.get(m.id)?.text ?? "").filter(Boolean);
    for (const m of left) {
      s.queued.get(m.id)?.el.remove();
      s.queued.delete(m.id);
    }
    if (s === this.active && !this.inputEl.value.trim()) {
      this.inputEl.value = texts.join("\n\n");
      new import_obsidian10.Notice("\u4EFB\u52A1\u5DF2\u7ED3\u675F\uFF0C\u6392\u961F\u4E2D\u7684\u6D88\u606F\u5DF2\u9000\u56DE\u8F93\u5165\u6846");
    } else if (texts.length) {
      new import_obsidian10.Notice(`\u5BF9\u8BDD\u300C${s.title}\u300D\u7ED3\u675F\u65F6\u6709 ${texts.length} \u6761\u6392\u961F\u6D88\u606F\u672A\u9001\u8FBE\uFF1A
${texts.join("\n").slice(0, 200)}`, 1e4);
    }
  }
  /** 输入框上方的排队列表，可逐条撤回 */
  renderQueue() {
    const s = this.active;
    this.queueEl.empty();
    this.queueEl.toggle(s.queued.size > 0);
    if (!s.queued.size) return;
    this.queueEl.createDiv({ cls: "aiac-queue-head", text: `\u6392\u961F\u4E2D ${s.queued.size} \u6761 \xB7 \u5F53\u524D\u6B65\u9AA4\u5B8C\u6210\u540E\u4F9D\u6B21\u9001\u8FBE\uFF1B\u70B9\u300C\u53D1\u9001\u300D\u5219\u505C\u4E0B\u5F53\u524D\u4EFB\u52A1\uFF0C\u7ACB\u5373\u4F5C\u4E3A\u65B0\u9700\u6C42\u6267\u884C` });
    for (const [id, q] of s.queued) {
      const row = this.queueEl.createDiv({ cls: "aiac-queue-item" });
      (0, import_obsidian10.setIcon)(row.createSpan({ cls: "aiac-queue-icon" }), "clock");
      row.createSpan({ cls: "aiac-queue-text", text: q.text || "\uFF08\u9644\u4EF6\uFF09" });
      const now = row.createEl("button", { cls: "aiac-queue-send", text: s.sendNowId === id ? "\u53D1\u9001\u4E2D\u2026" : "\u53D1\u9001" });
      now.setAttr("aria-label", "\u505C\u4E0B\u5F53\u524D\u4EFB\u52A1\uFF0C\u7ACB\u5373\u628A\u8FD9\u6761\u4F5C\u4E3A\u65B0\u9700\u6C42\u53D1\u9001");
      now.disabled = s.sendNowId !== null;
      now.onclick = () => this.sendNow(s, id);
      const x = row.createSpan({ cls: "aiac-chip-remove", attr: { "aria-label": "\u64A4\u56DE\u8FD9\u6761\u6D88\u606F" } });
      (0, import_obsidian10.setIcon)(x, "x");
      x.onclick = () => this.cancelQueued(s, id);
    }
  }
  // ---------- 消息渲染 ----------
  scroll(s) {
    if (s.thinkingEl && s.el.lastElementChild !== s.thinkingEl) s.el.appendChild(s.thinkingEl);
    s.el.scrollTop = s.el.scrollHeight;
  }
  renderUser(s, text, attachments = []) {
    const el = s.el.createDiv({ cls: "aiac-msg aiac-user" });
    if (text) el.createDiv({ text });
    if (attachments.length) {
      const box = el.createDiv({ cls: "aiac-attachments" });
      for (const a of attachments) {
        if (a.image) box.createEl("img", { cls: "aiac-user-image", attr: { src: `data:${a.image.mediaType};base64,${a.image.data}`, alt: a.name } });
        else {
          const chip = box.createDiv({ cls: "aiac-chip" });
          (0, import_obsidian10.setIcon)(chip.createSpan(), "paperclip");
          chip.createSpan({ text: a.name });
        }
      }
    }
    this.scroll(s);
    return el;
  }
  async renderAssistant(s, text, meta) {
    const el = s.el.createDiv({ cls: "aiac-msg aiac-assistant" });
    this.scroll(s);
    await import_obsidian10.MarkdownRenderer.render(this.app, text, el, this.plugin.editorContext().file?.path ?? "", this);
    if (meta?.model || meta?.usage?.input) {
      const parts = [];
      if (meta.model) parts.push(meta.model);
      if (meta.usage?.input != null) parts.push(`\u8F93\u5165 ${meta.usage.input} / \u8F93\u51FA ${meta.usage.output ?? "?"} tokens`);
      el.createDiv({ cls: "aiac-meta", text: parts.join(" \xB7 "), attr: { "aria-label": "\u7531 API \u8FD4\u56DE\u7684\u5B9E\u9645\u6A21\u578B\u540D\u4E0E\u7528\u91CF" } });
    }
    const copy = el.createDiv({ cls: "aiac-copy clickable-icon", attr: { "aria-label": "\u590D\u5236" } });
    (0, import_obsidian10.setIcon)(copy, "copy");
    copy.onclick = () => {
      void navigator.clipboard.writeText(text).then(() => new import_obsidian10.Notice("\u5DF2\u590D\u5236"));
    };
    this.scroll(s);
  }
  renderError(s, msg) {
    const el = s.el.createDiv({ cls: "aiac-msg aiac-error" });
    el.setText("\u26A0\uFE0F " + msg);
    this.scroll(s);
  }
  summarizeArgs(call) {
    try {
      const a = JSON.parse(call.arguments || "{}");
      const s = (k) => {
        const v = a[k];
        return typeof v === "string" ? v : "";
      };
      if (Array.isArray(a.tasks)) return `${a.tasks.length} \u4E2A\u5B50\u4EFB\u52A1\u5E76\u884C`;
      if (s("path") && s("new_path")) return `${s("path")} \u2192 ${s("new_path")}`;
      if (s("app")) return s("target") ? `${s("app")} \xB7 ${s("target")}` : s("app");
      if (s("id") && typeof a.enabled === "boolean") return `${s("id")} \u2192 ${a.enabled ? "\u542F\u7528" : "\u505C\u7528"}`;
      return s("path") || s("query") || s("folder") || s("command") || s("target") || s("id") || s("tab");
    } catch {
      return "";
    }
  }
  renderToolStart(s, parent, call) {
    const delegate = call.name === DELEGATE_TOOL;
    const el = parent.createDiv({ cls: "aiac-tool" + (WRITE_TOOLS.has(call.name) ? " is-write" : "") + (delegate ? " is-delegate" : "") });
    const head = el.createDiv({ cls: "aiac-tool-head" });
    const icon = head.createSpan({ cls: "aiac-tool-icon" });
    (0, import_obsidian10.setIcon)(icon, delegate ? "users" : "loader");
    head.createSpan({ cls: "aiac-tool-name", text: TOOL_LABELS[call.name] ?? call.name });
    head.createSpan({ cls: "aiac-tool-arg", text: delegate ? "" : this.summarizeArgs(call) });
    if (delegate) this.renderDelegateCard(el, head, call);
    this.scroll(s);
    return el;
  }
  /** “派出子 Agent”卡片：标题行显示总进度，可折叠；每个子任务一行，先按参数列出全部标题 */
  renderDelegateCard(el, head, call) {
    let tasks = [];
    try {
      const a = JSON.parse(call.arguments || "{}");
      if (Array.isArray(a.tasks)) tasks = a.tasks;
    } catch {
    }
    tasks = tasks.filter((t) => t && typeof t.instructions === "string" && t.instructions.trim());
    head.createSpan({ cls: "aiac-delegate-progress", text: `0 / ${tasks.length} \u5B8C\u6210` });
    const chevron = head.createSpan({ cls: "aiac-chevron" });
    (0, import_obsidian10.setIcon)(chevron, "chevron-down");
    const box = el.createDiv({ cls: "aiac-subagents" });
    head.addClass("is-clickable");
    head.setAttr("aria-label", "\u70B9\u51FB\u6298\u53E0 / \u5C55\u5F00\u5B50\u4EFB\u52A1");
    head.onclick = () => el.toggleClass("is-collapsed", !el.hasClass("is-collapsed"));
    tasks.forEach((t, i) => {
      const title = typeof t.title === "string" && t.title.trim() ? t.title.trim() : `\u5B50\u4EFB\u52A1 ${i + 1}`;
      this.createSubRow(box, i, title, String(t.instructions));
    });
  }
  /** 一个子 Agent 的行：标题行常驻（序号、标题、实时状态、用时），点击展开指令、工具调用和报告 */
  createSubRow(box, index, title, instructions) {
    const row = box.createDiv({ cls: "aiac-sub is-waiting is-collapsed", attr: { "data-index": String(index) } });
    const head = row.createDiv({ cls: "aiac-sub-head" });
    const chevron = head.createSpan({ cls: "aiac-chevron" });
    (0, import_obsidian10.setIcon)(chevron, "chevron-right");
    const icon = head.createSpan({ cls: "aiac-sub-icon" });
    (0, import_obsidian10.setIcon)(icon, "circle");
    head.createSpan({ cls: "aiac-sub-index", text: `#${index + 1}` });
    head.createSpan({ cls: "aiac-sub-title", text: title, attr: { "aria-label": title } });
    head.createSpan({ cls: "aiac-sub-status", text: "\u7B49\u5F85\u4E2D" });
    head.createSpan({ cls: "aiac-sub-time" });
    head.onclick = () => row.toggleClass("is-collapsed", !row.hasClass("is-collapsed"));
    const body = row.createDiv({ cls: "aiac-sub-body" });
    const ins = body.createDiv({ cls: "aiac-sub-instructions" });
    ins.createSpan({ cls: "aiac-sub-label", text: "\u6307\u4EE4" });
    ins.createDiv({ text: instructions });
    body.createDiv({ cls: "aiac-sub-tools" });
    this.subToolEls.set(row, /* @__PURE__ */ new Map());
    return row;
  }
  /** 在“派出子 Agent”卡片里实时更新每个子 Agent 的进度 */
  renderSubAgent(s, card, index, e) {
    const box = card?.querySelector(".aiac-subagents");
    if (!card || !box) return;
    const row = box.querySelector(`[data-index="${index}"]`) ?? this.createSubRow(box, index, `\u5B50\u4EFB\u52A1 ${index + 1}`, "");
    const tools = this.subToolEls.get(row) ?? /* @__PURE__ */ new Map();
    const status = row.querySelector(".aiac-sub-status");
    const icon = row.querySelector(".aiac-sub-icon");
    switch (e.type) {
      case "start":
        row.removeClass("is-waiting");
        row.addClass("is-running");
        row.dataset.start = String(Date.now());
        row.querySelector(".aiac-sub-title").setText(e.title);
        icon.empty();
        this.renderDots(icon);
        status.setText("\u5F00\u59CB\u2026");
        break;
      case "status":
        status.setText(e.text);
        break;
      case "tool-start":
        s.toolCount++;
        status.setText(`${TOOL_LABELS[e.call.name] ?? e.call.name}\uFF1A${this.summarizeArgs(e.call)}`);
        tools.set(e.call.id, this.renderToolStart(s, row.querySelector(".aiac-sub-tools"), e.call));
        break;
      case "tool-end":
        this.renderToolEnd(s, tools.get(e.call.id), e.call, e.result);
        break;
      case "end": {
        row.removeClass("is-running");
        row.addClass(e.ok ? "is-ok" : "is-error");
        icon.empty();
        icon.removeClass("aiac-dots");
        (0, import_obsidian10.setIcon)(icon, e.ok ? "check-circle" : "x-circle");
        const n = tools.size;
        status.setText(e.ok ? `\u5DF2\u5B8C\u6210${n ? ` \xB7 ${n} \u6B21\u5DE5\u5177\u8C03\u7528` : ""}` : e.text.slice(0, 80));
        row.querySelector(".aiac-sub-time").setText(formatElapsed(Date.now() - Number(row.dataset.start ?? Date.now())));
        if (e.ok && e.text) {
          const report = row.querySelector(".aiac-sub-body")?.createDiv({ cls: "aiac-sub-report" });
          if (report) {
            report.createSpan({ cls: "aiac-sub-label", text: "\u62A5\u544A" });
            void import_obsidian10.MarkdownRenderer.render(this.app, e.text, report.createDiv(), "", this);
          }
        }
        if (!e.ok) row.removeClass("is-collapsed");
        break;
      }
    }
    this.updateDelegateProgress(card);
    if (s === this.active) this.refreshRunState();
    this.scroll(s);
  }
  updateDelegateProgress(card) {
    const rows = card.querySelectorAll(".aiac-sub");
    const done = card.querySelectorAll(".aiac-sub.is-ok").length;
    const failed = card.querySelectorAll(".aiac-sub.is-error").length;
    const running = card.querySelectorAll(".aiac-sub.is-running").length;
    const parts = [`${done} / ${rows.length} \u5B8C\u6210`];
    if (running) parts.push(`${running} \u4E2A\u8FD0\u884C\u4E2D`);
    if (failed) parts.push(`${failed} \u4E2A\u5931\u8D25`);
    card.querySelector(".aiac-delegate-progress")?.setText(parts.join(" \xB7 "));
  }
  renderToolEnd(s, el, call, result) {
    if (!el) return;
    const icon = el.querySelector(".aiac-tool-icon");
    icon.empty();
    const rejected = /用户拒绝/.test(result.output);
    (0, import_obsidian10.setIcon)(icon, result.isError ? "x-circle" : rejected ? "ban" : "check-circle");
    el.addClass(result.isError ? "is-error" : rejected ? "is-rejected" : "is-ok");
    const head = el.querySelector(".aiac-tool-head");
    const c = result.change;
    if (c && c.kind === "write") {
      const st = diffStats(lineDiff(c.before ?? "", c.after ?? ""));
      head.createSpan({ cls: "aiac-tool-stat", text: `+${st.add} \u2212${st.del}` });
    }
    if (c) {
      const undo = head.createEl("button", { cls: "aiac-undo", text: "\u64A4\u9500" });
      undo.onclick = async (ev) => {
        ev.stopPropagation();
        try {
          new import_obsidian10.Notice(await this.plugin.tools.undo(c));
          undo.setText("\u5DF2\u64A4\u9500");
          undo.disabled = true;
          el.addClass("is-undone");
          const what = c.kind === "control" ? `\u4F60\u7684\u64CD\u4F5C\u300C${c.path}\u300D` : `\u4F60\u5BF9 ${c.path} \u7684\u8FD9\u6B21\u4FEE\u6539\u300C${TOOL_LABELS[call.name] ?? call.name}\u300D`;
          s.agent.messages.push({ role: "user", content: `\uFF08\u7CFB\u7EDF\u63D0\u793A\uFF1A\u7528\u6237\u64A4\u9500\u4E86${what}\uFF0C\u5DF2\u6062\u590D\u539F\u72B6\u3002\uFF09` });
        } catch (e) {
          new import_obsidian10.Notice("\u64A4\u9500\u5931\u8D25\uFF1A" + e.message);
        }
      };
      if (c.kind === "write" || c.kind === "move") {
        const open = head.createEl("button", { cls: "aiac-undo", text: "\u6253\u5F00" });
        open.onclick = (ev) => {
          ev.stopPropagation();
          void this.app.workspace.openLinkText(c.path, "", false);
        };
      }
    }
    if (this.plugin.settings.showToolDetails && call.name !== DELEGATE_TOOL) {
      const details = el.createDiv({ cls: "aiac-tool-details" });
      details.hide();
      head.addClass("is-clickable");
      head.onclick = () => details.toggle(!details.isShown());
      if (c && c.kind === "write") renderDiff(details, lineDiff(c.before ?? "", c.after ?? ""));
      else {
        details.createEl("pre", { text: `\u53C2\u6570\uFF1A${call.arguments}` });
        details.createEl("pre", { text: result.output.length > 3e3 ? result.output.slice(0, 3e3) + "\n\u2026" : result.output });
      }
    }
    this.scroll(s);
  }
};

// src/main.ts
var AIAgentPlugin = class extends import_obsidian11.Plugin {
  constructor() {
    super(...arguments);
    /** 用户切换到聊天面板前，最后一次聚焦的 Markdown 编辑器 */
    this.lastMarkdownView = null;
  }
  async onload() {
    await this.loadSettings();
    this.permissions = new PermissionGate(this.app, () => this.settings, () => this.saveSettings());
    this.tools = new VaultTools(this.app, () => this.settings, () => this.editorContext(), this.permissions, this.manifest.id, () => this.markdownView());
    this.registerView(VIEW_TYPE, (leaf) => new AgentView(leaf, this));
    this.addRibbonIcon("bot", "\u6253\u5F00 AI \u5BF9\u8BDD\u9762\u677F", () => void this.activateView());
    this.addSettingTab(new AgentSettingTab(this.app, this));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view instanceof import_obsidian11.MarkdownView) this.lastMarkdownView = leaf.view;
      })
    );
    this.app.workspace.onLayoutReady(() => {
      const v = this.app.workspace.getActiveViewOfType(import_obsidian11.MarkdownView);
      if (v) this.lastMarkdownView = v;
      if (this.settings.appliedPanelPosition !== this.settings.panelPosition && this.app.workspace.getLeavesOfType(VIEW_TYPE).length) {
        void this.relocateView();
      }
    });
    this.addCommand({ id: "open-agent", name: "\u6253\u5F00\u5BF9\u8BDD\u9762\u677F", callback: () => this.activateView() });
    this.addCommand({
      id: "new-chat",
      name: "\u65B0\u5EFA\u5BF9\u8BDD",
      callback: async () => (await this.activateView())?.newChat()
    });
    this.addCommand({
      id: "ask-about-selection",
      name: "\u5BF9\u9009\u4E2D\u6587\u672C\u63D0\u95EE / \u4E0B\u6307\u4EE4",
      editorCallback: async (editor) => {
        const view = await this.activateView();
        view?.refreshContext();
        view?.setInput(editor.getSelection() ? "\u8BF7\u5904\u7406\u6211\u9009\u4E2D\u7684\u6587\u672C\uFF1A" : "");
      }
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!editor.getSelection()) return;
        menu.addItem(
          (item) => item.setTitle("\u53D1\u9001\u7ED9 AI \u52A9\u624B").setIcon("bot").onClick(async () => {
            const view = await this.activateView();
            view?.refreshContext();
            view?.setInput("\u8BF7\u5904\u7406\u6211\u9009\u4E2D\u7684\u6587\u672C\uFF1A");
          })
        );
      })
    );
  }
  onunload() {
  }
  /** 用户最后打开的 Markdown 编辑器（已关闭则为 null） */
  markdownView() {
    const view = this.lastMarkdownView;
    return view && view.file ? view : null;
  }
  editorContext() {
    const view = this.markdownView();
    const file = view?.file ?? this.app.workspace.getActiveFile();
    let selection = "";
    try {
      selection = view?.editor?.getSelection() ?? "";
    } catch {
    }
    return { file, selection };
  }
  activeProvider() {
    const s = this.settings;
    return s.providers.find((p) => p.id === s.activeProviderId) ?? s.providers[0];
  }
  /** 按设置的位置创建一个新的叶子 */
  createLeafForPosition() {
    const ws = this.app.workspace;
    switch (this.settings.panelPosition) {
      case "right-tab":
        return ws.getRightLeaf(false);
      case "left-split":
        return ws.getLeftLeaf(true);
      case "main-split":
        return ws.getLeaf("split", "vertical");
      case "right-split":
      default:
        return ws.getRightLeaf(true);
    }
  }
  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
    if (!leaf) {
      leaf = this.createLeafForPosition();
      if (!leaf) return null;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
      if (this.settings.appliedPanelPosition !== this.settings.panelPosition) {
        this.settings.appliedPanelPosition = this.settings.panelPosition;
        await this.saveData(this.settings);
      }
    }
    await workspace.revealLeaf(leaf);
    return leaf.view instanceof AgentView ? leaf.view : null;
  }
  /** 关闭现有面板并在新位置重新打开（对话内容会保留） */
  async relocateView() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    const oldView = leaves[0]?.view instanceof AgentView ? leaves[0].view : null;
    const sessions = oldView ? oldView.takeSessions() : [];
    for (const l of leaves) l.detach();
    this.settings.appliedPanelPosition = "";
    const view = await this.activateView();
    view?.restoreSessions(sessions);
  }
  async loadSettings() {
    const data = await this.loadData() ?? {};
    this.settings = { ...DEFAULT_SETTINGS, ...data };
    if (!Array.isArray(this.settings.providers)) this.settings.providers = DEFAULT_SETTINGS.providers;
    normalizePermissions(this.settings);
    if (!this.settings.activeProviderId && this.settings.providers[0]) this.settings.activeProviderId = this.settings.providers[0].id;
    if (!this.settings.migratedResponses) {
      for (const p of this.settings.providers) {
        if (p.kind === "openai" && /^https:\/\/api\.openai\.com/.test(p.baseUrl)) p.kind = "openai-responses";
      }
      this.settings.migratedResponses = true;
      await this.saveData(this.settings);
    }
    if (migrateApiKeys(this.app, this.settings.providers)) await this.saveData(this.settings);
  }
  async saveSettings() {
    await this.saveData(this.settings);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof AgentView) {
        leaf.view.refreshProviders();
        leaf.view.refreshPermissionMode();
      }
    }
  }
};
