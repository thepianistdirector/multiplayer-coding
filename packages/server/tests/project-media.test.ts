import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { beforeEach,describe,expect,it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { createTestApp,ownerTestPool,type TestApp } from './helpers/test-app.js';
import { PROJECT_MEDIA_LIMITS, type ProjectMediaSelection } from '../src/project-media.js';
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'));
const selection=(id:string,altText='A synthetic pixel'):ProjectMediaSelection=>({id,altText,caption:'Fixture',isReference:true});
function paddedPng(byteSize: number): Uint8Array {
 const payload=Buffer.from('fixture\0'+'a'.repeat(byteSize-png.length-12-8));
 const body=Buffer.concat([Buffer.from('tEXt'),payload]);let crc=0xffffffff;
 for(const byte of body){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 const length=Buffer.alloc(4);length.writeUInt32BE(payload.length);const checksum=Buffer.alloc(4);checksum.writeUInt32BE((crc^0xffffffff)>>>0);
 return Uint8Array.from(Buffer.concat([Buffer.from(png.slice(0,-12)),length,body,checksum,Buffer.from(png.slice(-12))]));
}
describe('project media ordinary storage and gallery boundaries',()=>{
 let app:TestApp,projectId:string;
 beforeEach(async()=>{app=await createTestApp();for(const id of ['owner','other','member'])await app.createSeedUser({id,email:id+'@media.test',username:'media_'+id,displayName:id,password:'password123'});const p=await app.createSeedProject('owner',{slug:'media-fixture',name:'Media fixture',tagline:'Local fixture',descriptionMarkdown:'',visibility:'PUBLIC',kind:'OPEN_SOURCE',licenseSpdx:null});projectId=p.id;await app.joinCommunity('member',p.id);});
 const upload=(uploadKey='upload-one')=>app.createStagedProjectMedia('owner',{uploadKey,bytes:png,contentType:'image/png',altText:'A synthetic pixel'});
 it('creates an upload, privately lists and reads exact bytes, and repeats its upload key without a duplicate',async()=>{const first=await upload();expect(first.uploadKey).toBe('upload-one');expect(first.projectId).toBeNull();expect((await app.readProjectMedia(first.id,'owner'))?.bytes).toEqual(png);expect(await app.readProjectMedia(first.id,null)).toBeNull();expect(await app.readProjectMedia(first.id,'other')).toBeNull();expect(await app.listStagedProjectMedia('other')).toEqual([]);expect((await upload()).id).toBe(first.id);expect(await app.listStagedProjectMedia('owner')).toHaveLength(1);});
 it('attaches, reorders, edits metadata and removes images using the actual expected gallery',async()=>{const a=await upload('upload-first'),b=await upload('upload-second');let current=await app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(a.id),selection(b.id)]});expect(current.map(x=>x.position)).toEqual([0,1]);expect(await app.listStagedProjectMedia('owner')).toEqual([]);current=await app.updateProjectMedia('owner','media-fixture',{expected:current.map(x=>selection(x.id)),images:[selection(b.id,'Second becomes cover'),selection(a.id)]});expect(current.map(x=>x.id)).toEqual([b.id,a.id]);expect(current[0]?.altText).toBe('Second becomes cover');expect((await app.readProjectMedia(a.id,null))?.bytes).toEqual(png);const expected=current.map(x=>({id:x.id,altText:x.altText,caption:x.caption,isReference:x.isReference}));await app.updateProjectMedia('owner','media-fixture',{expected,images:[selection(b.id)]});expect(await app.readProjectMedia(a.id,null)).toBeNull();});
 it('refuses member/other edits, foreign staged media and stale expected galleries without losing changes',async()=>{const a=await upload();await expect(app.updateProjectMedia('member','media-fixture',{expected:[],images:[selection(a.id)]})).rejects.toMatchObject({code:'FORBIDDEN'});const b=await app.createStagedProjectMedia('other',{uploadKey:'foreign-upload',bytes:png,contentType:'image/png'});await expect(app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(b.id)]})).rejects.toMatchObject({code:'NOT_FOUND'});await app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(a.id)]});await expect(app.updateProjectMedia('owner','media-fixture',{expected:[],images:[]})).rejects.toMatchObject({code:'CONFLICT'});expect(await app.listProjectMedia('media-fixture',null)).toHaveLength(1);});
 it('rejects wrong content, empty/large image, malformed keys and missing alternative text',async()=>{for(const input of [{bytes:new Uint8Array(),contentType:'image/png'},{bytes:new Uint8Array(PROJECT_MEDIA_LIMITS.bytesPerImage+1),contentType:'image/png'},{bytes:png,contentType:'image/jpeg'},{bytes:png,contentType:'image/svg+xml'}])await expect(app.createStagedProjectMedia('owner',{uploadKey:'invalid-content',...input})).rejects.toMatchObject({code:'INVALID_INPUT'});for(const uploadKey of [undefined,9,'short','bad key with spaces'])await expect(app.createStagedProjectMedia('owner',{uploadKey,bytes:png,contentType:'image/png'} as never)).rejects.toMatchObject({code:'INVALID_INPUT'});const a=await upload();await expect(app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(a.id,' ')]})).rejects.toMatchObject({code:'INVALID_INPUT'});});
 it('staged details preserve upload identity and reject another owner, and removal cannot delete attached media',async()=>{const a=await upload();await expect(app.updateStagedProjectMediaDetails('other',[selection(a.id)])).rejects.toMatchObject({code:'NOT_FOUND'});expect((await app.updateStagedProjectMediaDetails('owner',[selection(a.id,'Updated alt')]))[0]?.uploadKey).toBe(a.uploadKey);await expect(app.deleteStagedProjectMedia('other',a.id)).rejects.toMatchObject({code:'NOT_FOUND'});await app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(a.id)]});await expect(app.deleteStagedProjectMedia('owner',a.id)).rejects.toMatchObject({code:'NOT_FOUND'});expect(await app.listProjectMedia('media-fixture',null)).toHaveLength(1);});
 it('hides attached images immediately when project visibility becomes private',async()=>{const a=await upload();await app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(a.id)]});if(app instanceof MultiplayerApp)app.db.projects.find(p=>p.id===projectId)!.visibility='PRIVATE';else await ownerTestPool()!.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1",[projectId]);expect(await app.readProjectMedia(a.id,null)).toBeNull();expect(await app.readProjectMedia(a.id,'other')).toBeNull();expect((await app.readProjectMedia(a.id,'owner'))?.bytes).toEqual(png);});
 it('deduplicates concurrent identical keys and rejects changed bytes on the same key',async()=>{const results=await Promise.all([upload(),upload(),upload()]);expect(new Set(results.map(x=>x.id)).size).toBe(1);const changed=paddedPng(png.length+30);await expect(app.createStagedProjectMedia('owner',{uploadKey:'upload-one',bytes:changed,contentType:'image/png'})).rejects.toMatchObject({code:'CONFLICT'});expect(await app.listStagedProjectMedia('owner')).toHaveLength(1);});
 it('enforces six selected images and twelve staged images without consuming another slot on retry',async()=>{const images=[];for(let i=0;i<12;i++)images.push(await upload('quota-image-'+i));await expect(upload('quota-image-extra')).rejects.toMatchObject({code:'QUOTA_EXCEEDED'});expect((await upload('quota-image-0')).id).toBe(images[0]!.id);await expect(app.updateProjectMedia('owner','media-fixture',{expected:[],images:images.slice(0,7).map(x=>selection(x.id))})).rejects.toMatchObject({code:'INVALID_INPUT'});await app.updateProjectMedia('owner','media-fixture',{expected:[],images:images.slice(0,6).map(x=>selection(x.id))});expect(await app.listProjectMedia('media-fixture',null)).toHaveLength(6);});
 it('cleans only this actor expired staging and makes expiry immediately unreadable',async()=>{const a=await upload();const other=await app.createStagedProjectMedia('other',{uploadKey:'other-expiry',bytes:png,contentType:'image/png'});if(app instanceof MultiplayerApp){app.db.projectMedia.find(x=>x.id===a.id)!.expiresAt=1;app.db.projectMedia.find(x=>x.id===other.id)!.expiresAt=1;}else await ownerTestPool()!.query('UPDATE project_media SET expires_at=1 WHERE id=ANY($1::text[])',[[a.id,other.id]]);expect(await app.readProjectMedia(a.id,'owner')).toBeNull();expect(await app.listStagedProjectMedia('owner')).toEqual([]);await upload('new-after-expiry');if(app instanceof MultiplayerApp){expect(app.db.projectMedia.some(x=>x.id===a.id)).toBe(false);expect(app.db.projectMedia.some(x=>x.id===other.id)).toBe(true);}else {const rows=await ownerTestPool()!.query('SELECT id FROM project_media WHERE id=ANY($1::text[])',[[a.id,other.id]]);expect(rows.rows.map(x=>x.id)).toEqual([other.id]);}});
 it('validates metadata equally on file and PostgreSQL writes',async()=>{for(const bad of [{altText:'x'.repeat(301)},{caption:'x'.repeat(501)},{isReference:'yes'},{altText:'a\u0000b'},{caption:'\ud800'}])await expect(app.createStagedProjectMedia('owner',{uploadKey:'metadata-invalid',bytes:png,contentType:'image/png',...bad} as never)).rejects.toMatchObject({code:'INVALID_INPUT'});expect(await app.listStagedProjectMedia('owner')).toEqual([]);});
 it.skipIf(process.env.TEST_PG==='1')('does not expose a failed file save and retains upload id/key after disk reload',async()=>{const local=app as MultiplayerApp;registerTaskPublicationPersistence(local,async()=>{throw Error('Synthetic disk failure');});await expect(upload()).rejects.toThrow('Synthetic disk failure');expect(await app.listStagedProjectMedia('owner')).toEqual([]);const dir=await mkdtemp(path.join(tmpdir(),'media-save-'));try{const file=path.join(dir,'app.json');registerTaskPublicationPersistence(local,(snapshot,commit)=>persistDatabase(snapshot,file,commit));const saved=await upload();const restored=new MultiplayerApp(await loadDatabase(file),local.adapters);expect((await restored.createStagedProjectMedia('owner',{uploadKey:'upload-one',bytes:png,contentType:'image/png'})).id).toBe(saved.id);expect((await restored.listStagedProjectMedia('owner'))[0]?.uploadKey).toBe('upload-one');}finally{await rm(dir,{recursive:true,force:true});}});

 it('accepts exactly eight MiB selected and rejects one additional image without changing the gallery',async()=>{const bytes=paddedPng(2*1024*1024);expect(bytes.length).toBe(2*1024*1024);const images=[];for(let i=0;i<4;i++)images.push(await app.createStagedProjectMedia('owner',{uploadKey:'two-mib-'+i,bytes,contentType:'image/png',altText:'Padded fixture pixel'}));const extra=await upload('small-extra');await expect(app.updateProjectMedia('owner','media-fixture',{expected:[],images:[...images,extra].map(x=>selection(x.id))})).rejects.toMatchObject({code:'INVALID_INPUT'});expect(await app.listProjectMedia('media-fixture',null)).toEqual([]);const saved=await app.updateProjectMedia('owner','media-fixture',{expected:[],images:images.map(x=>selection(x.id))});expect(saved.reduce((n,x)=>n+x.byteSize,0)).toBe(PROJECT_MEDIA_LIMITS.bytesPerProject);});

 it.each([2 * 1024 * 1024 + 1, 3 * 1024 * 1024])(
  'persists and attaches a valid PNG of %i bytes with exact readback',
  async (size) => {
   const bytes = paddedPng(size);
   expect(bytes.byteLength).toBe(size);
   const stored = await app.createStagedProjectMedia('owner', {
    uploadKey: 'larger-valid-png', bytes, contentType: 'image/png', altText: 'Large synthetic pixel',
   });
   expect(stored.byteSize).toBe(size);
   expect(Buffer.from((await app.readProjectMedia(stored.id, 'owner'))!.bytes).equals(Buffer.from(bytes))).toBe(true);
   await app.updateProjectMedia('owner', 'media-fixture', { expected: [], images: [selection(stored.id)] });
   expect(Buffer.from((await app.readProjectMedia(stored.id, null))!.bytes).equals(Buffer.from(bytes))).toBe(true);
  },
 );
 it('rejects a valid PNG one byte over three MiB without staging it', async () => {
  const bytes = paddedPng(3 * 1024 * 1024 + 1);
  await expect(app.createStagedProjectMedia('owner', {
   uploadKey: 'oversize-valid-png', bytes, contentType: 'image/png',
  })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  expect(await app.listStagedProjectMedia('owner')).toEqual([]);
 });
 it('retains the sixteen MiB staged-byte cap with three MiB uploads', async () => {
  const bytes = paddedPng(3 * 1024 * 1024);
  for (let i = 0; i < 5; i++) await app.createStagedProjectMedia('owner', {
   uploadKey: 'three-mib-staging-' + i, bytes, contentType: 'image/png',
  });
  await expect(app.createStagedProjectMedia('owner', {
   uploadKey: 'staging-byte-overflow', bytes, contentType: 'image/png',
  })).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  expect(await app.listStagedProjectMedia('owner')).toHaveLength(5);
 });

 it('recreates expired staging on a same-key retry while never reusing an attached upload key',async()=>{const a=await upload();if(app instanceof MultiplayerApp)app.db.projectMedia.find(x=>x.id===a.id)!.expiresAt=1;else await ownerTestPool()!.query('UPDATE project_media SET expires_at=1 WHERE id=$1',[a.id]);const retried=await upload();expect(retried.id).not.toBe(a.id);expect(retried.uploadKey).toBe(a.uploadKey);expect(await app.listStagedProjectMedia('owner')).toHaveLength(1);expect(await app.readProjectMedia(a.id,'owner')).toBeNull();await app.updateProjectMedia('owner','media-fixture',{expected:[],images:[selection(retried.id)]});await expect(upload()).rejects.toMatchObject({code:'NOT_FOUND'});expect(await app.listProjectMedia('media-fixture',null)).toHaveLength(1);});

});
