import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { config } from '../config.js';
import { listTasks, summary } from '../db.js';

/**
 * Stdio MCP server used by Pi. One process = one tenant.
 *
 * Tenant identity comes from the process environment, never from tool
 * arguments. The AI Worker creates a fresh process for each job.
 */
const tenantId = process.env.OPSPILOT_TENANT_ID || config.defaultTenantId;

const server = new McpServer({
  name: 'opspilot',
  version: '0.1.0'
});

server.tool(
  'tasks_list',
  {
    openOnly: z.boolean().optional().describe('Only return tasks that are not done')
  },
  async ({ openOnly }) => {
    const tasks = await listTasks(tenantId, openOnly === true);
    return { content: [{ type: 'text', text: JSON.stringify(tasks) }] };
  }
);

server.tool('reports_weekly', {}, async () => {
  const [stats, tasks] = await Promise.all([summary(tenantId), listTasks(tenantId, false)]);
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ summary: stats, tasks })
      }
    ]
  };
});

server.tool(
  'tasks_create_draft',
  {
    title: z.string().min(1).max(160),
    assignee: z.string().max(40).optional(),
    dueAt: z.string().max(40).optional()
  },
  async ({ title, assignee, dueAt }) => {
    // Deliberately a draft: no database write happens in the AI tool call.
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            draft: true,
            title,
            assignee: assignee || 'Unassigned',
            dueAt: dueAt || null,
            requiresConfirmation: true
          })
        }
      ]
    };
  }
);

server.tool('tenant_info', {}, async () => ({
  content: [{ type: 'text', text: JSON.stringify({ tenantId }) }]
}));

await server.connect(new StdioServerTransport());
console.error(`[mcp] opspilot MCP server ready for tenant ${tenantId}`);
