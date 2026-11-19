const STORAGE_KEY = "deepseek-chat-v1";

const els = {
  sidebar: document.querySelector("#sidebar"),
  list: document.querySelector("#chat-list"),
  thread: document.querySelector("#thread"),
  title: document.querySelector("#chat-title"),
  form: document.querySelector("#composer"),
  input: document.querySelector("#input"),
  send: document.querySelector("#send"),
  stop: document.querySelector("#stop"),
  hint: document.querySelector("#hint"),
  newChat: document.querySelector("#new-chat"),
  menu: document.querySelector("#menu-btn"),
  settingsBtn: document.querySelector("#settings-btn"),
  settings: document.querySelector("#settings"),
  settingsForm: document.querySelector("#settings-form"),
  apiKey: document.querySelector("#api-key"),
  showKey: document.querySelector("#show-key"),
  model: document.querySelector("#model"),
  systemPrompt: document.querySelector("#system-prompt"),
  envNote: document.querySelector("#env-note"),
  cancel: document.querySelector("#settings-cancel"),
};

const state = loadState();
let hasEnvKey = false;
let proxyAvailable = false;
let abortController = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && Array.isArray(saved.conversations)) return saved;
  } catch {
    /* 旧数据损坏时重新开始 */
  }
  const first = createConversation();
  return {
    settings: { apiKey: "", model: "deepseek-chat", systemPrompt: "" },
    conversations: [first],
    activeId: first.id,
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function createConversation() {
  return {
    id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title: "新对话",
    messages: [],
    updatedAt: Date.now(),
  };
}

function activeConversation() {
  return state.conversations.find((item) => item.id === state.activeId) || state.conversations[0];
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderRich(text) {
  const blocks = [];
  const re = /```([\w-]*)\n?([\s\S]*?)```/g;
  let last = 0;
  let match;
  while ((match = re.exec(text))) {
    blocks.push(renderInline(text.slice(last, match.index)));
    blocks.push(`<pre class="code">${escapeHtml(match[2].replace(/\n$/, ""))}</pre>`);
    last = match.index + match[0].length;
  }
  blocks.push(renderInline(text.slice(last)));
  return blocks.join("");
}

function renderInline(text) {
  return escapeHtml(text).replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>');
}

function renderList() {
  const current = activeConversation();
  els.list.replaceChildren();
  const ordered = [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
  for (const chat of ordered) {
    const row = document.createElement("div");
    row.className = `chat-item${chat.id === current.id ? " active" : ""}`;
    const open = document.createElement("button");
    open.type = "button";
    open.className = "chat-open";
    open.textContent = chat.title || "新对话";
    open.addEventListener("click", () => {
      state.activeId = chat.id;
      saveState();
      render();
      els.sidebar.classList.remove("open");
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-chat";
    remove.setAttribute("aria-label", `删除${chat.title || "对话"}`);
    remove.textContent = "删除";
    remove.addEventListener("click", () => deleteConversation(chat.id));
    row.append(open, remove);
    els.list.append(row);
  }
}

function renderThread() {
  const chat = activeConversation();
  els.title.textContent = chat.title || "新对话";
  els.thread.replaceChildren();
  if (!chat.messages.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.innerHTML =
      "<h2>从一句问话开始</h2><p>在右上角设置里填入你自己的 DeepSeek API Key。密钥只保存在这台浏览器，不会进入 Git。</p>";
    els.thread.append(empty);
    return;
  }
  for (const message of chat.messages) {
    const article = document.createElement("article");
    article.className = `message ${message.role}`;
    const who = document.createElement("p");
    who.className = "who";
    who.textContent = message.role === "user" ? "你" : "DeepSeek";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (message.reasoning) {
      const details = document.createElement("details");
      details.className = "reasoning";
      details.open = !message.content;
      const summary = document.createElement("summary");
      summary.textContent = "思考过程";
      const pre = document.createElement("pre");
      pre.textContent = message.reasoning;
      details.append(summary, pre);
      bubble.append(details);
    }
    const body = document.createElement("div");
    if (message.role === "assistant") body.innerHTML = renderRich(message.content || "");
    else body.textContent = message.content || "";
    bubble.append(body);
    article.append(who, bubble);
    els.thread.append(article);
  }
  if (chat.error) {
    const line = document.createElement("p");
    line.className = "error-line";
    line.textContent = chat.error;
    els.thread.append(line);
  }
  els.thread.scrollTop = els.thread.scrollHeight;
}

function renderHint() {
  const ready = Boolean(state.settings.apiKey || (proxyAvailable && hasEnvKey));
  els.hint.textContent = ready
    ? `当前模型 ${state.settings.model}`
    : "尚未配置 API Key";
}

function render() {
  if (!state.conversations.length) {
    const fresh = createConversation();
    state.conversations.push(fresh);
    state.activeId = fresh.id;
  }
  if (!activeConversation()) state.activeId = state.conversations[0].id;
  renderList();
  renderThread();
  renderHint();
}

function deleteConversation(id) {
  state.conversations = state.conversations.filter((item) => item.id !== id);
  if (state.activeId === id) {
    const next = createConversation();
    if (!state.conversations.length) state.conversations.push(next);
    state.activeId = state.conversations[0].id;
  }
  saveState();
  render();
}

function resizeInput() {
  els.input.style.height = "auto";
  els.input.style.height = `${Math.min(els.input.scrollHeight, 180)}px`;
}

function setBusy(busy) {
  els.send.hidden = busy;
  els.stop.hidden = !busy;
  els.input.disabled = busy;
}

function payloadMessages(chat) {
  const messages = [];
  const prompt = state.settings.systemPrompt.trim();
  if (prompt) messages.push({ role: "system", content: prompt });
  for (const message of chat.messages) {
    if (!message.content) continue;
    messages.push({ role: message.role, content: message.content });
  }
  return messages;
}

async function sendMessage(text) {
  const chat = activeConversation();
  chat.error = "";
  chat.messages.push({ role: "user", content: text });
  if (chat.title === "新对话") chat.title = text.slice(0, 18);
  chat.updatedAt = Date.now();
  const reply = { role: "assistant", content: "", reasoning: "" };
  chat.messages.push(reply);
  saveState();
  render();
  setBusy(true);

    abortController = new AbortController();
    try {
      const response = await requestChat(payloadMessages(chat));

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(friendlyError(response.status, data));
      }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() || "";
      for (const part of parts) applyEvent(reply, part);
      renderThread();
    }
    if (buffer.trim()) applyEvent(reply, buffer);
    if (!reply.content && !reply.reasoning) throw new Error("模型没有返回内容");
  } catch (error) {
    if (error.name !== "AbortError") {
      chat.error = error.message || "发送失败";
      if (!reply.content && !reply.reasoning) chat.messages.pop();
    }
  } finally {
    abortController = null;
    chat.updatedAt = Date.now();
    saveState();
    setBusy(false);
    render();
    els.input.focus();
  }
}

function friendlyError(status, data) {
  if (status === 401) return "API Key 无效或已失效";
  if (status === 402) return "DeepSeek 账户余额不足";
  if (status === 429) return "请求过于频繁，请稍后再试";
  const raw = data && data.error;
  const message = typeof raw === "string" ? raw : raw && raw.message ? raw.message : "";
  if (/api key|sk-/i.test(message)) return "API Key 无效或已失效";
  return String(message || `请求失败（${status}）`).slice(0, 180);
}

function requestChat(messages) {
  if (proxyAvailable) {
    const headers = { "Content-Type": "application/json" };
    if (state.settings.apiKey) headers["X-Api-Key"] = state.settings.apiKey;
    return fetch("api/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: state.settings.model,
        messages,
      }),
      signal: abortController.signal,
    });
  }

  const apiKey = state.settings.apiKey.trim();
  if (!apiKey) throw new Error("请先在设置里填写 DeepSeek API Key");
  const payload = {
    model: state.settings.model || "deepseek-chat",
    messages,
    stream: true,
  };
  if (payload.model !== "deepseek-reasoner") payload.temperature = 0.7;
  return fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: abortController.signal,
  });
}

