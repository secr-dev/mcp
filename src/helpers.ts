import type { McpConfig } from "./config.js";

interface ResolveParamsInput {
  org?: string;
  project?: string;
  environment?: string;
}

interface ResolvedParams {
  org: string;
  project: string;
  environment: string;
}

type ResolveResult =
  | { ok: true; params: ResolvedParams }
  | { ok: false; error: string };

export function resolveParams(
  args: ResolveParamsInput,
  config: McpConfig,
  opts: { needsEnv: boolean } = { needsEnv: true },
): ResolveResult {
  const org = args.org || config.org;
  const project = args.project || config.project;
  const environment = args.environment || config.environment;

  if (!org) {
    return {
      ok: false,
      error:
        'Missing `org`. Provide it as an argument, set the SECR_ORG environment variable, or add `"org": "your-org-slug"` to .secr.json in the project root. Use list_projects to see available organizations and projects.',
    };
  }
  if (!project) {
    return {
      ok: false,
      error:
        'Missing `project`. Provide it as an argument, set the SECR_PROJECT environment variable, or add `"project": "your-project-slug"` to .secr.json. Use list_projects to see available projects.',
    };
  }
  if (opts.needsEnv && !environment) {
    return {
      ok: false,
      error:
        'Missing `environment`. Provide it as an argument, set the SECR_ENVIRONMENT environment variable, or add `"defaultEnvironment": "development"` to .secr.json. Use list_environments to see available environments.',
    };
  }

  return { ok: true, params: { org, project, environment: environment || "" } };
}
