import { Hono } from "hono";
import { authMiddleware } from "@/middleware/auth.ts";
import { generateAIReplySuggestion, insertBotReply } from "@/db/queries/aiQueries.ts";
import type { User } from "@/db/queries/userQueries.ts";

type AIVariables = { user: User; userId: number; accountId: number };
const aiRoutes = new Hono<{ Variables: AIVariables }>();

aiRoutes.use("*", authMiddleware);

/**
 * POST /api/v1/conversations/:id/suggest-reply — VS-AI-001
 * Generates an AI reply suggestion for the agent based on conversation context.
 */
aiRoutes.post("/:id/suggest-reply", async (c) => {
  const accountId = c.get("accountId");
  const conversationId = Number(c.req.param("id"));

  if (!conversationId) {
    return c.json({ error: "Invalid conversation ID" }, 400);
  }

  const result = await generateAIReplySuggestion(conversationId, accountId);
  return c.json(result, 200);
});

/**
 * POST /api/v1/conversations/:id/auto-reply — VS-AI-002 & VS-COPILOT-002
 * Evaluates message against LLM Function Tool Registry first.
 * If tool call requested -> intercepts and returns tool_call decision.
 * Otherwise -> queries RAG Knowledge Base.
 */
aiRoutes.post("/:id/auto-reply", async (c) => {
  const accountId = c.get("accountId");
  const conversationId = Number(c.req.param("id"));

  if (!conversationId) {
    return c.json({ error: "Invalid conversation ID" }, 400);
  }

  // Fetch last message for context
  const suggestion = await generateAIReplySuggestion(conversationId, accountId);
  const userMessage = suggestion.suggestion;

  // 1. LLM Function Calling Tool Check (VS-COPILOT-002)
  const { evaluateLLMFunctionCall } = await import("@/lib/llmFunctionCalling.ts");
  const decision = await evaluateLLMFunctionCall(accountId, userMessage);

  if (decision.type === "tool_call" && decision.tool_call && decision.tool) {
    // VS-COPILOT-004: Human-in-the-Loop Approval Check
    if (decision.tool.requires_approval) {
      const { createActionProposal } = await import("@/db/queries/aiProposalQueries.ts");
      const proposal = await createActionProposal({
        account_id: accountId,
        conversation_id: conversationId,
        tool_id: Number(decision.tool.id),
        tool_name: decision.tool.name,
        arguments: decision.tool_call.arguments,
      });

      const proposalText = `⚠️ [AI Action Proposal] Tool '${decision.tool.name}' requires human approval before execution.\nArguments: ${JSON.stringify(decision.tool_call.arguments)}`;
      const botMessage = await insertBotReply({
        accountId,
        conversationId,
        body: proposalText,
      });

      return c.json(
        {
          ...botMessage,
          type: "action_proposal",
          requires_approval: true,
          proposal,
          tool_call: decision.tool_call,
          tool: decision.tool,
        },
        201
      );
    }

    // Auto-execute if requires_approval is false (VS-COPILOT-003)
    const { executeAIToolCall, summarizeActionOutcome } = await import("@/lib/actionDispatcher.ts");
    const executionResult = await executeAIToolCall(decision.tool, decision.tool_call.arguments);
    const summary = summarizeActionOutcome(decision.tool_call.tool_name, executionResult);

    const botMessage = await insertBotReply({
      accountId,
      conversationId,
      body: summary,
    });

    return c.json(
      {
        ...botMessage,
        type: "tool_call",
        requires_approval: false,
        tool_call: decision.tool_call,
        tool: decision.tool,
        execution_result: executionResult,
        ai_summary: summary,
      },
      201
    );
  }

  // 2. RAG Knowledge Base Fallback (VS-AI-002)
  const { searchRAGKnowledgeBase } = await import("@/db/queries/ragQueries.ts");
  const ragResult = await searchRAGKnowledgeBase(accountId, userMessage);

  let replyText = userMessage;
  if (ragResult.matchingArticles.length > 0) {
    const topDoc = ragResult.matchingArticles[0];
    replyText = `Based on our documentation (${topDoc.title}):\n${topDoc.content.slice(0, 300)}...\n\nDoes this help resolve your question?`;
  }

  const botMessage = await insertBotReply({
    accountId,
    conversationId,
    body: replyText,
  });

  return c.json({ ...botMessage, type: "text_response", rag_sources: ragResult.matchingArticles.map((a) => a.title) }, 201);
});

/**
 * GET /api/v1/conversations/knowledge-base — List Knowledge Base articles
 */
