import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

describe('bounded current-scope channel conversation', () => {
  let app: TestApp, projectId: string, channelId: string, otherChannel: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'outsider']) await app.createSeedUser({ id, email: id+'@conversation.test', username: 'conversation_'+id, displayName: id, password: 'test-only-password' });
    const project = await app.createSeedProject('owner', { slug:'conversation', name:'Conversation', tagline:'Fixture', descriptionMarkdown:'', visibility:'PUBLIC', kind:'OPEN_SOURCE' });
    projectId=project.id;
    const workspace=await app.loadProjectWorkspace('conversation','owner');
    channelId=workspace.channels[0]!.id; otherChannel=workspace.channels[1]!.id;
  });
  async function messages(count: number) {
    const saved=[];
    for(let i=0;i<count;i++) saved.push(await app.postMessage('owner',channelId,'Message '+i,'conversation-'+i));
    if(app instanceof MultiplayerApp) for(const row of app.db.messages.filter(row=>row.channelId===channelId)) row.createdAt=1000;
    else await ownerTestPool()!.query('UPDATE messages SET created_at=1000 WHERE channel_id=$1',[channelId]);
    return saved.map(row=>row.id).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
  }
  async function makePrivate() {
    if(app instanceof MultiplayerApp) app.db.projects.find(row=>row.id===projectId)!.visibility='PRIVATE';
    else await ownerTestPool()!.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1",[projectId]);
  }
  it('reads public conversations anonymously and traverses equal-time rows exactly once',async()=>{
    const ids=await messages(7); const seen:string[]=[];let after:string|undefined;
    for(let i=0;i<4;i++) {
      const page=await app.readChannelConversation('conversation',channelId,null,{limit:2,...(after?{after}:{})});
      expect(page.order).toBe('oldest_first');expect(page.hasMore).toBe(i<3);
      seen.push(...page.messages.map(row=>row.id)); after=page.nextCursor!;
      expect(page.messages[0]?.authorDisplayName).toBe('owner');
    }
    expect(seen).toEqual(ids);expect(new Set(seen).size).toBe(7);
    const empty=await app.readChannelConversation('conversation',channelId,'outsider',{after:after!});
    expect(empty.messages).toEqual([]);expect(empty.nextCursor).toBe(after);
    const reply=await app.postMessage('owner',channelId,'Later reply','later-reply');
    const later=await app.readChannelConversation('conversation',channelId,'outsider',{after:after!});
    expect(later.messages.map(row=>row.id)).toEqual([reply.id]);
  });
  it('defaults to 25, permits 100, and rejects out-of-range or noninteger limits',async()=>{
    await messages(27);
    const page=await app.readChannelConversation('conversation',channelId,null);
    expect(page.messages).toHaveLength(25);expect(page.hasMore).toBe(true);
    expect((await app.readChannelConversation('conversation',channelId,null,{limit:100})).messages).toHaveLength(27);
    for(const limit of [0,101,1.5,NaN]) await expect(app.readChannelConversation('conversation',channelId,null,{limit})).rejects.toMatchObject({code:'INVALID_INPUT'});
  });
  it('revisits the inclusive boundary to recover a newly committed lower-ID equal-time reply',async()=>{
    await messages(2);
    const first=await app.readChannelConversation('conversation',channelId,'owner');
    expect(first.revisitSince).toBe(1000);expect(first.hasMore).toBe(false);
    const reply=await app.postMessage('owner',channelId,'Same-time late reply','boundary-reply');
    if(app instanceof MultiplayerApp) Object.assign(app.db.messages.find(row=>row.id===reply.id)!,{id:'a_boundary_reply',createdAt:1000});
    else await ownerTestPool()!.query('UPDATE messages SET id=$1,created_at=1000 WHERE id=$2',['a_boundary_reply',reply.id]);
    expect((await app.readChannelConversation('conversation',channelId,'owner',{after:first.nextCursor!})).messages).toHaveLength(0);
    const revisited=await app.readChannelConversation('conversation',channelId,'owner',{since:first.revisitSince!,limit:1});
    expect(revisited.messages.map(row=>row.id)).toEqual(['a_boundary_reply']);expect(revisited.hasMore).toBe(true);
    const rest=await app.readChannelConversation('conversation',channelId,'owner',{since:first.revisitSince!,after:revisited.nextCursor!});
    expect(rest.messages.map(row=>row.id)).toEqual(first.messages.map(row=>row.id));
    expect(rest.revisitSince).toBe(1000);expect(rest.hasMore).toBe(false);
    const seen=new Set(first.messages.map(row=>row.id));
    expect([...revisited.messages,...rest.messages].filter(row=>!seen.has(row.id)).map(row=>row.id)).toEqual(['a_boundary_reply']);
  });
  it('validates inclusive timestamps and rejects cursors before the requested window',async()=>{
    await messages(1);const page=await app.readChannelConversation('conversation',channelId,'owner');
    for(const since of [-1,1.5,NaN,Infinity]) await expect(app.readChannelConversation('conversation',channelId,'owner',{since})).rejects.toMatchObject({code:'INVALID_INPUT'});
    await expect(app.readChannelConversation('conversation',channelId,'owner',{since:1001,after:page.nextCursor!})).rejects.toMatchObject({code:'INVALID_INPUT'});
    const empty=await app.readChannelConversation('conversation',channelId,'owner',{since:1001});
    expect(empty.messages).toEqual([]);expect(empty.revisitSince).toBe(1001);
  });
  it('rejects malformed, foreign-channel, invented and changed-time cursor anchors',async()=>{
    await messages(2);
    const cursor=(await app.readChannelConversation('conversation',channelId,'owner',{limit:1})).nextCursor!;
    await expect(app.readChannelConversation('conversation',otherChannel,'owner',{after:cursor})).rejects.toMatchObject({code:'INVALID_INPUT'});
    for(const after of ['bad',cursor.replace(':1000:',':1001:'),cursor.replace(/:[^:]+$/,':invented'),'v1:%GG:1:id','x'.repeat(2049)]) {
      await expect(app.readChannelConversation('conversation',channelId,'owner',{after})).rejects.toMatchObject({code:'INVALID_INPUT'});
    }
  });
  it('conceals private/missing channels and rejects channel-project mismatch',async()=>{
    const other=await app.createSeedProject('owner',{slug:'another',name:'Another',tagline:'Fixture',descriptionMarkdown:'',visibility:'PUBLIC',kind:'OPEN_SOURCE'});
    await expect(app.readChannelConversation(other.slug,channelId,'owner')).rejects.toMatchObject({code:'NOT_FOUND'});
    await makePrivate();
    for(const viewer of [null,'outsider']) {
      await expect(app.readChannelConversation('conversation',channelId,viewer)).rejects.toMatchObject({code:'NOT_FOUND'});
      await expect(app.readChannelConversation('missing',channelId,viewer)).rejects.toMatchObject({code:'NOT_FOUND'});
    }
  });
  it('checks current membership again when continuing a private conversation',async()=>{
    await app.joinCommunity('member',projectId);await messages(2);await makePrivate();
    const cursor=(await app.readChannelConversation('conversation',channelId,'member',{limit:1})).nextCursor!;
    if(app instanceof MultiplayerApp) app.db.projectMembers=app.db.projectMembers.filter(row=>!(row.projectId===projectId&&row.userId==='member'));
    else await ownerTestPool()!.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2',[projectId,'member']);
    await expect(app.readChannelConversation('conversation',channelId,'member',{after:cursor})).rejects.toMatchObject({code:'NOT_FOUND'});
    expect((await app.readChannelConversation('conversation',channelId,'owner')).messages).toHaveLength(2);
  });
  it('does not return deleted bodies and retains a tombstoned anchor for continued reading',async()=>{
    const ids=await messages(3);const first=await app.readChannelConversation('conversation',channelId,'owner',{limit:1});
    if(app instanceof MultiplayerApp) app.db.messages.find(row=>row.id===ids[0])!.deletedAt=2000;
    else await ownerTestPool()!.query('UPDATE messages SET deleted_at=2000 WHERE id=$1',[ids[0]]);
    expect((await app.readChannelConversation('conversation',channelId,'owner')).messages.map(row=>row.id)).toEqual(ids.slice(1));
    expect((await app.readChannelConversation('conversation',channelId,'owner',{after:first.nextCursor!})).messages.map(row=>row.id)).toEqual(ids.slice(1));
  });
});
