const STORAGE_KEY = "gemini-chat-v1";
const MODEL = "gemini-4-argon";
const OPENROUTER_MODEL = "google/gemini-4-argon";
const OPENROUTER_API = "https://openrouter.ai/api/v1";
const PUBLIC_SITE = "https://li1050263024-max.github.io/deepseek-chat/";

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
  apiBase: document.querySelector("#api-base"),
  model: document.querySelector("#model"),
  apiKey: document.querySelector("#api-key"),
  cardList: document.querySelector("#card-list"),
  cardLabel: document.querySelector("#card-label"),
  tabCards: document.querySelector("#tab-cards"),
  tabChats: document.querySelector("#tab-chats"),
  showKey: document.querySelector("#show-key"),
  systemPrompt: document.querySelector("#system-prompt"),
  envNote: document.querySelector("#env-note"),
  cancel: document.querySelector("#settings-cancel"),
  personaName: document.querySelector("#persona-name"),
  importPersona: document.querySelector("#import-persona"),
  clearPersona: document.querySelector("#clear-persona"),
  personaFile: document.querySelector("#persona-file"),
  personaError: document.querySelector("#persona-error"),
};

const state = loadState();
let hasEnvKey = false;
let proxyAvailable = false;
let abortController = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && Array.isArray(saved.conversations)) return normalizeState(saved);
  } catch {
    /* 旧数据损坏时重新开始 */
  }
  const first = blankConversation();
  return {
    settings: { apiKey: "", baseUrl: "", model: MODEL, systemPrompt: "" },
    persona: null,
    cards: [],
    sidebarTab: "chats",
    conversations: [first],
    activeId: first.id,
  };
}

function normalizeState(saved) {
  if (!saved.settings) saved.settings = {};
  if (typeof saved.settings.baseUrl !== "string") saved.settings.baseUrl = "";
  if (typeof saved.settings.model !== "string" || !saved.settings.model.trim()) {
    saved.settings.model = MODEL;
  }
  if (typeof saved.settings.apiKey !== "string") saved.settings.apiKey = "";
  if (typeof saved.settings.systemPrompt !== "string") saved.settings.systemPrompt = "";
  if (!Array.isArray(saved.cards)) saved.cards = [];
  if (saved.sidebarTab !== "cards" && saved.sidebarTab !== "chats") saved.sidebarTab = "chats";
  saved.persona = clonePersona(saved.persona);
  for (const chat of saved.conversations) {
    if (!chat || typeof chat !== "object") continue;
    chat.persona = clonePersona(chat.persona);
  }
  const seeds = [];
  if (saved.persona) seeds.push(saved.persona);
  for (const chat of saved.conversations) {
    if (chat && chat.persona) seeds.push(chat.persona);
  }
  for (const persona of seeds) {
    const exists = saved.cards.some((card) => card && card.name === persona.name && card.prompt === persona.prompt);
    if (exists) continue;
    const card = clonePersona(persona);
    if (!card.id) card.id = `card_${Math.random().toString(36).slice(2, 8)}`;
    saved.cards.push(card);
  }
  return saved;
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    if (els.personaError) els.personaError.textContent = "浏览器空间不足，人设卡没有保存下来";
  }
}

function blankConversation() {
  return {
    id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title: "新对话",
    messages: [],
    persona: null,
    updatedAt: Date.now(),
  };
}

