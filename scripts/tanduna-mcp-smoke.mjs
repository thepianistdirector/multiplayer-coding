#!/usr/bin/env node

const endpoint = process.env.TANDUNA_MCP_URL;
const accessToken = process.env.TANDUNA_ACCESS_TOKEN;

if (!endpoint) throw new Error('TANDUNA_MCP_URL is required');
if (!accessToken) throw new Error('TANDUNA_ACCESS_TOKEN is required');

const protocolVersion = '2025-11-25';

async function post(message, initialized = false) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(initialized ? { 'MCP-Protocol-Version': protocolVersion } : {}),
    },
    body: JSON.stringify(message),
  });
  if (response.status === 401) {
    throw new Error('Tanduna rejected the bearer token');
  }
  if (!response.ok && response.status !== 202) {
    throw new Error(`Tanduna MCP returned HTTP ${response.status}`);
  }
  if (response.status === 202) return null;
  const body = await response.json();
  if (body.error) throw new Error(`MCP ${body.error.code}: ${body.error.message}`);
  return body;
}

const initialized = await post({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: 'tanduna-mcp-smoke', version: '0.1.0' },
  },
});

if (initialized?.result?.protocolVersion !== protocolVersion) {
  throw new Error(`Unexpected protocol version: ${initialized?.result?.protocolVersion ?? 'missing'}`);
}

await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, true);
const listed = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, true);
const names = listed?.result?.tools?.map((tool) => tool.name);
if (!Array.isArray(names) || !names.includes('tanduna.projects.search')) {
  throw new Error('Tanduna MCP did not advertise the expected tools');
}

console.log(JSON.stringify({
  endpoint,
  protocolVersion,
  authenticated: true,
  toolCount: names.length,
  tools: names,
}, null, 2));
