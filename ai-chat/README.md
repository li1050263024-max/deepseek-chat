# Gemini 聊天页

公开地址：https://li1050263024-max.github.io/deepseek-chat/

默认模型是 `gemini-4-argon`。如果使用中转站，在「设置」里填写中转地址（一般到 `/v1`）和中转密钥。留空地址则直连 Google。密钥只留在这台浏览器，不会写入 Git。

公开页面由浏览器直接请求 Gemini API。本机也可以用 Node 转发。

侧边栏的「导入人设卡」读取本地 JSON 或 PNG 角色卡，并把它作为当前对话的人设。导入后的人设会保存在这台浏览器里，可以再次点开使用。PNG 会成为对话背景。

## 本机启动

需要 Node.js 18 或更高版本。

```bash
cd ai-chat
node server.js
```

浏览器打开 http://127.0.0.1:3780

## 配置密钥

任选一种：

1. 打开页面右上角「设置」，粘贴 Gemini API Key，点保存。
2. 复制 `.env.example` 为 `.env`，把 `GEMINI_API_KEY` 换成自己的密钥，再重启服务。

密钥在 [Google AI Studio](https://aistudio.google.com/apikey) 申请。Gemini 4 Argon 需要付费额度。

## 人设卡

可以导入 JSON，也可以导入带内嵌角色数据的 PNG：

- SillyTavern 角色卡（`chara_card_v2`，字段在 `data` 里）
- 扁平角色卡：`name`、`description`、`personality`、`scenario`、`first_mes`
- 中文字段：`姓名`、`人设`、`性格`、`场景`、`开场白`
