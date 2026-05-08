import type { SecrClient } from "@secr/sdk";
import type { McpGatewayConfig } from "@secr/shared";

interface ToolCallReport {
  toolName: string;
  parameters?: Record<string, unknown>;
  status: "success" | "error" | "denied" | "approval_required";
  errorMessage?: string;
  durationMs?: number;
  environment?: string;
  project?: string;
}

interface SlidingWindowEntry {
  timestamp: number;
}

/**
 * MCP Gateway — enforces tool-level governance for agent MCP tool calls.
 * Fetches config from the API on init, then evaluates locally.
 */
export class McpGateway {
  private client: SecrClient;
  private config: McpGatewayConfig | null = null;
  private minuteWindow: SlidingWindowEntry[] = [];
  private hourWindow: SlidingWindowEntry[] = [];

  constructor(client: SecrClient) {
    this.client = client;
  }

  /**
   * Fetch gateway config from the API. Gracefully falls back to allow-all on error.
   */
  async initialize(): Promise<void> {
    try {
      const data = await this.client.getGatewayConfig();
      this.config = data.config ?? null;
    } catch {
      // Fallback: allow all — gateway is optional
      this.config = null;
    }
  }

  /**
   * Check if a tool call is allowed based on cached config.
   */
  checkToolAccess(toolName: string, environment?: string): {
    allowed: boolean;
    reason?: string;
    requiresApproval?: boolean;
  } {
    if (!this.config) {
      return { allowed: true };
    }

    // Denied tools always block
    if (this.config.deniedTools?.includes(toolName)) {
      return { allowed: false, reason: `Tool '${toolName}' is denied by gateway policy` };
    }

    // If allowedTools is set, tool must be in the list
    if (this.config.allowedTools && !this.config.allowedTools.includes(toolName)) {
      return { allowed: false, reason: `Tool '${toolName}' is not in the allowed tools list` };
    }

    // Check require-approval
    if (this.config.requireApprovalTools?.includes(toolName)) {
      return { allowed: true, requiresApproval: true };
    }
    if (environment && this.config.requireApprovalEnvironments?.includes(environment)) {
      return { allowed: true, requiresApproval: true };
    }

    return { allowed: true };
  }

  /**
   * Check in-memory rate limits using sliding window counters.
   */
  checkRateLimit(): { allowed: boolean; retryAfterSeconds?: number } {
    if (!this.config) return { allowed: true };

    const now = Date.now();

    // Clean old entries
    if (this.config.maxRequestsPerMinute) {
      this.minuteWindow = this.minuteWindow.filter((e) => now - e.timestamp < 60_000);
      if (this.minuteWindow.length >= this.config.maxRequestsPerMinute) {
        return { allowed: false, retryAfterSeconds: 60 };
      }
    }

    if (this.config.maxRequestsPerHour) {
      this.hourWindow = this.hourWindow.filter((e) => now - e.timestamp < 3_600_000);
      if (this.hourWindow.length >= this.config.maxRequestsPerHour) {
        return { allowed: false, retryAfterSeconds: 3600 };
      }
    }

    // Record this request
    this.minuteWindow.push({ timestamp: now });
    this.hourWindow.push({ timestamp: now });

    return { allowed: true };
  }

  /**
   * Report a tool call to the API. Fire-and-forget.
   */
  reportToolCall(data: ToolCallReport): void {
    const redacted = data.parameters ? this.redactParameters(data.parameters) : undefined;
    this.client.reportToolCall({
      ...data,
      parameters: redacted,
    }).catch(() => {}); // Never throw
  }

  /**
   * Ask the server whether a one-shot approval grant exists for this tool. If
   * yes, the server marks it consumed atomically — caller must proceed.
   */
  async checkApprovalGrant(toolName: string): Promise<{ granted: boolean; note?: string | null }> {
    try {
      return await this.client.checkActiveGrant(toolName);
    } catch {
      return { granted: false };
    }
  }

  /**
   * Redact sensitive parameter values (e.g., secret values in set_secret calls).
   */
  redactParameters(params: Record<string, unknown>): Record<string, unknown> {
    const result = { ...params };
    if ("value" in result) {
      result.value = "[REDACTED]";
    }
    return result;
  }
}

/**
 * Wrap a tool handler with gateway checks.
 */
export function withGateway<T>(
  gateway: McpGateway,
  toolName: string,
  handler: (params: T) => Promise<any>,
  getEnvironment?: (params: T) => string | undefined,
  getProject?: (params: T) => string | undefined,
): (params: T) => Promise<any> {
  return async (params: T) => {
    const start = Date.now();
    const environment = getEnvironment?.(params);
    const project = getProject?.(params);

    // Check tool access
    const access = gateway.checkToolAccess(toolName, environment);
    if (!access.allowed) {
      gateway.reportToolCall({
        toolName,
        parameters: params as Record<string, unknown>,
        status: "denied",
        errorMessage: access.reason,
        environment,
        project,
      });
      return {
        content: [{ type: "text" as const, text: `Access denied: ${access.reason}` }],
        isError: true,
      };
    }

    if (access.requiresApproval) {
      const grant = await gateway.checkApprovalGrant(toolName);
      if (!grant.granted) {
        gateway.reportToolCall({
          toolName,
          parameters: params as Record<string, unknown>,
          status: "approval_required",
          environment,
          project,
        });
        return {
          content: [{ type: "text" as const, text: "This action requires approval. Please contact your admin." }],
          isError: true,
        };
      }
      // Grant consumed — proceed; the existing approved row stands as the audit
      // record (no additional report needed, the post-execution success report
      // below carries the outcome).
    }

    // Check rate limit
    const rateLimit = gateway.checkRateLimit();
    if (!rateLimit.allowed) {
      gateway.reportToolCall({
        toolName,
        parameters: params as Record<string, unknown>,
        status: "denied",
        errorMessage: `Rate limit exceeded. Retry after ${rateLimit.retryAfterSeconds}s`,
        environment,
        project,
      });
      return {
        content: [{ type: "text" as const, text: `Rate limit exceeded. Retry after ${rateLimit.retryAfterSeconds} seconds.` }],
        isError: true,
      };
    }

    // Execute handler
    try {
      const result = await handler(params);
      const durationMs = Date.now() - start;
      gateway.reportToolCall({
        toolName,
        parameters: params as Record<string, unknown>,
        status: "success",
        durationMs,
        environment,
        project,
      });
      return result;
    } catch (err: any) {
      const durationMs = Date.now() - start;
      gateway.reportToolCall({
        toolName,
        parameters: params as Record<string, unknown>,
        status: "error",
        errorMessage: err.message,
        durationMs,
        environment,
        project,
      });
      throw err;
    }
  };
}
