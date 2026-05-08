import { z } from "zod";
import type { SecrClient } from "@secr/sdk";
import { SecrApiError } from "@secr/sdk";
import type { McpConfig } from "../config.js";
import { resolveParams } from "../helpers.js";
import { formatApiError } from "../error-messages.js";

export const setSecretParams = {
  key: z.string().describe("The secret key name"),
  value: z.string().describe("The secret value"),
  org: z.string().optional().describe("Organization slug"),
  project: z.string().optional().describe("Project slug"),
  environment: z.string().optional().describe("Environment slug (e.g. development, staging, production)"),
};

export function createSetSecretHandler(client: SecrClient, config: McpConfig) {
  return async (args: { key: string; value: string; org?: string; project?: string; environment?: string }) => {
    const resolved = resolveParams(args, config);
    if (!resolved.ok) {
      return { content: [{ type: "text" as const, text: resolved.error }], isError: true };
    }

    const { org, project, environment } = resolved.params;

    try {
      const result = await client.setSecret(org, project, environment, args.key, args.value);
      return {
        content: [{ type: "text" as const, text: `Set ${result.key} (version ${result.version}) in ${org}/${project}/${environment}` }],
      };
    } catch (err) {
      if (err instanceof SecrApiError) {
        return { content: [{ type: "text" as const, text: formatApiError(err) }], isError: true };
      }
      throw err;
    }
  };
}
