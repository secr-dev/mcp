import { z } from "zod";
import type { SecrClient } from "@secr/sdk";
import { SecrApiError } from "@secr/sdk";
import type { McpConfig } from "../config.js";
import { resolveParams } from "../helpers.js";
import { formatApiError } from "../error-messages.js";

export const getProjectInfoParams = {
  org: z.string().optional().describe("Organization slug"),
  project: z.string().optional().describe("Project slug"),
};

export function createGetProjectInfoHandler(client: SecrClient, config: McpConfig) {
  return async (args: { org?: string; project?: string }) => {
    const resolved = resolveParams(args, config, { needsEnv: false });
    if (!resolved.ok) {
      return { content: [{ type: "text" as const, text: resolved.error }], isError: true };
    }

    const { org, project } = resolved.params;

    try {
      const result = await client.getProject(org, project);

      const envList = result.environments.length > 0
        ? result.environments.map((e) => `  - ${e.slug} (${e.name})`).join("\n")
        : "  (none)";

      const text = [
        `Project: ${result.name}`,
        `Slug: ${result.slug}`,
        `ID: ${result.id}`,
        `Secrets: ${result.secretCount}`,
        `Environments:\n${envList}`,
      ].join("\n");

      return { content: [{ type: "text" as const, text }] };
    } catch (err) {
      if (err instanceof SecrApiError) {
        return { content: [{ type: "text" as const, text: formatApiError(err) }], isError: true };
      }
      throw err;
    }
  };
}