aiRoutes.get("/knowledge-base", async (c) => {
  const accountId = c.get("accountId");
  const { listKBArticles } = await import("@/db/queries/ragQueries.ts");
  const articles = await listKBArticles(accountId);
  return c.json(articles, 200);
});

/**
 * POST /api/v1/conversations/knowledge-base — Create Knowledge Base article
 */
aiRoutes.post("/knowledge-base", async (c) => {
  const accountId = c.get("accountId");
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (!body.title || !body.content) {
    return c.json({ error: "title and content are required" }, 422);
  }

  const { createKBArticle } = await import("@/db/queries/ragQueries.ts");
  const article = await createKBArticle({
    accountId,
    title: body.title,
    category: body.category,
    content: body.content,
    keywords: body.keywords,
  });

  return c.json(article, 201);
});

/**
 * DELETE /api/v1/conversations/knowledge-base/:id — Delete Knowledge Base article
 */
aiRoutes.delete("/knowledge-base/:id", async (c) => {
  const accountId = c.get("accountId");
  const id = Number(c.req.param("id"));

  const { deleteKBArticle } = await import("@/db/queries/ragQueries.ts");
  const deleted = await deleteKBArticle(id, accountId);
  if (!deleted) {
    return c.json({ error: "Article not found" }, 404);
  }
  return c.json({ status: "success" }, 200);
});

// ── VS-AI-003: Dialogflow Configuration ─────────────────────────

/**
 * GET /api/v1/conversations/dialogflow/configs — List Dialogflow configs for account
 */
aiRoutes.get("/dialogflow/configs", async (c) => {
  const accountId = c.get("accountId");
  const { listDialogflowConfigs } = await import("@/db/queries/dialogflowQueries.ts");
  const configs = await listDialogflowConfigs(accountId);
  // Mask credentials before returning
  const safe = configs.map((cfg: any) => ({ ...cfg, credentials: { client_email: (cfg.credentials as any)?.client_email, masked: true } }));
  return c.json({ configs: safe });
});

/**
 * POST /api/v1/conversations/dialogflow/configs — Upsert Dialogflow config (upload service account key)
 */
aiRoutes.post("/dialogflow/configs", async (c) => {
  const accountId = c.get("accountId");
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const { inbox_id, credentials, agent_type, cx_location, cx_agent_id, handoff_intent } = body;
  if (!inbox_id || !credentials || !credentials.project_id || !credentials.private_key || !credentials.client_email) {
    return c.json({ error: "inbox_id and valid service account credentials (project_id, private_key, client_email) are required" }, 400);
  }

  const { upsertDialogflowConfig } = await import("@/db/queries/dialogflowQueries.ts");
  const config = await upsertDialogflowConfig({
    account_id: accountId,
    inbox_id: Number(inbox_id),
    project_id: credentials.project_id,
    credentials,
    agent_type: agent_type ?? "es",
    cx_location: cx_location ?? undefined,
    cx_agent_id: cx_agent_id ?? undefined,
    handoff_intent: handoff_intent ?? "handoff",
  });

  return c.json({ config: { ...config, credentials: { client_email: credentials.client_email, masked: true } } }, 201);
});

/**
 * PATCH /api/v1/conversations/dialogflow/configs/:inbox_id/toggle — Enable/disable Dialogflow for inbox
 */
aiRoutes.patch("/dialogflow/configs/:inbox_id/toggle", async (c) => {
  const accountId = c.get("accountId");
  const inboxId = Number(c.req.param("inbox_id"));
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const { toggleDialogflowConfig } = await import("@/db/queries/dialogflowQueries.ts");
  const config = await toggleDialogflowConfig(accountId, inboxId, Boolean(body.enabled));
  if (!config) return c.json({ error: "Config not found" }, 404);
  return c.json({ config: { ...config, credentials: undefined } });
});

/**
 * DELETE /api/v1/conversations/dialogflow/configs/:inbox_id — Remove Dialogflow config
 */
aiRoutes.delete("/dialogflow/configs/:inbox_id", async (c) => {
  const accountId = c.get("accountId");
  const inboxId = Number(c.req.param("inbox_id"));
  const { deleteDialogflowConfig } = await import("@/db/queries/dialogflowQueries.ts");
  const deleted = await deleteDialogflowConfig(accountId, inboxId);
  if (!deleted) return c.json({ error: "Config not found" }, 404);
  return c.json({ success: true });
});

// ── VS-AI-003: Dialogflow Message Processing ─────────────────────

/**
 * POST /api/v1/conversations/:id/dialogflow-reply
 *
 * Routes an incoming message through Dialogflow.
 * - If intent triggers handoff → stores bot message + auto-assigns to human agent
 * - Otherwise → stores interactive bot response (buttons/cards/text)
 */
