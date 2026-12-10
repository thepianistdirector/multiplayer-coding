import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import PublishedRoadmapPage from '../app/projects/[projectSlug]/roadmap/page';
// The route reads the bounded plan headers, not the full publication list; a header page with no plan reads no task page.
const fake=vi.hoisted(()=>({total:0,cancelled:0,roadmap:{roadmap:null,updatedAt:null} as unknown,list:vi.fn(),page:vi.fn(async()=>{throw new Error('no task page may be read for an empty header page');})}));
vi.mock('../lib/actor',()=>({currentActor:async()=>null}));
vi.mock('../lib/app-instance',()=>({getApp:async()=>({getPublicProject:async()=>({id:'project',name:'Project',slug:'project',visibility:'PUBLIC'}),getProjectProgress:async()=>({project:{id:'project',slug:'project'},progress:{total:fake.total,done:0,active:0,blocked:0,cancelled:fake.cancelled},waves:{total:0,done:0},originalBaseline:null}),getProjectRoadmap:async()=>fake.roadmap,listPublishedTaskPlanHeaders:fake.list,getPublishedTaskPlanTaskPage:fake.page})}));
vi.mock('../components/tanduna/Frame',()=>({SiteFrame:({children}:{children:React.ReactNode})=>children}));
describe('published wave roadmap recovery',()=>{
 beforeEach(()=>{vi.stubGlobal('React',React);fake.list.mockResolvedValue({plans:[],nextCursor:null,reset:false});});afterEach(()=>vi.unstubAllGlobals());
 it('distinguishes an empty continuation from a project without plans and always offers latest',async()=>{
  const html=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({cursor:'saved-coordinate'})}));
  expect(html).toContain('No published plans are on this page.');expect(html).not.toContain('No waves yet.');expect(html).toContain('href="/projects/project/roadmap?plans=1">Latest plans');
  expect(fake.list).toHaveBeenCalledWith('project',null,{cursor:'saved-coordinate'});expect(fake.page).not.toHaveBeenCalled();
 });
 it('shows progress for quests published one by one, which have no plan to open',async()=>{
  const render=async()=>renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({})}));
  expect(await render()).not.toContain('Current scope');
  fake.total=3;
  expect(await render()).toContain('0 of 3 quests');
  fake.total=0;fake.cancelled=1;
  expect(await render()).toContain('Excluded: 1 cancelled or replaced quest.');
  fake.cancelled=0;
 });
 it('puts the saved human roadmap first and folds the technical plans below',async()=>{
  fake.roadmap={updatedAt:5,roadmap:{vision:'Every family repairs its own tools.',horizons:[{label:'5 years',summary:'A repair commons in every town.',goals:['1,000 towns']}],quarters:[{label:'Q1 · Dec 2026 – Feb 2027',status:'now',theme:'First repair kit',summary:'',goals:['Ship the kit']}]}};
  const html=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({})}));
  const order=['Project roadmap','Every family repairs its own tools.','5 years','A repair commons in every town.','1,000 towns','Q1 · Dec 2026 – Feb 2027','Now','First repair kit','Next waves','No waves yet.'].map((text)=>html.indexOf(text));
  expect(order.every((at)=>at>=0)).toBe(true);expect([...order].sort((a,b)=>a-b)).toEqual(order);
  expect(html).not.toContain('id="published-plans"');
  fake.roadmap={roadmap:null,updatedAt:null};
 });
 it('shows first-page empty state and the server-reported cursor reset truthfully',async()=>{
  const listed=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({plans:'1'})}));expect(listed).toContain('id="published-plans"');expect(listed.split('No waves yet.').length-1).toBe(1);
  const first=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({})}));expect(first).toContain('No waves yet.');expect(first.split('No waves yet.').length-1).toBe(1);
  fake.list.mockResolvedValue({plans:[],nextCursor:null,reset:true});
  const reset=renderToStaticMarkup(await PublishedRoadmapPage({params:Promise.resolve({projectSlug:'project'}),searchParams:Promise.resolve({cursor:'bad'})}));expect(reset).toContain('Showing the latest published plans.');expect(reset).toContain('Latest plans');
  // A reset lands on the first page: one first-page notice, and no 'return to the latest plans' advice.
  expect(reset.split('No waves yet.').length-1).toBe(1);expect(reset).not.toContain('No published plans are on this page.');expect(reset).not.toContain('No waves on this page.');
  expect(fake.list).toHaveBeenCalledWith('project',null,{});expect(fake.list).toHaveBeenLastCalledWith('project',null,{cursor:'bad'});expect(fake.page).not.toHaveBeenCalled();
 });
});
