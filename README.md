# Agent-Playground-api (Backend Service)

<div align="center">

**Unified, high-performance Cloudflare Workers API backend powering the Agent Playground ecosystem with agent orchestration, secure BYOK credential vaults, isolated tool sandboxes, and real-time SSE streaming.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Hono](https://img.shields.io/badge/Hono-v4.7-E36002?logo=hono&logoColor=white)](https://hono.dev)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-v16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Zod](https://img.shields.io/badge/Zod-3.24-3E67B1?logo=zod&logoColor=white)](https://zod.dev)

</div>

---

## 🌐 The Agent Playground Ecosystem

`Agent-Playground-api` serves as the centralized backend service for all client platforms:

| Component | Repository | Role |
| :--- | :--- | :--- |
| **Agent-Playground-api** *(this repo)* | [`BubbleIndexOne/Agent-Playground-api`](https://github.com/BubbleIndexOne/Agent-Playground-api) | Unified Cloudflare Workers backend, Postgres models, AES-256 vault, SSE streaming & tool execution runtime. |
| **AI-Playground** | [`BubbleIndexOne/AI-Playground`](https://github.com/BubbleIndexOne/AI-Playground) | Modern web client for agent creation, sandbox tool evaluation, marketplace discovery, and streaming chat. |
| **PebbleAI** | [`BubbleIndexOne/PebbleAI`](https://github.com/BubbleIndexOne/PebbleAI) | Cross-platform mobile companion app (Expo / React Native) for managing agents, BYOK keys, and conversations on the go. |

---

## ✨ Key Capabilities

- 🤖 **Agent Lifecycle & Management**: Full CRUD, versioning, prompt instructions, model binding, and import/export capabilities for autonomous AI agents.
- ⚡ **Real-Time SSE Streaming Chat**: Server-Sent Events (SSE) streaming engine delivering low-latency LLM responses and tool invocation telemetry.
- 🔒 **Hardware-Grade Credential Vault (BYOK)**: AES-256-GCM encrypted credential vault for provider API keys (OpenAI, Anthropic, Gemini, Groq) and third-party connector tokens. Master secrets live exclusively in deployment secrets.
- 🛡️ **Isolated Tool Sandbox Runtime**: Secure execution environment with strict wall-clock timeout protection (5s) for evaluating user-created JavaScript tools safely.
- 🏪 **Marketplace & Community Registry**: Complete marketplace backend for publishing, discovering, installing, rating, and reviewing curated agents and tools.
- 🔌 **Third-Party Connectors**: Native connector support for PostgreSQL databases, Slack workspaces, and external APIs.
- 📑 **OpenAPI & Swagger Documentation**: Built-in interactive Swagger UI endpoint (`/docs`) for inspecting and testing API endpoints.

---

## 🏛️ Architecture & Clean Design

The backend is built around a decoupled service-oriented architecture:

```text
src/
├── constants/         # Centralized HTTP status codes, limits, error codes
├── docs/              # OpenAPI specifications and Swagger configuration
├── middleware/        # JWT auth guard, error handling, rate limiting
├── routes/            # Hono endpoint controllers (thin routing layer)
│   ├── adminMcp.ts           # Admin MCP tool execution bridges
│   ├── agents.ts             # Agent CRUD and import/export
│   ├── auth.ts               # Login, signup, JWT refresh, profile
│   ├── chats.ts              # Chat sessions, message history, SSE
│   ├── connectors.ts         # Postgres & Slack connector integrations
│   ├── credentials.ts        # BYOK credential vault endpoints
│   ├── internalMcp.ts        # Internal MCP server router
│   ├── llmProxy.ts           # Unified provider LLM proxy
│   ├── marketplace.ts        # Marketplace tools discovery & install
│   ├── marketplaceAgents.ts  # Marketplace agents publish & install
│   ├── marketplaceReviews.ts # Tool & agent reviews and ratings
│   ├── modelPresets.ts       # Model preset parameters & defaults
│   ├── settings.ts           # User settings and preferences
│   └── tools.ts              # Tool creation, sandbox & versioning
├── schemas/           # Strict Zod validation schemas for requests & responses
├── services/          # Pure business logic and database queries
└── utils/            # AES-256 encryption, password hashing, JWT utils
```

---

## 🔐 Secrets & Credential Vault Setup

The credential vault uses AES-256-GCM encryption with a master secret that lives strictly in deployment secrets, never in code or config files.

1. **Generate a 256-bit (32-byte) Base64 master key**:
   ```bash
   openssl rand -base64 32
   ```

2. **Local Development (`.dev.vars`)**:
   Add the generated key to your untracked `.dev.vars` file:
   ```env
   VAULT_ENCRYPTION_KEY=<your-32-byte-base64-key>
   JWT_SECRET=<your-jwt-secret>
   DATABASE_URL=postgresql://user:password@localhost:5432/agent_playground
   ```

3. **Cloudflare Deployment**:
   Set secrets in Cloudflare Workers via Wrangler:
   ```bash
   npx wrangler secret put VAULT_ENCRYPTION_KEY
   npx wrangler secret put JWT_SECRET
   ```

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v20+ recommended)
- [PostgreSQL](https://www.postgresql.org/) (v14+)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/)

### Setup

1. Clone the repository:
   ```bash
   git clone https://github.com/BubbleIndexOne/Agent-Playground-api.git
   cd Agent-Playground-api
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Run database migrations:
   ```bash
   npm run migrate:dev
   ```

4. Start development server:
   ```bash
   npm run dev
   ```

---

## 🧪 Testing & Validation

The codebase maintains rigorous automated test coverage across 51 test suites and 320+ unit and integration tests:

Run the test suite with Vitest:

```bash
npm test
```

Bundle the Worker:

```bash
npm run build
```

---

## 📄 License

This project is licensed under the MIT License.
