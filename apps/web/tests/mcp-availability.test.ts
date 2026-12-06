import { expect, it } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
it.each(['app', 'actor'])('returns a redacted MCP service error for %s failure', async stage => {
 const handlers=createTandunaMcpHandlers({getApp:async()=>{if(stage==='app')throw Error('SECRET provider detail');return {} as AppContract;},resolveActor:async()=>{throw Error('SECRET token detail');},saveApp:async()=>{}});
 const response=await handlers.POST(new Request('https://tanduna.test/api/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})}));
 expect(response.status).toBe(503);expect(response.headers.get('cache-control')).toBe('private, no-store');const body=await response.json();expect(body).toMatchObject({jsonrpc:'2.0',error:{code:-32603}});expect(JSON.stringify(body)).not.toContain('SECRET');
});