function createConversation() {
  const chat = blankConversation();
  if (state.persona) applyPersonaToChat(chat, state.persona);
  return chat;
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
      "<h2>从一句问话开始</h2><p>在设置里填入 Gemini API Key。需要角色扮演时，从侧边栏导入 JSON 或 PNG 人设卡。PNG 会成为对话背景。</p>";
    els.thread.append(empty);
    return;
  }
  const speaker = chat.persona && chat.persona.name ? chat.persona.name : "Argon";
  for (const message of chat.messages) {
    const article = document.createElement("article");
    article.className = `message ${message.role}`;
    const who = document.createElement("p");
    who.className = "who";
    who.textContent = message.role === "user" ? "你" : speaker;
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
    const wrap = document.createElement("div");
    wrap.className = "bubble-wrap";
    wrap.append(who, bubble);
    article.append(wrap);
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

function usesOpenRouter() {
  const key = (state.settings.apiKey || "").trim();
  const base = (state.settings.baseUrl || "").trim();
  if (base) return /openrouter\.ai/i.test(base);
  return key.startsWith("sk-or-");
}

function renderHint() {
  const ready = Boolean(state.settings.apiKey || (proxyAvailable && hasEnvKey));
  const persona = activeConversation() && activeConversation().persona;
  const who = persona ? ` · ${persona.name}` : "";
  const openRouter = usesOpenRouter();
  const via = openRouter ? "OpenRouter" : (state.settings.baseUrl || "").trim() ? "中转" : "官方";
  const model = openRouter && currentModel() === MODEL ? OPENROUTER_MODEL : currentModel();
  els.hint.textContent = ready ? `${model} · ${via}${who}` : "尚未配置 API Key";
}

function renderPersona() {
  const persona = activeConversation() && activeConversation().persona;
  els.personaName.textContent = persona ? `当前人设：${persona.name}` : "未导入人设";
  els.clearPersona.hidden = !persona;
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
  renderPersona();
  renderCards();
  renderSidebarTab();
  renderBackdrop();
}

function renderSidebarTab() {
  const tab = state.sidebarTab === "cards" ? "cards" : "chats";
  state.sidebarTab = tab;
  const showCards = tab === "cards";
  els.sidebar.dataset.tab = tab;
  els.tabCards.setAttribute("aria-selected", showCards ? "true" : "false");
  els.tabChats.setAttribute("aria-selected", showCards ? "false" : "true");
  els.cardList.hidden = !showCards;
  els.list.hidden = showCards;
  els.cardLabel.hidden = !showCards || !Array.isArray(state.cards) || state.cards.length > 0;
}

function selectSidebarTab(tab) {
  state.sidebarTab = tab === "cards" ? "cards" : "chats";
  saveState();
  renderSidebarTab();
}

function renderCards() {
  if (!Array.isArray(state.cards)) state.cards = [];
  els.cardList.replaceChildren();
  for (const card of state.cards) {
    const row = document.createElement("div");
    row.className = "chat-item";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "chat-open";
    open.textContent = card.name;
    open.addEventListener("click", () => adoptPersona({ ...card }));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-chat";
    remove.setAttribute("aria-label", `删除人设${card.name}`);
    remove.textContent = "删除";
    remove.addEventListener("click", () => {
      state.cards = state.cards.filter((item) => item.id !== card.id);
      saveState();
      render();
      releaseImage(card.imageId);
    });
    row.append(open, remove);
    els.cardList.append(row);
  }
}

function deleteConversation(id) {
  const removed = state.conversations.find((item) => item.id === id);
  state.conversations = state.conversations.filter((item) => item.id !== id);
  if (state.activeId === id) {
    if (!state.conversations.length) state.conversations.push(createConversation());
    state.activeId = state.conversations[0].id;
  }
  saveState();
  render();
  if (removed && removed.persona) releaseImage(removed.persona.imageId);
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

function fieldText(source, keys) {
  for (const key of keys) {
    if (source && typeof source[key] === "string" && source[key].trim()) return source[key].trim();
  }
  return "";
}

function parsePersonaCard(value) {
  let data = value;
  if (Array.isArray(data)) data = data[0];
  if (!data || typeof data !== "object") throw new Error("人设卡必须是 JSON 对象");
  const card = data.data && typeof data.data === "object" ? data.data : data;
  const name =
    fieldText(card, ["name", "char_name", "character_name", "姓名", "名字", "角色名"]) || "未命名角色";
  const description = fieldText(card, ["description", "desc", "persona", "人设", "描述", "简介"]);
  const personality = fieldText(card, ["personality", "性格"]);
  const scenario = fieldText(card, ["scenario", "world", "场景", "背景"]);
  const example = fieldText(card, ["mes_example", "example_dialogue", "example", "示例对话", "对话示例"]);
  const system = fieldText(card, ["system_prompt", "system", "系统提示"]);
  const post = fieldText(card, ["post_history_instructions", "post_history"]);
  const greeting = fieldText(card, ["first_mes", "greeting", "first_message", "开场白", "问候"]);
  const sections = [];
  if (description) sections.push(`描述：\n${description}`);
  if (personality) sections.push(`性格：\n${personality}`);
  if (scenario) sections.push(`场景：\n${scenario}`);
  if (example) sections.push(`对话示例：\n${example}`);
  if (system) sections.push(system);
  if (post) sections.push(post);
  if (!sections.length && !greeting) throw new Error("这份 JSON 里没有可用的人设字段");
  const prompt = [
    `你正在扮演「${name}」。用这个角色的身份回复，保持人设，不要说明自己是模型。`,
    ...sections,
  ]
    .join("\n\n")
    .slice(0, 60000);
  return { name: name.slice(0, 40), prompt, greeting: greeting.slice(0, 4000) };
}

function clonePersona(persona) {
  if (!persona || typeof persona !== "object") return null;
  if (typeof persona.name !== "string" || !persona.name) return null;
  return {
    id: typeof persona.id === "string" ? persona.id : "",
    name: persona.name,
    prompt: typeof persona.prompt === "string" ? persona.prompt : "",
    greeting: typeof persona.greeting === "string" ? persona.greeting : "",
    imageId: typeof persona.imageId === "string" ? persona.imageId : "",
  };
}

function applyPersonaToChat(chat, persona) {
  const snapshot = clonePersona(persona);
  if (!snapshot) return;
  chat.persona = snapshot;
  if (!chat.messages.length) {
    chat.title = snapshot.name;
    if (snapshot.greeting) chat.messages.push({ role: "assistant", content: snapshot.greeting });
  }
}

function rememberCard(persona) {
  if (!Array.isArray(state.cards)) state.cards = [];
  const saved = clonePersona(persona);
  if (!saved) return null;
  if (!saved.id) saved.id = `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const index = state.cards.findIndex((card) => card.id === saved.id || card.name === saved.name);
  const previous = index >= 0 ? state.cards[index] : null;
  if (index >= 0) state.cards.splice(index, 1);
  state.cards.unshift(saved);
  state.cards = state.cards.slice(0, 30);
  if (previous && previous.imageId && previous.imageId !== saved.imageId) releaseImage(previous.imageId);
  return saved;
}

function adoptPersona(persona) {
  const saved = rememberCard(persona);
  if (!saved) return;
  state.persona = clonePersona(saved);
  const chat = activeConversation();
  const snapshot = clonePersona(saved);
  const hadUser = chat.messages.some((message) => message.role === "user");
  chat.persona = snapshot;
  if (!hadUser) {
    chat.title = snapshot.name;
    chat.messages = snapshot.greeting ? [{ role: "assistant", content: snapshot.greeting }] : [];
  }
  chat.updatedAt = Date.now();
  els.personaError.textContent = "";
  saveState();
  render();
}

function importPersonaText(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("这个文件不是合法的 JSON");
  }
  adoptPersona(parsePersonaCard(parsed));
}

const imageUrls = new Map();
let backdropToken = 0;

function imageDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("gemini-chat-images", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function savePortrait(id, blob) {
  return imageDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("images", "readwrite");
        tx.objectStore("images").put(blob, id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      })
  );
}

function loadPortraitUrl(id) {
  if (imageUrls.has(id)) return Promise.resolve(imageUrls.get(id));
  return imageDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("images", "readonly");
        const request = tx.objectStore("images").get(id);
        request.onsuccess = () => {
          db.close();
          const blob = request.result;
          if (!blob) {
            resolve("");
            return;
          }
          const url = URL.createObjectURL(blob);
          imageUrls.set(id, url);
          resolve(url);
        };
        request.onerror = () => reject(request.error);
      })
  );
}

function deletePortrait(id) {
  const url = imageUrls.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    imageUrls.delete(id);
  }
  return imageDb().then(
    (db) =>
      new Promise((resolve) => {
        const tx = db.transaction("images", "readwrite");
        tx.objectStore("images").delete(id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => resolve();
      })
  );
}

function usedImageIds() {
  const ids = new Set();
  if (state.persona && state.persona.imageId) ids.add(state.persona.imageId);
  for (const card of state.cards || []) {
    if (card.imageId) ids.add(card.imageId);
  }
  for (const chat of state.conversations) {
    if (chat.persona && chat.persona.imageId) ids.add(chat.persona.imageId);
  }
  return ids;
}

function releaseImage(id) {
  if (id && !usedImageIds().has(id)) deletePortrait(id);
}

function renderBackdrop() {
  const stage = document.querySelector(".stage");
  const persona = activeConversation() && activeConversation().persona;
  const imageId = persona && persona.imageId;
  const token = ++backdropToken;
  if (!imageId) {
    stage.classList.remove("has-portrait");
    stage.style.backgroundImage = "";
    return;
  }
  loadPortraitUrl(imageId)
    .then((url) => {
      if (token !== backdropToken) return;
      if (!url) {
        stage.classList.remove("has-portrait");
        stage.style.backgroundImage = "";
        return;
      }
      stage.classList.add("has-portrait");
      stage.style.backgroundImage = `url("${url}")`;
    })
    .catch(() => {
      if (token !== backdropToken) return;
      stage.classList.remove("has-portrait");
    });
}

function decodeBase64Utf8(value) {
  const clean = value.replace(/\s/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new TextDecoder("utf-8").decode(bytes);
}

function inflateZlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Response(stream).arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

async function readItxt(data) {
  const zero = data.indexOf(0);
  if (zero <= 0) return null;
  const key = new TextDecoder("latin1").decode(data.subarray(0, zero));
  const compressed = data[zero + 1] === 1;
  const nextNull = (from) => {
    const index = data.indexOf(0, from);
    return index === -1 ? data.length : index;
  };
  const langEnd = nextNull(zero + 3);
  const transEnd = nextNull(langEnd + 1);
  const textBytes = data.subarray(transEnd + 1);
  const decoded = compressed ? await inflateZlib(textBytes) : textBytes;
  return { key, value: new TextDecoder("utf-8").decode(decoded) };
}

async function readPngCard(buffer) {
  const bytes = new Uint8Array(buffer);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 8 || signature.some((byte, index) => bytes[index] !== byte)) {
    throw new Error("这不是 PNG 人设卡");
  }
  const view = new DataView(buffer);
  const latin1 = new TextDecoder("latin1");
  const texts = {};
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = latin1.decode(bytes.subarray(offset + 4, offset + 8));
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) break;
    const data = bytes.subarray(start, end);
    if (type === "tEXt") {
      const zero = data.indexOf(0);
      if (zero > 0) texts[latin1.decode(data.subarray(0, zero))] = latin1.decode(data.subarray(zero + 1));
    } else if (type === "zTXt" && data.indexOf(0) > 0 && data[data.indexOf(0) + 1] === 0) {
      const zero = data.indexOf(0);
      texts[latin1.decode(data.subarray(0, zero))] = new TextDecoder("utf-8").decode(
        await inflateZlib(data.subarray(zero + 2))
      );
    } else if (type === "iTXt") {
      const parsed = await readItxt(data);
      if (parsed) texts[parsed.key] = parsed.value;
    }
    offset = end + 4;
    if (type === "IEND") break;
  }
  const entry = ["ccv3", "chara"]
    .map((name) => {
      const found = Object.keys(texts).find((key) => key.toLowerCase() === name);
      return found ? texts[found] : "";
    })
    .find(Boolean);
  if (!entry) throw new Error("这张 PNG 里没有人设卡数据");
  const trimmed = entry.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;
  try {
    return decodeBase64Utf8(trimmed);
  } catch {
    throw new Error("PNG 里的人设数据无法解码");
  }
}

async function importPersonaFile(file) {
  const isPng = file.type === "image/png" || /\.png$/i.test(file.name);
  const limit = isPng ? 8 * 1024 * 1024 : 1024 * 1024;
  if (file.size > limit) {
    els.personaError.textContent = isPng ? "PNG 人设卡请小于 8MB" : "JSON 人设卡请小于 1MB";
    return;
  }
  if (isPng) {
    const buffer = await file.arrayBuffer();
    let parsed;
    try {
      parsed = JSON.parse(await readPngCard(buffer));
    } catch (error) {
      if (error && error.message && error.message.indexOf("JSON") === -1) throw error;
      throw new Error("PNG 里的人设数据不是合法 JSON");
    }
    const persona = parsePersonaCard(parsed);
    persona.imageId = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await savePortrait(persona.imageId, new Blob([buffer], { type: "image/png" }));
    adoptPersona(persona);
    return;
  }
  importPersonaText(await file.text());
}

function payloadMessages(chat) {
  const messages = [];
  const own = clonePersona(chat && chat.persona);
  const parts = [];
  if (own && own.prompt) parts.push(own.prompt);
  const extra = state.settings.systemPrompt.trim();
  if (extra) parts.push(extra);
  if (parts.length) messages.push({ role: "system", content: parts.join("\n\n") });
  const history = chat && Array.isArray(chat.messages) ? chat.messages : [];
  for (const message of history) {
    if (!message || (message.role !== "user" && message.role !== "assistant") || !message.content) continue;
    messages.push({ role: message.role, content: message.content });
  }
  return messages;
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
    generationConfig: { thinkingConfig: { thinkingLevel: "medium" } },
  };
  if (system.length) body.systemInstruction = { parts: [{ text: system.join("\n\n") }] };
  return body;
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
    if (reply.streamError) throw new Error(reply.streamError);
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

let routeOpenRouter = false;

function friendlyError(status, data) {
  if (status === 429) return "请求过于频繁，请稍后再试";
  const raw = data && data.error;
  let message = typeof raw === "string" ? raw : raw && raw.message ? String(raw.message) : "";
  message = message.replace(/AIza[0-9A-Za-z_-]+/g, "").replace(/sk-[0-9A-Za-z_-]+/g, "").trim();
  if (routeOpenRouter) {
    if (status === 401 || status === 403 || /api key|unauthorized|user not found|invalid.*(key|token)/i.test(message)) {
      return "OpenRouter 拒绝了这个密钥。请到 openrouter.ai/keys 核对，密钥一般以 sk-or- 开头。";
    }
    if (/no endpoints|not a valid model|unknown model|model .*not found/i.test(message)) {
      return "OpenRouter 没有这个模型。Gemini 4 Argon 请填写 google/gemini-4-argon。";
    }
  }
  if (message) return message.slice(0, 180);
  if (status === 401 || status === 403) return "中转站拒绝了这个密钥，请核对密钥和中转地址";
  return `请求失败（${status}）`;
}

function currentModel() {
  return (state.settings.model || MODEL).trim() || MODEL;
}

function relayCompletionsUrl(baseUrl) {
  const url = new URL(baseUrl);
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  let path = url.pathname.replace(/\/+$/, "");
  if (host === "openrouter.ai" || host.endsWith(".openrouter.ai")) {
    if (!path || path === "/api" || path === "/api/v1") path = "/api/v1/chat/completions";
    else if (!/\/chat\/completions$/i.test(path)) path = `${path}/chat/completions`;
  } else if (!/\/chat\/completions$/i.test(path)) {
    path = `${path}/chat/completions`;
  }
  url.pathname = path.replace(/\/{2,}/g, "/");
  return url.toString();
}

function requestChat(messages) {
  const enteredModel = currentModel();
  let baseUrl = (state.settings.baseUrl || "").trim();
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = `https://${baseUrl}`;
  const apiKey = (state.settings.apiKey || "").trim().replace(/^['"]|['"]$/g, "");
  if (!baseUrl && apiKey.startsWith("sk-or-")) baseUrl = OPENROUTER_API;
  routeOpenRouter = /openrouter\.ai/i.test(baseUrl);
  const model = routeOpenRouter && enteredModel === MODEL ? OPENROUTER_MODEL : enteredModel;
  if (proxyAvailable) {
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["X-Api-Key"] = apiKey;
    return fetch("api/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({ model: enteredModel, baseUrl: (state.settings.baseUrl || "").trim(), messages }),
      signal: abortController.signal,
    });
  }

  if (!apiKey) throw new Error("请先在设置里填写 API Key");
  if (!baseUrl && !apiKey.startsWith("AIza")) {
    throw new Error("请先在设置里填写中转地址。OpenRouter 密钥以 sk-or- 开头，地址可以留空。");
  }
  if (routeOpenRouter) {
    return fetch(relayCompletionsUrl(baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": PUBLIC_SITE,
        "X-Title": "Gemini chat",
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: abortController.signal,
    });
  }
  if (baseUrl && !baseUrl.includes("generativelanguage.googleapis.com")) {
    return fetch(relayCompletionsUrl(baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: abortController.signal,
    });
  }
  if (!apiKey.startsWith("AIza")) {
    throw new Error("OpenRouter 或其他中转密钥不能发给 Google。请把中转地址留空，或填写 https://openrouter.ai/api/v1");
  }
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(toGeminiBody(messages)),
      signal: abortController.signal,
    }
  );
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
    if (json.error) {
      reply.streamError = friendlyError(json.error.code || 400, json);
      continue;
    }
    const delta = json.choices && json.choices[0] && json.choices[0].delta;
    if (delta) {
      if (typeof delta.reasoning_content === "string") reply.reasoning += delta.reasoning_content;
      if (typeof delta.reasoning === "string") reply.reasoning += delta.reasoning;
      if (typeof delta.content === "string") reply.content += delta.content;
      continue;
    }
    const parts =
      json.candidates &&
      json.candidates[0] &&
      json.candidates[0].content &&
      json.candidates[0].content.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      if (!part || typeof part.text !== "string") continue;
      if (part.thought) reply.reasoning += part.text;
      else reply.content += part.text;
    }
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

els.tabCards.addEventListener("click", () => selectSidebarTab("cards"));
els.tabChats.addEventListener("click", () => selectSidebarTab("chats"));

els.importPersona.addEventListener("click", () => {
  els.personaFile.click();
});

els.personaFile.addEventListener("change", () => {
  const file = els.personaFile.files && els.personaFile.files[0];
  els.personaFile.value = "";
  if (!file) return;
  importPersonaFile(file).catch((error) => {
    els.personaError.textContent = error.message || "无法读取人设卡";
  });
});

els.clearPersona.addEventListener("click", () => {
  const previous = activeConversation().persona;
  state.persona = null;
  const chat = activeConversation();
  const hadUser = chat.messages.some((message) => message.role === "user");
  chat.persona = null;
  if (!hadUser) {
    chat.messages = [];
    chat.title = "新对话";
  }
  els.personaError.textContent = "";
  saveState();
  render();
  if (previous) releaseImage(previous.imageId);
});

els.settingsBtn.addEventListener("click", () => {
  els.apiBase.value = state.settings.baseUrl || "";
  els.model.value = state.settings.model || MODEL;
  els.apiKey.value = state.settings.apiKey;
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
  const apiKey = els.apiKey.value.trim().replace(/^['"]|['"]$/g, "");
  let baseUrl = els.apiBase.value.trim();
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = `https://${baseUrl}`;
  if (apiKey && (apiKey.length < 8 || apiKey.length > 500 || /\s/.test(apiKey))) {
    els.envNote.hidden = false;
    els.envNote.textContent = "密钥长度看起来不对。中转密钥一般以 sk- 开头。";
    return;
  }
  if (apiKey && !apiKey.startsWith("AIza") && !apiKey.startsWith("sk-or-") && !baseUrl) {
    els.envNote.hidden = false;
    els.envNote.textContent = "这是中转密钥。请同时填写中转地址。OpenRouter 密钥以 sk-or- 开头，地址可以留空。";
    return;
  }
  if (baseUrl) {
    try {
      const url = new URL(baseUrl);
      if (url.protocol !== "https:") throw new Error("https");
    } catch {
      els.envNote.hidden = false;
      els.envNote.textContent = "中转地址需要是 https:// 开头的网址。";
      return;
    }
  }
  state.settings.apiKey = apiKey;
  state.settings.baseUrl = baseUrl;
  state.settings.model = els.model.value.trim() || MODEL;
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
