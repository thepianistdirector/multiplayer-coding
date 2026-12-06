import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import PublishedRoadmapPage from '../app/projects/[projectSlug]/roadmap/page';
// The route reads the bounded plan headers, not the full publication list; a header page with no plan reads no task page.
const fake=vi.hoisted(()=>({list:vi.fn(),page:vi.fn(async()=>{throw new Error('no task page may be read for an empty header page');})}));
vi.mock('../lib/actor',()=>({currentActor:async()=>null}));
vi.mock('../lib/app-instance',()=>({getApp:async()=>({getPublicProject:async()=>({id:'project',name:'Project',slug:'project'}),getProjectProgress:async()=>({project:{id:'project',slug:'project'},progress:{total:0,done:0,active:0,blocked:0,cancelled:0},waves:{total:0,done:0},originalBaseline:null}),listPublishedTaskPlanHeaders:fake.list,getPublishedTaskPlanTaskPage:fake.page})}));
vi.mock('../components/tanduna/Frame',()=>({SiteFrame:({children}:{children:React.ReactNode})=>children}));
describe('published wave roadmap recovery',()=>{
 beforeEach(()=>{vi.stubGlobal('React',React);fake.list.mockResolvedValue({plans:[],nextCursor:null,reset:false});});afterEach(()=>vi.unstubAllGlobals());
 it('distinguishes an empty continuation from a project without plans and always offers latest',async()=>{
  const html=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({cursor:'saved-coordinate'})}));
  expect(html).toContain('No published plans are on this page.');expect(html).not.toContain('No task plan has been published yet.');expect(html).toContain('href="/projects/project/roadmap">Latest plans');
  expect(fake.list).toHaveBeenCalledWith('project',null,{cursor:'saved-coordinate'});expect(fake.page).not.toHaveBeenCalled();
 });
 it('shows first-page empty state and the server-reported cursor reset truthfully',async()=>{
  const first=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({})}));expect(first).toContain('No task plan has been published yet.');
  fake.list.mockResolvedValue({plans:[],nextCursor:null,reset:true});
  const reset=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({cursor:'bad'})}));expect(reset).toContain('Showing the latest published plans.');expect(reset).toContain('Latest plans');
  expect(fake.list).toHaveBeenCalledWith('project',null,{});expect(fake.list).toHaveBeenLastCalledWith('project',null,{cursor:'bad'});expect(fake.page).not.toHaveBeenCalled();
 });
});
