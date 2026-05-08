import { z } from "zod";
import type { SecrClient } from "@secr/sdk";
import { SecrApiError } from "@secr/sdk";
import type { McpConfig } from "../config.js";
import { resolveParams } from "../helpers.js";
import { formatApiError } from "../error-messages.js";

export const listSecretsParams = {
  search: z.string().optional().describe("Filter keys by search term"),
  org: z.string().optional().describe("Organization slug"),
  project: z.string().optional().describe("Project slug"),
  environment: z.string().optional().describe("Environment slug (e.g. development, staging, production)"),
};

export function createListSecretsHandler(client: SecrClient, config: McpConfig) {
  return async (args: { search?: string; org?: string; project?: string; environment?: string }) => {
    const resolved = resolveParams(args, config);
    if (!resolved.ok) {
      return { content: [{ type: "text" as const, text: resolved.error }], isError: true };
    }

    const { org, project, environment } = resolved.params;

    try {
      const result = await client.listKeys(org, project, environment, {
        search: args.search,
      });

      if (result.keys.length === 0) {
        return { content: [{ type: "text" as const, text: "No secrets found." }] };
      }

      const lines = result.keys.map((k) => {
        const desc = k.description ? ` — ${k.description}` : "";
        return `${k.key}${desc}`;
      });
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    } catch (err) {
      if (err instanceof SecrApiError) {
        return { content: [{ type: "text" as const, text: formatApiError(err) }], isError: true };
      }
      throw err;
    }
  };
}