aiRoutes.post("/:id/dialogflow-reply", async (c) => {
  const accountId = c.get("accountId");
  const conversationId = Number(c.req.param("id"));
  if (!conversationId) return c.json({ error: "Invalid conversation ID" }, 400);

  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const userMessage: string = body.message ?? "";
  const inboxId: number = Number(body.inbox_id ?? 0);
  const sessionId = `conv-${conversationId}`;

  if (!userMessage) return c.json({ error: "message is required" }, 400);
  if (!inboxId) return c.json({ error: "inbox_id is required" }, 400);

  // Load config
  const { getDialogflowConfig } = await import("@/db/queries/dialogflowQueries.ts");
  const config = await getDialogflowConfig(accountId, inboxId);
  if (!config) return c.json({ error: "Dialogflow not configured for this inbox" }, 404);
  if (!config.enabled) return c.json({ error: "Dialogflow is disabled for this inbox" }, 400);

  // Call Dialogflow
  const { detectIntent, buildInteractiveMessage } = await import("@/lib/dialogflow.ts");
  let dfResult;
  try {
    dfResult = await detectIntent({
      text: userMessage,
      sessionId,
      config: {
        project_id: config.project_id,
        agent_type: config.agent_type,
        cx_location: config.cx_location,
        cx_agent_id: config.cx_agent_id,
        handoff_intent: config.handoff_intent,
        credentials: config.credentials,
      },
    });
  } catch (err: any) {
    return c.json({ error: `Dialogflow error: ${err.message}` }, 502);
  }

  // Store bot response messages
  const storedMessages = [];
  for (const msg of dfResult.messages.length > 0 ? dfResult.messages : [{ text: dfResult.fulfillment_text }]) {
    const { content_type, content_attributes, body: msgBody } = buildInteractiveMessage(msg as any);
    if (!msgBody) continue;

    const rows = await import("@/db/client.ts").then(({ default: db }) =>
      db.unsafe(
        `INSERT INTO messages
           (conversation_id, account_id, sender_type, sender_id, body, message_type, content_type, content_attributes)
         VALUES ($1, $2, 'bot', 0, $3, 'text', $4, $5::jsonb)
         RETURNING *`,
        [conversationId, accountId, msgBody, content_type, JSON.stringify(content_attributes)]
      )
    );
    storedMessages.push(rows[0]);
  }

  // Handoff: transfer to human agent
  let handoff_assigned = false;
  if (dfResult.is_handoff) {
    const { autoAssignConversation } = await import("@/db/queries/assignmentQueries.ts");
    await autoAssignConversation(conversationId, accountId);
    handoff_assigned = true;
  }

  return c.json({
    intent: dfResult.intent,
    confidence: dfResult.confidence,
    is_handoff: dfResult.is_handoff,
    handoff_assigned,
    messages: storedMessages,
  }, 201);
});

// ── VS-COPILOT-001: AI Tool Registry Endpoints ────────────────────

/**
 * GET /api/v1/conversations/tools — List all registered AI tools for account
 */
aiRoutes.get("/tools", async (c) => {
  const accountId = c.get("accountId");
  const { listAITools } = await import("@/db/queries/aiToolQueries.ts");
  const tools = await listAITools(accountId);
  return c.json({ tools });
});

/**
 * POST /api/v1/conversations/tools — Register a new AI tool
 */
aiRoutes.post("/tools", async (c) => {
  const accountId = c.get("accountId");
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const { name, description, endpoint_url, method, headers, parameters_schema, enabled } = body;

  if (!name || !description || !endpoint_url) {
    return c.json({ error: "name, description, and endpoint_url are required" }, 422);
  }

  const { createAITool } = await import("@/db/queries/aiToolQueries.ts");
  const tool = await createAITool({
    account_id: accountId,
    name,
    description,
    endpoint_url,
    method,
    headers,
    parameters_schema: parameters_schema ?? {},
    enabled,
  });

  return c.json({ tool }, 201);
});

/**
 * GET /api/v1/conversations/tools/:id — Get single AI tool
 */
aiRoutes.get("/tools/:id", async (c) => {
  const accountId = c.get("accountId");
  const id = Number(c.req.param("id"));
  const { getAITool } = await import("@/db/queries/aiToolQueries.ts");
  const tool = await getAITool(id, accountId);
  if (!tool) return c.json({ error: "Tool not found" }, 404);
  return c.json({ tool });
});

/**
 * PATCH /api/v1/conversations/tools/:id — Update AI tool definition or toggle
 */
