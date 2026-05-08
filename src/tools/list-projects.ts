import { z } from "zod";
import type { SecrClient } from "@secr/sdk";
import { SecrApiError } from "@secr/sdk";
import type { McpConfig } from "../config.js";
import { formatApiError } from "../error-messages.js";

export const listProjectsParams = {
  org: z.string().optional().describe("Organization slug (resolved from config if omitted)"),
};

export function createListProjectsHandler(client: SecrClient, config: McpConfig) {
  return async (args: { org?: string }) => {
    // Resolve org: explicit arg → config → getMe() lookup
    let orgId = args.org || config.org;

    if (!orgId) {
      try {
        const me = await client.getMe();
        if (me.orgs.length === 0) {
          return {
            content: [{ type: "text" as const, text: "No organizations found for this token." }],
            isError: true,
          };
        }
        orgId = me.orgs[0].slug;
      } catch (err) {
        if (err instanceof SecrApiError) {
          return { content: [{ type: "text" as const, text: formatApiError(err) }], isError: true };
        }
        throw err;
      }
    }

    try {
      const result = await client.listProjects(orgId);

      if (result.projects.length === 0) {
        return { content: [{ type: "text" as const, text: "No projects found." }] };
      }

      const lines = result.projects.map((p) => {
        const envSlugs = p.environments.map((e) => e.slug).join(", ");
        return `${p.slug} — ${p.name} (${p.secretCount} secrets, envs: ${envSlugs})`;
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