function applyEvent(reply, block) {
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      continue;
    }
    const delta = json.choices && json.choices[0] && json.choices[0].delta;
    if (!delta) continue;
    if (delta.reasoning_content) reply.reasoning += delta.reasoning_content;
    if (delta.content) reply.content += delta.content;
  }
}

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = els.input.value.trim();
  if (!text || abortController) return;
  els.input.value = "";
  resizeInput();
  sendMessage(text);
});

els.input.addEventListener("input", resizeInput);
els.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    els.form.requestSubmit();
  }
});

els.stop.addEventListener("click", () => {
  if (abortController) abortController.abort();
});

els.newChat.addEventListener("click", () => {
  const chat = createConversation();
  state.conversations.unshift(chat);
  state.activeId = chat.id;
  saveState();
  render();
  els.input.focus();
});

els.menu.addEventListener("click", () => {
  els.sidebar.classList.toggle("open");
});

els.settingsBtn.addEventListener("click", () => {
  els.apiKey.value = state.settings.apiKey;
  els.model.value = state.settings.model;
  els.systemPrompt.value = state.settings.systemPrompt;
  els.showKey.checked = false;
  els.apiKey.type = "password";
  els.settings.showModal();
});

els.showKey.addEventListener("change", () => {
  els.apiKey.type = els.showKey.checked ? "text" : "password";
});

els.cancel.addEventListener("click", () => els.settings.close());

els.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const apiKey = els.apiKey.value.trim();
  if (apiKey && !apiKey.startsWith("sk-")) {
    els.envNote.hidden = false;
    els.envNote.textContent = "Key 应以 sk- 开头。若本机 .env 已配置，这里可以留空。";
    return;
  }
  state.settings.apiKey = apiKey;
  state.settings.model = els.model.value;
  state.settings.systemPrompt = els.systemPrompt.value;
  saveState();
  els.settings.close();
  renderHint();
});

fetch("api/health")
  .then((response) => {
    if (!response.ok) throw new Error("no proxy");
    return response.json();
  })
  .then((data) => {
    proxyAvailable = Boolean(data && data.ok);
    hasEnvKey = Boolean(data && data.hasEnvKey);
    els.envNote.hidden = !hasEnvKey;
    renderHint();
  })
  .catch(() => {
    proxyAvailable = false;
    hasEnvKey = false;
    renderHint();
  });

render();
els.input.focus();