aiRoutes.patch("/tools/:id", async (c) => {
  const accountId = c.get("accountId");
  const id = Number(c.req.param("id"));
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const { updateAITool } = await import("@/db/queries/aiToolQueries.ts");
  const tool = await updateAITool(id, accountId, body);
  if (!tool) return c.json({ error: "Tool not found" }, 404);
  return c.json({ tool });
});

/**
 * DELETE /api/v1/conversations/tools/:id — Delete AI tool definition
 */
aiRoutes.delete("/tools/:id", async (c) => {
  const accountId = c.get("accountId");
  const id = Number(c.req.param("id"));

  const { deleteAITool } = await import("@/db/queries/aiToolQueries.ts");
  const deleted = await deleteAITool(id, accountId);
  if (!deleted) return c.json({ error: "Tool not found" }, 404);
  return c.json({ success: true });
});

/**
 * POST /api/v1/conversations/tools/:id/execute — Execute tool call action (VS-COPILOT-003)
 */
aiRoutes.post("/tools/:id/execute", async (c) => {
  const accountId = c.get("accountId");
  const id = Number(c.req.param("id"));

  let body: any;
  try { body = await c.req.json(); } catch { body = {}; }

  const { getAITool } = await import("@/db/queries/aiToolQueries.ts");
  const tool = await getAITool(id, accountId);
  if (!tool) return c.json({ error: "Tool not found" }, 404);
  if (!tool.enabled) return c.json({ error: "Tool is disabled" }, 400);

  const { executeAIToolCall, summarizeActionOutcome } = await import("@/lib/actionDispatcher.ts");
  const result = await executeAIToolCall(tool, body.arguments ?? body);
  const summary = summarizeActionOutcome(tool.name, result);

  return c.json({
    tool_id: id,
    tool_name: tool.name,
    result,
    summary,
  }, 200);
});

// ── VS-COPILOT-004: Action Proposals Review Endpoints ─────────────

/**
 * GET /api/v1/conversations/:id/proposals — List action proposals for conversation
 */
aiRoutes.get("/:id/proposals", async (c) => {
  const accountId = c.get("accountId");
  const conversationId = Number(c.req.param("id"));
  if (!conversationId) return c.json({ error: "Invalid conversation ID" }, 400);

  const { listProposalsForConversation } = await import("@/db/queries/aiProposalQueries.ts");
  const proposals = await listProposalsForConversation(conversationId, accountId);
  return c.json({ proposals });
});

/**
 * POST /api/v1/conversations/proposals/:proposal_id/review
 * Approves or Rejects an AI action proposal.
 * If approved -> resumes Action Dispatcher, executes tool call, posts bot response message to conversation.
 * If rejected -> marks proposal as rejected.
 */
aiRoutes.post("/proposals/:proposal_id/review", async (c) => {
  const accountId = c.get("accountId");
  const userId = c.get("userId");
  const proposalId = Number(c.req.param("proposal_id"));
  if (!proposalId) return c.json({ error: "Invalid proposal ID" }, 400);

  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const action: "approve" | "reject" = body.action;
  if (action !== "approve" && action !== "reject") {
    return c.json({ error: "action must be 'approve' or 'reject'" }, 422);
  }

  const { getActionProposal, updateProposalStatus } = await import("@/db/queries/aiProposalQueries.ts");
  const proposal = await getActionProposal(proposalId, accountId);
  if (!proposal) return c.json({ error: "Proposal not found" }, 404);
  if (proposal.status !== "pending") return c.json({ error: `Proposal already ${proposal.status}` }, 400);

  if (action === "reject") {
    const updated = await updateProposalStatus(proposalId, accountId, "rejected", userId);
    return c.json({ proposal: updated, message: "Proposal rejected" }, 200);
  }

  // Approved: resume Action Dispatcher & execute tool call
  const { getAITool } = await import("@/db/queries/aiToolQueries.ts");
  const tool = await getAITool(proposal.tool_id, accountId);
  if (!tool) return c.json({ error: "Associated tool definition not found" }, 404);

  const { executeAIToolCall, summarizeActionOutcome } = await import("@/lib/actionDispatcher.ts");
  const executionResult = await executeAIToolCall(tool, proposal.arguments);
  const summary = summarizeActionOutcome(tool.name, executionResult);

  const updatedProposal = await updateProposalStatus(
    proposalId,
    accountId,
    "approved",
    userId,
    executionResult as any
  );

  // Post execution outcome to conversation
  await insertBotReply({
    accountId,
    conversationId: proposal.conversation_id,
    body: `✅ [Human Agent Approved Action] ${summary}`,
  });

  return c.json(
    {
      proposal: updatedProposal,
      execution_result: executionResult,
      ai_summary: summary,
    },
    200
  );
});

export { aiRoutes };

