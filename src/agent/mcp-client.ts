import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";

export async function createGenieMcpClient(
  baseUrl: string,
  bearerToken: string,
): Promise<MCPClient> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return createMCPClient({
    transport: {
      type: "http",
      url: `${cleanBase}/mcp`,
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });
}
