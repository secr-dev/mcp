import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SecrClient } from "@secr/sdk";
import { SecrApiError } from "@secr/sdk";
import type { McpConfig } from "../config.js";
import { resolveParams } from "../helpers.js";
import { formatApiError } from "../error-messages.js";
import { createGetSecretHandler } from "../tools/get-secret.js";
import { createListSecretsHandler } from "../tools/list-secrets.js";
import { createSetSecretHandler } from "../tools/set-secret.js";
import { createDeleteSecretHandler } from "../tools/delete-secret.js";
import { createListEnvironmentsHandler } from "../tools/list-envs.js";
import { createGetProjectInfoHandler } from "../tools/get-project-info.js";
import { createListProjectsHandler } from "../tools/list-projects.js";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function mockClient(overrides: Partial<SecrClient> = {}): SecrClient {
  return {
    pullSecrets: vi.fn(),
    listKeys: vi.fn(),
    setSecret: vi.fn(),
    deleteSecret: vi.fn(),
    getProject: vi.fn(),
    getMe: vi.fn(),
    listProjects: vi.fn(),
    ...overrides,
  } as unknown as SecrClient;
}

const fullConfig: McpConfig = {
  token: "secr_agent_test",
  org: "my-org",
  project: "my-proj",
  environment: "development",
};

const minimalConfig: McpConfig = {
  token: "secr_agent_test",
};

// ─── resolveParams ────────────────────────────────────────────────────────────

describe("resolveParams", () => {
  it("uses config defaults when args are empty", () => {
    const result = resolveParams({}, fullConfig);
    expect(result).toEqual({
      ok: true,
      params: { org: "my-org", project: "my-proj", environment: "development" },
    });
  });

  it("prefers explicit args over config", () => {
    const result = resolveParams(
      { org: "other-org", project: "other-proj", environment: "staging" },
      fullConfig,
    );
    expect(result).toEqual({
      ok: true,
      params: { org: "other-org", project: "other-proj", environment: "staging" },
    });
  });

  it("returns actionable error when org is missing", () => {
    const result = resolveParams({}, minimalConfig);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("SECR_ORG");
      expect(result.error).toContain(".secr.json");
      expect(result.error).toContain("list_projects");
    }
  });

  it("returns actionable error when project is missing", () => {
    const result = resolveParams({ org: "x" }, minimalConfig);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("SECR_PROJECT");
      expect(result.error).toContain("list_projects");
    }
  });

  it("returns actionable error when environment is missing", () => {
    const result = resolveParams({ org: "x", project: "y" }, minimalConfig);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("SECR_ENVIRONMENT");
      expect(result.error).toContain("list_environments");
    }
  });

  it("skips environment check when needsEnv=false", () => {
    const result = resolveParams({ org: "x", project: "y" }, minimalConfig, { needsEnv: false });
    expect(result.ok).toBe(true);
  });
});

// ─── get_secret ───────────────────────────────────────────────────────────────

