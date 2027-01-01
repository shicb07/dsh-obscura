// Obscura MCP Host plugin.
// Mounts the bundled stdio adapter with DSH's mcpClientHost service.
// The adapter starts the official `obscura mcp` process and fixes DSH-specific
// result/timeout/key behavior. See README.md and mcp-wrapper.mjs.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const wrapper = join(dirname(fileURLToPath(import.meta.url)), 'mcp-wrapper.mjs');

export const name = 'dsh-obscura';
export const inject = ['mcpClientHost'];

export function apply(ctx) {
  const host = ctx.mcpClientHost;
  const env = { ELECTRON_RUN_AS_NODE: '1' };
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('OBSCURA_') && value !== undefined) env[key] = value;
  }
  const config = host.validate({
    serverName: 'obscura',
    transport: 'stdio',
    // On DSH Desktop process.execPath is the Electron executable; the MCP
    // client runs it as Node because ELECTRON_RUN_AS_NODE is set explicitly.
    // On Node-based DSH deployments the same setting is harmless.
    command: process.execPath,
    args: [wrapper],
    env,
    cwd: dirname(wrapper),
    toolCallTimeoutMs: 120000,
    startupTimeoutMs: 30000,
    closeTimeoutMs: 5000,
    failOnStartupError: false,
    toolLoading: process.env.OBSCURA_TOOL_LOADING === 'on-demand' ? 'on-demand' : 'eager',
    reconnect: {
      enabled: true,
      initialDelayMs: 500,
      maxDelayMs: 30000,
      maxAttempts: 10,
    },
  }, ['obscura']);
  const instance = host.mount(config);
  return () => instance.dispose();
}
