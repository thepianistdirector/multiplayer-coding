import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import PublishedRoadmapPage from '../app/projects/[projectSlug]/roadmap/page';
const fake=vi.hoisted(()=>({list:vi.fn()}));
vi.mock('../lib/actor',()=>({currentActor:async()=>null}));
vi.mock('../lib/app-instance',()=>({getApp:async()=>({getPublicProject:async()=>({name:'Project',slug:'project'}),listPublishedTaskPlans:fake.list})}));
vi.mock('../components/tanduna/Frame',()=>({SiteFrame:({children}:{children:React.ReactNode})=>children}));
describe('published wave roadmap recovery',()=>{
 beforeEach(()=>{vi.stubGlobal('React',React);fake.list.mockResolvedValue({plans:[],nextCursor:null,reset:false});});afterEach(()=>vi.unstubAllGlobals());
 it('distinguishes an empty continuation from a project without plans and always offers latest',async()=>{
  const html=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({cursor:'saved-coordinate'})}));
  expect(html).toContain('No published plans are on this page.');expect(html).not.toContain('No reviewed task plan has been published yet.');expect(html).toContain('href="/projects/project/roadmap">Latest plans');
  expect(fake.list).toHaveBeenCalledWith('project',null,{cursor:'saved-coordinate'});
 });
 it('shows first-page empty state and the server-reported cursor reset truthfully',async()=>{
  const first=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({})}));expect(first).toContain('No reviewed task plan has been published yet.');
  fake.list.mockResolvedValue({plans:[],nextCursor:null,reset:true});
  const reset=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({cursor:'bad'})}));expect(reset).toContain('Showing the latest published plans.');expect(reset).toContain('Latest plans');
 });
});
