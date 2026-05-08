import { z } from "zod";
import type { SecrClient } from "@secr/sdk";
import { SecrApiError } from "@secr/sdk";
import type { McpConfig } from "../config.js";
import { resolveParams } from "../helpers.js";
import { formatApiError } from "../error-messages.js";

export const getSecretParams = {
  key: z.string().describe("The secret key name to retrieve"),
  org: z.string().optional().describe("Organization slug"),
  project: z.string().optional().describe("Project slug"),
  environment: z.string().optional().describe("Environment slug (e.g. development, staging, production)"),
};

export function createGetSecretHandler(client: SecrClient, config: McpConfig) {
  return async (args: { key: string; org?: string; project?: string; environment?: string }) => {
    const resolved = resolveParams(args, config);
    if (!resolved.ok) {
      return { content: [{ type: "text" as const, text: resolved.error }], isError: true };
    }

    const { org, project, environment } = resolved.params;

    try {
      const result = await client.pullSecrets(org, project, environment, { search: args.key });
      const secret = result.secrets.find((s) => s.key === args.key);

      if (!secret) {
        return { content: [{ type: "text" as const, text: `Secret "${args.key}" not found in ${org}/${project}/${environment}` }], isError: true };
      }

      return { content: [{ type: "text" as const, text: `${secret.key}=${secret.value}` }] };
    } catch (err) {
      if (err instanceof SecrApiError) {
        return { content: [{ type: "text" as const, text: formatApiError(err) }], isError: true };
      }
      throw err;
    }
  };
}
