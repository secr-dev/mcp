import { SecrApiError } from "@secr/sdk";

/**
 * Format an API error with actionable guidance for AI agents.
 */
export function formatApiError(err: SecrApiError): string {
  switch (err.statusCode) {
    case 401:
      return `Authentication failed: ${err.message}. Check that SECR_TOKEN is valid and not expired. You can generate a new token from the dashboard or CLI.`;
    case 403:
      return `Permission denied: ${err.message}. Your token may not have access to this project or environment. Check the token's scope and permission level.`;
    case 404:
      return `Not found: ${err.message}. Verify the org, project, and environment slugs are correct. Use list_projects or list_environments to see available options.`;
    case 409:
      return `Conflict: ${err.message}. The resource may already exist or be in a conflicting state.`;
    case 429:
      return `Rate limited: ${err.message}. Too many requests — wait a moment and retry.`;
    default:
      return `API error (${err.statusCode}): ${err.message}`;
  }
}
