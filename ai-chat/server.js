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
const MODELS = new Set(["deepseek-chat", "deepseek-reasoner"]);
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

function readBody(req, limit = 1_000_000) {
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
  return String(fromHeader || process.env.DEEPSEEK_API_KEY || "").trim();
}

function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  const cleaned = [];
  for (const item of input.slice(-40)) {
    if (!item || typeof item.content !== "string") continue;
    const role =
      item.role === "assistant" || item.role === "system" ? item.role : "user";
    const content = item.content.slice(0, 16000);
    if (!content.trim()) continue;
    cleaned.push({ role, content });
  }
  return cleaned;
}

function deepseekErrorMessage(statusCode, raw) {
  if (statusCode === 401) return "API Key 无效或已失效";
  if (statusCode === 402) return "DeepSeek 账户余额不足";
  if (statusCode === 429) return "请求过于频繁，请稍后再试";
  try {
    const json = JSON.parse(raw);
    if (json.error && json.error.message) {
      const message = String(json.error.message);
      if (/api key|sk-/i.test(message)) return "API Key 无效或已失效";
      return message.slice(0, 180);
    }
  } catch {
    /* DeepSeek 有时返回纯文本 */
  }
  return `DeepSeek 返回 ${statusCode}`;
}

function handleChat(req, res) {
  readBody(req)
    .then((body) => {
      const apiKey = apiKeyFrom(req);
      if (!apiKey) {
        sendJson(res, 400, {
          error:
            "请先在设置里填写 DeepSeek API Key，或在 ai-chat/.env 中配置 DEEPSEEK_API_KEY。",
        });
        return;
      }
      if (!/^sk-[A-Za-z0-9_-]{8,}$/.test(apiKey) || apiKey.length > 200) {
        sendJson(res, 400, {
          error: "API Key 格式不正确。DeepSeek 的 Key 一般以 sk- 开头。",
        });
        return;
      }

      const model = MODELS.has(body.model) ? body.model : "deepseek-chat";
      const messages = cleanMessages(body.messages);
      if (!messages.some((item) => item.role === "user")) {
        sendJson(res, 400, { error: "消息不能为空" });
        return;
      }

      const payloadObj = {
        model,
        messages,
        stream: true,
      };
      if (model !== "deepseek-reasoner") payloadObj.temperature = 0.7;
      const payload = JSON.stringify(payloadObj);

      const upstream = https.request(
        {
          hostname: "api.deepseek.com",
          path: "/chat/completions",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
            Accept: "text/event-stream",
            "Content-Length": Buffer.byteLength(payload),
          },
        },
        (up) => {
          if (up.statusCode && up.statusCode >= 400) {
            const chunks = [];
            up.on("data", (chunk) => chunks.push(chunk));
            up.on("end", () => {
              const raw = Buffer.concat(chunks).toString("utf8");
              if (!res.headersSent) {
                const status = up.statusCode === 401 || up.statusCode === 402 ? up.statusCode : 502;
                sendJson(res, status, {
                  error: deepseekErrorMessage(up.statusCode, raw),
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
          sendJson(res, 502, { error: `无法连接 DeepSeek：${err.message}` });
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      upstream.setTimeout(120000, () => {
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
      hasEnvKey: Boolean(process.env.DEEPSEEK_API_KEY),
    });
    return;
  }
  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }
  sendJson(res, 405, { error: "方法不支持" });
});

server.listen(PORT, HOST, () => {
  console.log(`DeepSeek 聊天页已启动：http://${HOST}:${PORT}`);
});
