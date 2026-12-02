const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const ROOT = __dirname;
const PUBLIC_DIR = path.resolve(ROOT, "..", "docs");
const HOST = "127.0.0.1";

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null || process.env[key] === "") {
      process.env[key] = value;
    }
  }
}

loadEnv(path.join(ROOT, ".env"));

const PORT = Number(process.env.PORT) || 3780;
const MODEL = "gemini-4-argon";
const OPENROUTER_MODEL = "google/gemini-4-argon";
const OPENROUTER_API = "https://openrouter.ai/api/v1";
const PUBLIC_SITE = "https://li1050263024-max.github.io/deepseek-chat/";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

function sendJson(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": data.length,
    "Cache-Control": "no-store",
  });
  res.end(data);
}

function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("请求体过大"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("请求不是合法 JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function apiKeyFrom(req) {
  const header = req.headers["x-api-key"];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  return cleanKey(fromHeader || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "");
}

function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  const cleaned = [];
  for (const item of input.slice(-40)) {
    if (!item || typeof item.content !== "string") continue;
    const role =
      item.role === "assistant" || item.role === "system" ? item.role : "user";
    const content = item.content.slice(0, role === "system" ? 60000 : 16000);
    if (!content.trim()) continue;
    cleaned.push({ role, content });
  }
  return cleaned;
}

function toGeminiBody(messages) {
  const system = [];
  const contents = [];
  for (const message of messages) {
    if (message.role === "system") {
      system.push(message.content);
      continue;
    }
    const role = message.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += `\n\n${message.content}`;
    else contents.push({ role, parts: [{ text: message.content }] });
  }
  if (contents.length && contents[0].role === "model") {
    contents.unshift({ role: "user", parts: [{ text: "请开始对话。" }] });
  }
  const body = {
    contents,
    generationConfig: {
      thinkingConfig: { thinkingLevel: "medium" },
    },
  };
  if (system.length) body.systemInstruction = { parts: [{ text: system.join("\n\n") }] };
  return body;
}

function isPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.+$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host === "::1" || host.includes(":")) return true;
  const parts = host.split(".").map((item) => Number(item));
  if (parts.length !== 4 || parts.some((item) => !Number.isInteger(item))) return false;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function cleanKey(value) {
  return String(value || "").trim().replace(/^['"]|['"]$/g, "");
}

function isOpenRouterKey(apiKey) {
  return String(apiKey || "").startsWith("sk-or-");
}

function isOpenRouterHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.+$/, "");
  return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
}

function modelFor(model, openRouter) {
  const trimmed = String(model || "").trim().slice(0, 120);
  if (openRouter && (!trimmed || trimmed === MODEL)) return OPENROUTER_MODEL;
  return trimmed || MODEL;
}

function openRouterPath(pathname) {
  let route = String(pathname || "").replace(/\/+$/, "");
  if (!route || route === "/api" || route === "/api/v1") route = "/api/v1/chat/completions";
  else if (!/\/chat\/completions$/i.test(route)) route = `${route}/chat/completions`;
  return route.replace(/\/{2,}/g, "/");
}

