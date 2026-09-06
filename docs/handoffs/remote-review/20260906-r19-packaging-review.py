import base64,json,pathlib,shutil,subprocess
P=pathlib.Path
repo=P('/home/codex/projects/tanduna'); root=P('/home/codex/tanduna-work'); hand=P('/home/codex/tanduna-handoff')
flat=root/'release-r19-flat'; packed=root/'release-r19-packed'; own=P('/tmp/tanduna-r19-packaging-review-reconstructed-r2')
f=json.loads((hand/'r19-flat-mapping.json').read_text()); p=json.loads((hand/'r19-packed-mapping.json').read_text()); prev=json.loads((hand/'r18-flat-mapping.json').read_text())
assert f['commit']==p['commit']=='93a9c89'; assert p['unchangedMapping']==f
entries=f['sourceUnchanged']; uploads=p['uploadFiles']; packedpaths=p['packedSources']; configs=f['configurationOnly']
assert len(entries)==len({x['source'] for x in entries})==len({x['destination'] for x in entries})==336
assert len(uploads)==len(set(uploads))==234; assert len(packedpaths)==len(set(packedpaths))==109; assert len(configs)==5
expected={x['destination'] for x in entries}|set(configs)
assert {str(x.relative_to(flat)) for x in flat.rglob('*') if x.is_file()}==expected
assert len(expected)==341
for x in entries:
 blob=subprocess.check_output(['git','show','93a9c89:'+x['source']],cwd=repo)
 assert (flat/x['destination']).read_bytes()==blob,x
for path in configs:
 assert (flat/path).read_bytes()==(root/'release-r18-flat'/path).read_bytes(),path
for path in ['materialize-workspace.mjs']:
 assert (packed/path).read_bytes()==(root/'release-r18-packed'/path).read_bytes(),path
assert p['installCommand']=='node materialize-workspace.mjs && corepack pnpm install --frozen-lockfile'
assert p['buildCommand']=='corepack pnpm build'
assert not own.exists(); own.mkdir()
for path in uploads:
 pp=P(path); assert not pp.is_absolute() and '..' not in pp.parts and not (packed/path).is_symlink()
 target=own/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes((packed/path).read_bytes())
packedentries=json.loads((own/'workspace-sources.json').read_text())
assert {x['path'] for x in packedentries}==set(packedpaths); assert len(packedentries)==109
for x in packedentries:
 assert base64.b64decode(x['base64'],validate=True)==(flat/x['path']).read_bytes(),x['path']
assert set(uploads)-{'materialize-workspace.mjs','workspace-sources.json'}==expected-set(packedpaths)
for path in set(uploads)-{'materialize-workspace.mjs','workspace-sources.json'}:
 assert (own/path).read_bytes()==(flat/path).read_bytes(),path
subprocess.run(['/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin/node','materialize-workspace.mjs'],cwd=own,check=True)
actual={str(x.relative_to(own)) for x in own.rglob('*') if x.is_file()}-{'materialize-workspace.mjs','workspace-sources.json'}
assert actual==expected
for path in actual: assert (own/path).read_bytes()==(flat/path).read_bytes(),path
changed=subprocess.check_output(['git','diff','--name-only','a0d16da','93a9c89','--','apps','packages'],cwd=repo,universal_newlines=True).splitlines()
assert len(changed)==13
mapped={x['source']:x['destination'] for x in entries}
tests=[x for x in changed if '/tests/' in x]; assert len(tests)==2
assert all(x not in mapped for x in tests); assert all(x in mapped for x in changed if x not in tests)
# Compare frozen commit's changed source to independently reviewed candidates.
overview={'apps/web/app/p/[projectSlug]/page.tsx','apps/web/components/tanduna/ProjectOverviewPresentation.tsx','apps/web/components/tanduna/ProjectNav.tsx','apps/web/tests/project-overview-presentation.test.ts'}
nav={'apps/web/app/p/[projectSlug]/layout.tsx','apps/web/components/tanduna/ProjectNavigation.tsx'}
for path in changed:
 clone=P('/tmp/tanduna-overview-review') if path in overview else P('/tmp/tanduna-project-navigation-review') if path in nav else P('/tmp/tanduna-prerequisite-review')
 assert (clone/path).read_bytes()==subprocess.check_output(['git','show','93a9c89:'+path],cwd=repo),path
# The deployable delta against R18 is exactly the eleven changed product paths.
prevpaths={x['destination'] for x in prev['sourceUnchanged']}|set(prev['configurationOnly'])
actualdelta={path for path in expected|prevpaths if not (flat/path).exists() or not (root/'release-r18-flat'/path).exists() or (flat/path).read_bytes()!=(root/'release-r18-flat'/path).read_bytes()}
assert actualdelta=={mapped[x] for x in changed if x not in tests},actualdelta
excluded=[]
for path in actual|set(uploads):
 parts=P(path).parts
 if any(x in parts for x in ['.git','.next','node_modules','.data','.env','.vercel','.planning','tests','__tests__']) or P(path).suffix in ['.sql','.log'] or any(x.startswith('.env') for x in parts) or path.endswith('.test.ts') or path.endswith('.spec.ts'):
  excluded.append(path)
assert not excluded,excluded
report={'commit':'93a9c89','gitSourceFilesCompared':336,'flatFiles':341,'uploadFiles':234,'packedEntries':109,'reconstructedFilesWithoutPackagingHelpers':len(actual),'r18ConfigurationParity':configs,'r18MaterializerParity':True,'changedSourcePaths':changed,'testsIntentionallyOmitted':tests,'mappedProductDelta':sorted(actualdelta),'independentlyReviewedSourceParity':True,'excludedUploadOrReconstructedPaths':excluded,'installCommand':p['installCommand'],'buildCommand':p['buildCommand'],'result':'PASS'}
P('/tmp/tanduna-r19-packaging-review.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
