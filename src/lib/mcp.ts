// Addresses and setup snippets for connecting AI assistants to the MCP server this console serves at /mcp.

export const mcpServerUrl = () => `${window.location.origin}/mcp`

/** For apps that only take a URL (ChatGPT, claude.ai connectors): the token rides in the path. */
export const mcpConnectorUrl = (token: string) => `${mcpServerUrl()}/${token}`

export const claudeCodeCommand = (token = '<token>') =>
  `claude mcp add --transport http second-brain ${mcpServerUrl()} --header "Authorization: Bearer ${token}"`
