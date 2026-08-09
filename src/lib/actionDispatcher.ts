/**
 * VS-COPILOT-003: Autonomous Action Dispatcher
 *
 * Safely executes HTTP REST API requests requested by the LLM Function Calling Engine
 * and formats the execution outcome so the AI can synthesize a final response for the customer.
 */

import { AITool } from "@/db/queries/aiToolQueries.ts";

export interface ActionExecutionResult {
  success: boolean;
  status: number;
  data: Record<string, unknown> | string;
  error?: string;
  execution_time_ms: number;
}

/**
 * executeAIToolCall
 * Executes the actual HTTP REST API call targeting tool.endpoint_url
 * with tool.method, custom headers, and tool arguments.
 */
export async function executeAIToolCall(
  tool: AITool,
  args: Record<string, unknown>
): Promise<ActionExecutionResult> {
  const startTime = Date.now();

  const parsedHeaders = typeof tool.headers === "string" ? JSON.parse(tool.headers) : (tool.headers ?? {});
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Xatwoot-AI-Copilot/1.0",
    ...parsedHeaders,
  };

  const method = (tool.method ?? "POST").toUpperCase();
  let url = tool.endpoint_url;
  let fetchBody: string | undefined = undefined;

  if (method === "GET") {
    const urlObj = new URL(url);
    for (const [k, v] of Object.entries(args)) {
      if (v !== undefined && v !== null) {
        urlObj.searchParams.append(k, String(v));
      }
    }
    url = urlObj.toString();
  } else {
    fetchBody = JSON.stringify(args);
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: fetchBody,
    });

    const execution_time_ms = Date.now() - startTime;
    let data: any;
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    return {
      success: response.ok,
      status: response.status,
      data,
      execution_time_ms,
    };
  } catch (err: any) {
    return {
      success: false,
      status: 500,
      data: {},
      error: err.message ?? "Failed to connect to tool endpoint",
      execution_time_ms: Date.now() - startTime,
    };
  }
}

/**
 * summarizeActionOutcome
 * Takes the raw HTTP action result and synthesizes a human-friendly AI summary string.
 */
export function summarizeActionOutcome(
  toolName: string,
  result: ActionExecutionResult
): string {
  if (result.success) {
    const responseDetail =
      typeof result.data === "object"
        ? JSON.stringify(result.data)
        : String(result.data);
    return `✅ Action '${toolName}' executed successfully. Result: ${responseDetail}`;
  } else {
    return `⚠️ Action '${toolName}' failed with status ${result.status}. Error: ${result.error ?? JSON.stringify(result.data)}`;
  }
}