describe("get_secret", () => {
  it("returns secret value", async () => {
    const client = mockClient({
      pullSecrets: vi.fn().mockResolvedValue({
        secrets: [{ key: "API_KEY", value: "sk-123" }],
      }),
    });
    const handler = createGetSecretHandler(client, fullConfig);
    const result = await handler({ key: "API_KEY" });
    expect(result.content[0].text).toBe("API_KEY=sk-123");
    expect(result).not.toHaveProperty("isError");
  });

  it("returns error when secret not found", async () => {
    const client = mockClient({
      pullSecrets: vi.fn().mockResolvedValue({ secrets: [] }),
    });
    const handler = createGetSecretHandler(client, fullConfig);
    const result = await handler({ key: "MISSING" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("not found");
  });

  it("returns error when params missing", async () => {
    const client = mockClient();
    const handler = createGetSecretHandler(client, minimalConfig);
    const result = await handler({ key: "X" });
    expect(result.isError).toBe(true);
  });

  it("returns actionable 403 error", async () => {
    const client = mockClient({
      pullSecrets: vi.fn().mockRejectedValue(new SecrApiError("Forbidden", 403, "forbidden")),
    });
    const handler = createGetSecretHandler(client, fullConfig);
    const result = await handler({ key: "X" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Permission denied");
    expect(result.content[0].text).toContain("scope");
  });

  it("returns actionable 401 error", async () => {
    const client = mockClient({
      pullSecrets: vi.fn().mockRejectedValue(new SecrApiError("Invalid token", 401, "unauthorized")),
    });
    const handler = createGetSecretHandler(client, fullConfig);
    const result = await handler({ key: "X" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Authentication failed");
    expect(result.content[0].text).toContain("SECR_TOKEN");
  });
});

// ─── list_secrets ─────────────────────────────────────────────────────────────

describe("list_secrets", () => {
  it("returns key names", async () => {
    const client = mockClient({
      listKeys: vi.fn().mockResolvedValue({
        keys: [
          { key: "DB_URL", description: "Database URL" },
          { key: "API_KEY", description: null },
        ],
      }),
    });
    const handler = createListSecretsHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toBe("DB_URL — Database URL\nAPI_KEY");
  });

  it("returns no secrets message", async () => {
    const client = mockClient({
      listKeys: vi.fn().mockResolvedValue({ keys: [] }),
    });
    const handler = createListSecretsHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toBe("No secrets found.");
  });
});

// ─── set_secret ───────────────────────────────────────────────────────────────

describe("set_secret", () => {
  it("sets a secret", async () => {
    const client = mockClient({
      setSecret: vi.fn().mockResolvedValue({ key: "NEW_KEY", version: 1 }),
    });
    const handler = createSetSecretHandler(client, fullConfig);
    const result = await handler({ key: "NEW_KEY", value: "val" });
    expect(result.content[0].text).toContain("NEW_KEY");
    expect(result.content[0].text).toContain("version 1");
  });
});

// ─── delete_secret ────────────────────────────────────────────────────────────

describe("delete_secret", () => {
  it("deletes a secret", async () => {
    const client = mockClient({
      deleteSecret: vi.fn().mockResolvedValue({ deleted: true, key: "OLD" }),
    });
    const handler = createDeleteSecretHandler(client, fullConfig);
    const result = await handler({ key: "OLD" });
    expect(result.content[0].text).toContain("Deleted OLD");
  });

  it("handles API errors", async () => {
    const client = mockClient({
      deleteSecret: vi.fn().mockRejectedValue(new SecrApiError("Not found", 404, "not_found")),
    });
    const handler = createDeleteSecretHandler(client, fullConfig);
    const result = await handler({ key: "MISSING" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Not found");
  });
});

// ─── list_environments ────────────────────────────────────────────────────────

describe("list_environments", () => {
  it("returns environment list", async () => {
    const client = mockClient({
      getProject: vi.fn().mockResolvedValue({
        id: "p1",
        name: "My Proj",
        slug: "my-proj",
        orgId: "o1",
        environments: [
          { id: "e1", name: "Development", slug: "development" },
          { id: "e2", name: "Production", slug: "production" },
        ],
        secretCount: 5,
      }),
    });
    const handler = createListEnvironmentsHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toBe("development (Development)\nproduction (Production)");
  });

  it("returns no environments message", async () => {
    const client = mockClient({
      getProject: vi.fn().mockResolvedValue({
        id: "p1",
        name: "My Proj",
        slug: "my-proj",
        orgId: "o1",
        environments: [],
        secretCount: 0,
      }),
    });
    const handler = createListEnvironmentsHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toBe("No environments found.");
  });
});

// ─── get_project_info ─────────────────────────────────────────────────────────

describe("get_project_info", () => {
  it("returns project metadata", async () => {
    const client = mockClient({
      getProject: vi.fn().mockResolvedValue({
        id: "p1",
        name: "My Proj",
        slug: "my-proj",
        orgId: "o1",
        environments: [
          { id: "e1", name: "Development", slug: "development" },
          { id: "e2", name: "Production", slug: "production" },
        ],
        secretCount: 12,
      }),
    });
    const handler = createGetProjectInfoHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toContain("Project: My Proj");
    expect(result.content[0].text).toContain("Slug: my-proj");
    expect(result.content[0].text).toContain("Secrets: 12");
    expect(result.content[0].text).toContain("development (Development)");
    expect(result.content[0].text).toContain("production (Production)");
  });

  it("returns error when params missing", async () => {
    const client = mockClient();
    const handler = createGetProjectInfoHandler(client, minimalConfig);
    const result = await handler({});
    expect(result.isError).toBe(true);
  });

  it("returns actionable 404 error", async () => {
    const client = mockClient({
      getProject: vi.fn().mockRejectedValue(new SecrApiError("Project not found", 404, "not_found")),
    });
    const handler = createGetProjectInfoHandler(client, fullConfig);
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Not found");
    expect(result.content[0].text).toContain("list_projects");
  });
});

// ─── list_projects ───────────────────────────────────────────────────────────

describe("list_projects", () => {
  it("returns project list", async () => {
    const client = mockClient({
      listProjects: vi.fn().mockResolvedValue({
        projects: [
          {
            id: "p1",
            name: "API",
            slug: "api",
            orgId: "o1",
            environments: [{ id: "e1", name: "Dev", slug: "dev" }],
            secretCount: 5,
          },
          {
            id: "p2",
            name: "Web",
            slug: "web",
            orgId: "o1",
            environments: [
              { id: "e1", name: "Dev", slug: "dev" },
              { id: "e2", name: "Prod", slug: "prod" },
            ],
            secretCount: 10,
          },
        ],
      }),
    });
    const handler = createListProjectsHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toContain("api — API (5 secrets, envs: dev)");
    expect(result.content[0].text).toContain("web — Web (10 secrets, envs: dev, prod)");
  });

  it("returns no projects message", async () => {
    const client = mockClient({
      listProjects: vi.fn().mockResolvedValue({ projects: [] }),
    });
    const handler = createListProjectsHandler(client, fullConfig);
    const result = await handler({});
    expect(result.content[0].text).toBe("No projects found.");
  });

  it("resolves org from getMe when not configured", async () => {
    const client = mockClient({
      getMe: vi.fn().mockResolvedValue({
        id: "u1",
        email: "test@example.com",
        name: "Test",
        orgs: [{ id: "o1", name: "My Org", slug: "my-org", plan: "free", createdAt: "", role: "owner" }],
      }),
      listProjects: vi.fn().mockResolvedValue({ projects: [] }),
    });
    const handler = createListProjectsHandler(client, minimalConfig);
    const result = await handler({});
    expect(client.getMe).toHaveBeenCalled();
    expect(client.listProjects).toHaveBeenCalledWith("my-org");
    expect(result.content[0].text).toBe("No projects found.");
  });

  it("returns error when no orgs found", async () => {
    const client = mockClient({
      getMe: vi.fn().mockResolvedValue({ id: "u1", email: "test@example.com", name: "Test", orgs: [] }),
    });
    const handler = createListProjectsHandler(client, minimalConfig);
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("No organizations");
  });
});

// ─── formatApiError ──────────────────────────────────────────────────────────

describe("formatApiError", () => {
  it("returns actionable 401 message", () => {
    const msg = formatApiError(new SecrApiError("Invalid token", 401, "unauthorized"));
    expect(msg).toContain("Authentication failed");
    expect(msg).toContain("SECR_TOKEN");
  });

  it("returns actionable 403 message", () => {
    const msg = formatApiError(new SecrApiError("Forbidden", 403, "forbidden"));
    expect(msg).toContain("Permission denied");
    expect(msg).toContain("scope");
  });

  it("returns actionable 404 message", () => {
    const msg = formatApiError(new SecrApiError("Not found", 404, "not_found"));
    expect(msg).toContain("Not found");
    expect(msg).toContain("list_projects");
    expect(msg).toContain("list_environments");
  });

  it("returns generic message for other errors", () => {
    const msg = formatApiError(new SecrApiError("Server error", 500, "internal"));
    expect(msg).toContain("API error (500)");
    expect(msg).toContain("Server error");
  });
});

// ─── resolveConfig ────────────────────────────────────────────────────────────

describe("resolveConfig", () => {
  let resolveConfigFn: typeof import("../config.js").resolveConfig;

  beforeEach(async () => {
    vi.resetModules();
    // Fresh import each time
    const mod = await import("../config.js");
    resolveConfigFn = mod.resolveConfig;
  });

  it("throws without SECR_TOKEN", () => {
    delete process.env.SECR_TOKEN;
    expect(() => resolveConfigFn()).toThrow("SECR_TOKEN");
  });

  it("reads env vars", () => {
    process.env.SECR_TOKEN = "test-token";
    process.env.SECR_ORG = "env-org";
    process.env.SECR_PROJECT = "env-proj";
    process.env.SECR_ENVIRONMENT = "staging";

    const config = resolveConfigFn();
    expect(config.token).toBe("test-token");
    expect(config.org).toBe("env-org");
    expect(config.project).toBe("env-proj");
    expect(config.environment).toBe("staging");

    delete process.env.SECR_TOKEN;
    delete process.env.SECR_ORG;
    delete process.env.SECR_PROJECT;
    delete process.env.SECR_ENVIRONMENT;
  });
});