function resolveUpstream(body, apiKey) {
  const requestedModel = String((body && body.model) || process.env.GEMINI_MODEL || MODEL).trim();
  let requested = String((body && body.baseUrl) || process.env.GEMINI_BASE_URL || "").trim();
  if (requested && !/^https?:\/\//i.test(requested)) requested = `https://${requested}`;
  if (!requested && isOpenRouterKey(apiKey)) requested = OPENROUTER_API;
  if (!requested) {
    if (!apiKey.startsWith("AIza")) {
      throw Object.assign(
        new Error("这个密钥是中转站密钥，不能直接发给 Google。请填写中转地址；OpenRouter 密钥以 sk-or- 开头，地址可以留空。"),
        { status: 400 }
      );
    }
    const model = modelFor(requestedModel, false);
    return {
      kind: "gemini",
      hostname: "generativelanguage.googleapis.com",
      path: `/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      model,
      relay: false,
      openRouter: false,
    };
  }
  let url;
  try {
    url = new URL(requested);
  } catch {
    throw Object.assign(new Error("中转地址不是合法网址"), { status: 400 });
  }
  if (url.protocol !== "https:") {
    throw Object.assign(new Error("中转地址需要以 https:// 开头"), { status: 400 });
  }
  if (isPrivateHost(url.hostname)) {
    throw Object.assign(new Error("中转地址不能指向本机或内网"), { status: 400 });
  }
  const openRouter = isOpenRouterHost(url.hostname);
  const model = modelFor(requestedModel, openRouter);
  const route = url.pathname.replace(/\/+$/, "");
  if (url.hostname === "generativelanguage.googleapis.com") {
    if (!apiKey.startsWith("AIza") || isOpenRouterKey(apiKey)) {
      throw Object.assign(
        new Error("OpenRouter 或其他中转密钥不能发给 Google。OpenRouter 请把中转地址留空，或填写 https://openrouter.ai/api/v1"),
        { status: 400 }
      );
    }
    return {
      kind: "gemini",
      hostname: url.hostname,
      path: `/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      model,
      relay: false,
      openRouter: false,
    };
  }
  if (openRouter) {
    return {
      kind: "openai",
      hostname: url.hostname,
      path: `${openRouterPath(route)}${url.search}`,
      model,
      relay: true,
      openRouter: true,
    };
  }
  if (route === "") {
    return {
      kind: "gemini",
      hostname: url.hostname,
      path: `/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      model,
      relay: true,
      openRouter: false,
    };
  }
  let openaiPath = /\/chat\/completions$/i.test(route) ? route : `${route}/chat/completions`;
  openaiPath = openaiPath.replace(/\/{2,}/g, "/");
  return { kind: "openai", hostname: url.hostname, path: `${openaiPath}${url.search}`, model, relay: true, openRouter: false };
}

function publicError(statusCode, raw, openRouter) {
  if (statusCode === 429) return "请求过于频繁，请稍后再试";
  let message = "";
  try {
    const json = JSON.parse(raw);
    if (typeof json.error === "string") message = json.error;
    else if (json.error && json.error.message) message = String(json.error.message);
  } catch {
    message = String(raw || "").replace(/\s+/g, " ");
  }
  message = message.replace(/AIza[0-9A-Za-z_-]+/g, "").replace(/sk-[0-9A-Za-z_-]+/g, "").trim();
  if (/^<!doctype|^<html/i.test(message)) return "中转地址没有返回对话接口，请确认地址是否写到 /v1";
  if (openRouter) {
    if (
      statusCode === 401 ||
      statusCode === 403 ||
      /api key|unauthorized|user not found|invalid.*(key|token)/i.test(message)
    ) {
      return "OpenRouter 拒绝了这个密钥。请到 openrouter.ai/keys 核对，密钥一般以 sk-or- 开头。";
    }
    if (/no endpoints|not a valid model|unknown model|model .*not found/i.test(message)) {
      return "OpenRouter 没有这个模型。Gemini 4 Argon 请填写 google/gemini-4-argon。";
    }
    if (message) return message.slice(0, 180);
    return "OpenRouter 请求失败。请核对密钥，模型使用 google/gemini-4-argon。";
  }
  if (message) return message.slice(0, 180);
  if (statusCode === 401 || statusCode === 403) return "中转站拒绝了这个密钥，请核对密钥和中转地址";
  return `请求失败（${statusCode}）`;
}

function acceptableKey(apiKey) {
  return apiKey.length >= 8 && apiKey.length <= 500 && !/[\s\u0000-\u001f]/.test(apiKey);
}

function handleChat(req, res) {
  readBody(req)
    .then((body) => {
      const apiKey = apiKeyFrom(req);
      if (!apiKey) {
        sendJson(res, 400, {
          error: "请先在设置里填写 Gemini API Key，或在 ai-chat/.env 中配置 GEMINI_API_KEY。",
        });
        return;
      }
      if (!acceptableKey(apiKey)) {
        sendJson(res, 400, {
          error: "API Key 格式不正确。中转密钥和 Google 密钥都可以填写。",
        });
        return;
      }

      const messages = cleanMessages(body.messages);
      if (!messages.some((item) => item.role === "user")) {
        sendJson(res, 400, { error: "消息不能为空" });
        return;
      }
      const target = resolveUpstream(body, apiKey);
      const payload = JSON.stringify(
        target.kind === "openai"
          ? { model: target.model, messages, stream: true }
          : toGeminiBody(messages)
      );
      const headers = {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        "Content-Length": Buffer.byteLength(payload),
      };
      if (target.openRouter || target.kind === "openai" || target.relay) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      if (target.openRouter) {
        headers["HTTP-Referer"] = PUBLIC_SITE;
        headers["X-Title"] = "Gemini chat";
      }
      if (target.kind === "gemini" && !target.openRouter) headers["x-goog-api-key"] = apiKey;

      const upstream = https.request(
        {
          hostname: target.hostname,
          path: target.path,
          method: "POST",
          headers,
        },
        (up) => {
          if (up.statusCode && up.statusCode >= 400) {
            const chunks = [];
            up.on("data", (chunk) => chunks.push(chunk));
            up.on("end", () => {
              const raw = Buffer.concat(chunks).toString("utf8");
              if (!res.headersSent) {
                const status = up.statusCode === 401 || up.statusCode === 403 ? up.statusCode : 502;
                sendJson(res, status, {
                  error: publicError(up.statusCode, raw, target.openRouter),
                });
              }
            });
            return;
          }

          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          });
          up.on("data", (chunk) => {
            if (!res.writableEnded) res.write(chunk);
          });
          up.on("end", () => {
            if (!res.writableEnded) res.end();
          });
        }
      );

      upstream.on("error", (err) => {
        if (!res.headersSent) {
          sendJson(res, 502, { error: `无法连接接口：${err.message}` });
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      upstream.setTimeout(180000, () => {
        upstream.destroy(new Error("请求超时"));
      });

      req.on("close", () => upstream.destroy());
      upstream.write(payload);
      upstream.end();
    })
    .catch((err) => {
      if (!res.headersSent) sendJson(res, err.status || 400, { error: err.message || "请求失败" });
    });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${HOST}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  const relative = pathname.replace(/^\/+/, "");
  const file = path.resolve(PUBLIC_DIR, relative);
  const fromRoot = path.relative(PUBLIC_DIR, file);
  if (fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) {
    sendJson(res, 403, { error: "禁止访问" });
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: "未找到页面" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const pathname = (req.url || "/").split("?")[0];
  if (req.method === "POST" && pathname === "/api/chat") {
    handleChat(req, res);
    return;
  }
  if (req.method === "GET" && pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      hasEnvKey: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    });
    return;
  }
  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }
  sendJson(res, 405, { error: "方法不支持" });
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Gemini 聊天页已启动：http://${HOST}:${PORT}`);
  });
}

module.exports = { resolveUpstream, publicError };
