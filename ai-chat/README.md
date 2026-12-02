# Gemini 聊天页

公开地址：https://li1050263024-max.github.io/deepseek-chat/

默认走 OpenRouter 上的 `google/gemini-4-argon`。OpenRouter 密钥以 `sk-or-` 开头，中转地址可以留空。其他中转站再填写地址。密钥只留在这台浏览器，不会写入 Git。

公开页面由浏览器直接请求 OpenRouter。本机也可以用 Node 转发。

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

1. 打开页面右上角「设置」，粘贴 OpenRouter API Key（`sk-or-` 开头），点保存。中转地址可以留空。
2. 复制 `.env.example` 为 `.env`，把 `GEMINI_API_KEY` 换成自己的密钥，再重启服务。

密钥在 [OpenRouter](https://openrouter.ai/keys) 申请。模型填写 `google/gemini-4-argon`。

## 人设卡

可以导入 JSON，也可以导入带内嵌角色数据的 PNG：

- SillyTavern 角色卡（`chara_card_v2`，字段在 `data` 里）
- 扁平角色卡：`name`、`description`、`personality`、`scenario`、`first_mes`
- 中文字段：`姓名`、`人设`、`性格`、`场景`、`开场白`
