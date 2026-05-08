#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SecrClient } from "@secr/sdk";
import { resolveConfig } from "./config.js";
import { McpGateway, withGateway } from "./gateway.js";
import { getSecretParams, createGetSecretHandler } from "./tools/get-secret.js";
import { listSecretsParams, createListSecretsHandler } from "./tools/list-secrets.js";
import { setSecretParams, createSetSecretHandler } from "./tools/set-secret.js";
import { deleteSecretParams, createDeleteSecretHandler } from "./tools/delete-secret.js";
import { listEnvironmentsParams, createListEnvironmentsHandler } from "./tools/list-envs.js";
import { getProjectInfoParams, createGetProjectInfoHandler } from "./tools/get-project-info.js";
import { listProjectsParams, createListProjectsHandler } from "./tools/list-projects.js";

async function main() {
  const config = resolveConfig();

  const client = new SecrClient({
    token: config.token,
    apiUrl: config.apiUrl,
    useSessionTokens: config.useSessionTokens,
  });

  // Initialize gateway (fetches config from API, falls back to allow-all)
  const gateway = new McpGateway(client);
  await gateway.initialize();

  const server = new McpServer({
    name: "secr",
    version: "0.1.0",
  });

  const getEnv = (params: any) => params.environment;
  const getProj = (params: any) => params.project;

  server.tool("get_secret", "Get a single secret value by key", getSecretParams,
    withGateway(gateway, "get_secret", createGetSecretHandler(client, config), getEnv, getProj));
  server.tool("list_secrets", "List secret key names (no values) with optional search", listSecretsParams,
    withGateway(gateway, "list_secrets", createListSecretsHandler(client, config), getEnv, getProj));
  server.tool("set_secret", "Create or update a secret", setSecretParams,
    withGateway(gateway, "set_secret", createSetSecretHandler(client, config), getEnv, getProj));
  server.tool("delete_secret", "Delete a secret", deleteSecretParams,
    withGateway(gateway, "delete_secret", createDeleteSecretHandler(client, config), getEnv, getProj));
  server.tool("list_environments", "List environments for a project", listEnvironmentsParams,
    withGateway(gateway, "list_environments", createListEnvironmentsHandler(client, config)));
  server.tool("get_project_info", "Get project metadata including name, environments, and secret count", getProjectInfoParams,
    withGateway(gateway, "get_project_info", createGetProjectInfoHandler(client, config)));
  server.tool("list_projects", "List all projects in an organization", listProjectsParams,
    withGateway(gateway, "list_projects", createListProjectsHandler(client, config)));

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("secr MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});
