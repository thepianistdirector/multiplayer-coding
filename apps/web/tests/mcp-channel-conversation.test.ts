import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { callTandunaMcpTool, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';

describe('MCP bounded channel reads',()=>{
  const page={project:{id:'p',slug:'project',name:'Project'},channel:{id:'channel',name:'general'},messages:[{id:'message',body:'Hello @AlIce',createdAt:1000,authorType:'HUMAN',authorDisplayName:'Author',mentions:[{start:6,end:12,userId:'alice-id',username:'alice'}]}],order:'oldest_first',hasMore:false,nextCursor:'opaque'};
  function fixture(){const readChannelConversation=vi.fn().mockResolvedValue(page);const saveApp=vi.fn();return {readChannelConversation,saveApp,ctx:{app:{readChannelConversation} as unknown as AppContract,actorId:'current-viewer',saveApp}};}
  it('publishes a read-only tool and forwards pagination/current actor without saving',async()=>{
    const {readChannelConversation,saveApp,ctx}=fixture();
    expect(TANDUNA_MCP_TOOLS.find(tool=>tool.name==='tanduna.channels.read')?.annotations.readOnlyHint).toBe(true);
    const result=await callTandunaMcpTool('tanduna.channels.read',{projectSlug:'project',channelId:'channel',limit:2,after:'opaque',since:1000},ctx);
    expect(result?.structuredContent).toEqual(page);expect(result?.isError).toBe(false);
    expect(readChannelConversation).toHaveBeenCalledWith('project','channel','current-viewer',{limit:2,after:'opaque',since:1000});expect(saveApp).not.toHaveBeenCalled();
  });
  it('rejects invalid bounds and unsupported arguments before reading',async()=>{
    for(const args of [{limit:101},{limit:'2'},{limit:0},{limit:2.5},{before:'cursor'},{actorId:'other'},{since:-1},{since:'1000'},{since:0.5}]){
      const {ctx,readChannelConversation}=fixture();const result=await callTandunaMcpTool('tanduna.channels.read',{projectSlug:'project',channelId:'channel',...args},ctx);
      expect(result?.isError).toBe(true);expect(readChannelConversation).not.toHaveBeenCalled();
    }
  });
  it('does not reveal a denied project/channel name',async()=>{
    const {ctx,readChannelConversation,saveApp}=fixture();readChannelConversation.mockRejectedValue(new DomainError('NOT_FOUND','Private secret channel'));
    const result=await callTandunaMcpTool('tanduna.channels.read',{projectSlug:'private',channelId:'channel'},ctx);
    expect(result?.isError).toBe(true);expect(JSON.stringify(result)).not.toContain('secret');expect(saveApp).not.toHaveBeenCalled();
  });
  it('returns saved mention metadata from the shared writer without resolving text in the transport',async()=>{
    const message={...page.messages[0],projectId:'p',channelId:'channel',authorUserId:'current-viewer',nonce:'send-once',deletedAt:null};
    const getScopedChannelMetadata=vi.fn().mockResolvedValue({channel:{id:'channel'}}),postMessage=vi.fn().mockResolvedValue(message),saveApp=vi.fn();
    const result=await callTandunaMcpTool('tanduna.channels.post_message',{projectSlug:'project',channelId:'channel',body:message.body,nonce:message.nonce},{app:{getScopedChannelMetadata,postMessage} as unknown as AppContract,actorId:'current-viewer',saveApp});
    expect(result?.structuredContent).toEqual({message});
    expect(postMessage).toHaveBeenCalledExactlyOnceWith('current-viewer','channel',message.body,'send-once');
    expect(saveApp).toHaveBeenCalledOnce();
  });
  it('rejects client-supplied mention identities and spans before querying or posting',async()=>{
    const getScopedChannelMetadata=vi.fn(),postMessage=vi.fn(),saveApp=vi.fn();
    const result=await callTandunaMcpTool('tanduna.channels.post_message',{projectSlug:'project',channelId:'channel',body:'@alice',nonce:'send-once',mentions:[{start:0,end:6,userId:'wrong-recipient',username:'alice'}]},{app:{getScopedChannelMetadata,postMessage} as unknown as AppContract,actorId:'current-viewer',saveApp});
    expect(result?.isError).toBe(true);expect(getScopedChannelMetadata).not.toHaveBeenCalled();expect(postMessage).not.toHaveBeenCalled();expect(saveApp).not.toHaveBeenCalled();
  });
});
