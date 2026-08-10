# 💬 Xatwoot — Open-Source Enterprise Omnichannel Customer Engagement Platform

Xatwoot is a next-generation, high-performance, multi-tenant customer messaging and support platform built for the modern enterprise. 

Powered by **Bun**, **Hono**, **PostgreSQL**, **Redis**, and **React**, Xatwoot is designed to handle immense scale while offering cutting-edge **Autonomous AI Copilot** capabilities, bypassing the traditional bottlenecks of legacy helpdesks.

---

## 🚀 Key Features

### 🌐 Omnichannel Inboxes
- **Unified Web Widget:** A seamless, customizable website live chat widget.
- **WhatsApp Cloud API & Instagram DM:** Native integrations to receive and reply to Meta channels directly from the CRM panel.
- **Email Channel (IMAP/SMTP):** Automatically parse inbound emails and send replies outbound.

### 🤖 Autonomous AI Copilot (Phase 9)
- **RAG Knowledge Base:** Instant, accurate auto-replies powered by Semantic & Keyword matching against your company's documentation.
- **Dialogflow Integration:** Visual chatbot routing and interactive rich messages.
- **LLM Function Calling Engine:** The AI can intelligently route intent to registered API Tools.
- **Autonomous Action Dispatcher:** The AI can execute real-world API requests (like *Canceling Orders*).
- **Human-in-the-Loop Approvals:** Sensitive AI actions require a single-click agent approval for absolute safety.

### 🏢 Enterprise Workflow & Productivity
- **Teams & Departments Routing:** Smart Round-Robin assignment targeting specific departments.
- **SLA Management & Auto-Escalation:** Never breach a contract; tickets escalate visually when limits are near.
- **Canned Responses & Private Notes:** Slash commands for quick replies (`/refund`) and `@mentions` for internal agent collaboration.
- **Conversation Labels & Custom Attributes:** Tag conversations and inject arbitrary JSON metadata (`order_id`, `tier`).
- **Twilio WebRTC VoIP:** Built-in softphone; agents can make and receive calls directly from the browser.
- **Outbound Blast Campaigns:** Send proactive messages to filtered audiences.

### 📊 Scalability, Integrations & Analytics
- **Redis Pub/Sub WebSocket Engine:** Real-time horizontal scaling across multiple servers.
- **Outbound Event Subscriptions (Webhooks):** Sync chat events securely in real-time to internal corporate servers via HMAC SHA-256 webhooks.
- **Advanced Visual Analytics:** Gorgeous interactive charts (Recharts) for volume trends, agent performance, and busy-hour heatmaps.
- **SSO (SAML) & RBAC:** Role-Based Access Control and secure enterprise single sign-on.
- **CSAT Surveys & Customer Journey Tracking:** Detailed historical timelines of user actions.

---

## 🚀 Quick Start (Local Development)

### Prerequisites
- [Bun](https://bun.sh) (v1.2+)
- PostgreSQL (v14+)
- Redis (for Pub/Sub WebSocket scaling & Queues)

### Installation & Run

```bash
# 1. Install dependencies
bun install

# 2. Copy environment file
cp .env.example .env

# 3. Run database migrations & seed
bun run migrate
bun run seed

# 4. Start backend server
bun run dev
```

The server will start on `http://localhost:3000`.

---

## 🐳 Deployment with Docker Compose

To deploy Xatwoot along with PostgreSQL and Redis containerized via Docker:

```bash
# Start Xatwoot app, PostgreSQL, and Redis databases
docker-compose up -d --build
```

Access the application at `http://localhost:3000`.

---

## 📚 API Documentation

Interactive OpenAPI / Swagger UI documentation is available at:
- **Swagger UI:** `http://localhost:3000/api/docs`
- **OpenAPI 3.0 Spec JSON:** `http://localhost:3000/api/docs/openapi.json`

---
*Xatwoot — Redefining Customer Experience with the Speed of Bun and the Brain of Agentic AI.*
