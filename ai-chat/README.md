# DeepSeek 聊天页

公开地址：https://li1050263024-max.github.io/deepseek-chat/

打开后在「设置」里填入你自己的 DeepSeek API Key。密钥只留在这台浏览器，不会写入 Git。

公开页面由浏览器直接请求 `https://api.deepseek.com`。本机也可以用 Node 转发。

## 本机启动

需要 Node.js 18 或更高版本。

```bash
cd ai-chat
node server.js
```

浏览器打开 http://127.0.0.1:3780

## 配置密钥

任选一种：

1. 打开页面右上角「设置」，粘贴 DeepSeek API Key，点保存。
2. 复制 `.env.example` 为 `.env`，把 `DEEPSEEK_API_KEY` 换成自己的密钥，再重启服务。

密钥在 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 申请。

## 模型

- `deepseek-chat`：日常对话
- `deepseek-reasoner`：先给出思考过程，再给出回答
