/**
 * VS-COPILOT-002: LLM Function Calling Engine
 *
 * Evaluates user messages against registered AI tools to determine if a function tool call is requested.
 * Parsed tool call intents return structured ToolCallDecision objects containing the selected tool,
 * arguments, and execution plan.
 */

import { listAITools, AITool } from "@/db/queries/aiToolQueries.ts";

export interface ToolCallRequest {
  tool_name: string;
  arguments: Record<string, unknown>;
  thought_process?: string;
}

export interface ToolCallDecision {
  type: "tool_call" | "text_response";
  text?: string;
  tool_call?: ToolCallRequest;
  tool?: AITool;
}

/**
 * evaluateLLMFunctionCall
 * Evaluates user input message against active AI Tools for an account.
 * Determines if intent matches a tool or should fall back to plain text / RAG response.
 */
export async function evaluateLLMFunctionCall(
  accountId: number,
  userMessage: string
): Promise<ToolCallDecision> {
  const tools = await listAITools(accountId);
  const activeTools = tools.filter((t) => t.enabled);

  if (activeTools.length === 0) {
    return { type: "text_response", text: userMessage };
  }

  const lower = userMessage.toLowerCase();

  // Pattern match intent against registered active tools
  for (const tool of activeTools) {
    const toolNameWords = tool.name.toLowerCase().split("_");
    const descWords = tool.description.toLowerCase().split(" ");

    const matchesName = toolNameWords.some((word) => word.length > 2 && lower.includes(word));
    const matchesDesc = descWords.some((word) => word.length > 4 && lower.includes(word));

    if (matchesName || matchesDesc) {
      // Extract arguments from message (e.g. order_id, ID digits, email)
      const args: Record<string, unknown> = {};
      const schemaObj = typeof tool.parameters_schema === "string" ? JSON.parse(tool.parameters_schema) : tool.parameters_schema;
      const schemaProps = schemaObj?.properties ?? {};

      // Common parameter extraction heuristics
      for (const propKey of Object.keys(schemaProps)) {
        if (propKey.includes("id") || propKey.includes("number") || propKey.includes("order")) {
          const match = userMessage.match(/#?([A-Za-z0-9_-]+[0-9]+[A-Za-z0-9_-]*)/);
          if (match) {
            args[propKey] = match[1];
          } else {
            const fallback = userMessage.match(/#?([A-Za-z0-9_-]{4,})/);
            if (fallback) args[propKey] = fallback[1];
          }
        } else if (propKey.includes("email")) {
          const match = userMessage.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
          if (match) args[propKey] = match[0];
        } else if (propKey.includes("reason")) {
          args[propKey] = userMessage;
        }
      }

      return {
        type: "tool_call",
        tool,
        tool_call: {
          tool_name: tool.name,
          arguments: args,
          thought_process: `User requested action matching capability '${tool.name}' (${tool.description})`,
        },
      };
    }
  }

  return { type: "text_response", text: userMessage };
}
