import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface McpConfig {
  token: string;
  apiUrl?: string;
  org?: string;
  project?: string;
  environment?: string;
  useSessionTokens?: boolean;
}

interface SecrJson {
  org?: string;
  project?: string;
  defaultEnvironment?: string;
}

function loadSecrJson(dir = process.cwd()): SecrJson | null {
  try {
    const raw = readFileSync(join(dir, ".secr.json"), "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function resolveConfig(): McpConfig {
  const token = process.env.SECR_TOKEN;
  if (!token) {
    throw new Error(
      "SECR_TOKEN environment variable is required. Create an agent token with `secr agents create`.",
    );
  }

  const secrJson = loadSecrJson();

  return {
    token,
    apiUrl: process.env.SECR_API_URL,
    org: process.env.SECR_ORG || secrJson?.org,
    project: process.env.SECR_PROJECT || secrJson?.project,
    environment:
      process.env.SECR_ENVIRONMENT || secrJson?.defaultEnvironment,
    useSessionTokens: process.env.SECR_USE_SESSION_TOKENS?.toLowerCase() !== "false",
  };
}
