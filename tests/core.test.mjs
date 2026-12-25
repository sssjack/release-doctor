// Synthetic bytes only. No installer, updater, or untrusted release asset is executed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { validateRelease, isManifestName } from '../core/index.mjs';

const version='1.2.3';
const name='Desk App-1.2.3-mac.zip';
const feedName='latest-mac.yml';
const payload='This is a test fixture; not an installer.\n';
const fixtureFile=(name,text) => ({
  name,size:Buffer.byteLength(text),
  sha256:createHash('sha256').update(text).digest('hex'),
  sha512:createHash('sha512').update(text).digest('base64'),
});
const target=fixtureFile(name,payload);
const feed=(changes={})=>{
  const {url=encodeURIComponent(name),sha512=target.sha512,size=target.size,version:v=version,legacy=true}=changes;
  return [
    'version: '+v,
    'files:',
    '  - url: '+url,
    '    size: '+size,
    '    sha512: '+sha512,
    ...(legacy ? ['path: '+url,'sha512: '+sha512] : []),
    "releaseDate: '2025-07-15T14:04:24.344Z'",
    '',
  ].join('\n');
};
const data=(text=feed(), files=[target], manifestName=feedName) => ({
  version, files:[...files,fixtureFile(manifestName,text)],
  expected:[...files.map(x=>x.name),manifestName], manifests:[{name:manifestName,content:text}],
});
const codes=r=>r.issues.map(x=>x.code);
async function rejects(options, ...expected) {
  const r=await validateRelease(options);
  assert.equal(r.ok,false);
  assert.equal(r.summary.errors,r.issues.filter(x=>x.severity==='error').length);
  for (const code of expected) assert.ok(codes(r).includes(code),code+' missing: '+JSON.stringify(r.issues));
  return r;
}

test('happy path: real byte counts and hash encodings, legacy fields, escaped URL, exact report',async()=>{
  const r=await validateRelease(data());
  assert.deepEqual(r,{ok:true,version,issues:[],files:data().files,summary:{errors:0,warnings:0,checkedFiles:2}});
  assert.equal(isManifestName(feedName),true);
  assert.equal(isManifestName('beta.YAML'),true);
  assert.equal(isManifestName('a.yml.zip'),false);
  assert.equal(isManifestName(null),false);
});
test('allow static releases only with explicit expectations; no inferred updater policy',async()=>{
  const input={version,files:[target],expected:[target.name]};
  assert.equal((await validateRelease(input)).ok,true);
  await rejects({...input,expected:[]},'NO_EXPECTATIONS');
  await rejects({...input,files:[]},'NO_FILES','EXPECTED_MISSING');
  await rejects({...input,expected:[target.name,feedName]},'EXPECTED_MISSING');
  await rejects(undefined,'INPUT_INVALID','VERSION_INVALID','NO_FILES');
});
test('semver rules include prerelease/build and restrict zero padding, v prefixes and whitespace',async()=>{
  for (const v of ['0.1.0','2.10.0-beta.3','1.0.0-0','1.0.0+build.4','1.0.0-alpha.2+build.9']) {
    const f=fixtureFile('payload.bin',payload);
    const r=await validateRelease({version:v,files:[f],expected:[f.name]});
    assert.equal(r.ok,true,v);
  }
  for (const v of ['','v1.2.3','1','01.2.3','1.2.3-01','1.2.3-beta_1','1.2.3-a..b','1.2.3\n']) {
    await rejects({...data(),version:v},'VERSION_INVALID');
  }
});
test('checks filename version independently of the exact name list',async()=>{
  for (const [n,v] of [['App-1.2.2.exe',version],['my-1.2.30.zip',version],['App-v1.2.3-rc.1.zip',version],['App-1.2.3.zip','1.2.3-rc.1']]) {
    const f=fixtureFile(n,'hi');
    await rejects({version:v,expected:[n],files:[f]},'FILENAME_VERSION_MISMATCH');
  }
  const n='App-1.2.3-rc.1-x64.exe';
  assert.ok((await validateRelease({version:'1.2.3-rc.1',expected:[n],files:[fixtureFile(n,'x')]})).ok);
  for (const [v,wrong] of [['1.2.3-rc.1','App-1.2.3-rc.1.7.zip'],['1.2.3+build.1','App-1.2.3+build.1.7.zip']])
    await rejects({version:v,expected:[wrong],files:[fixtureFile(wrong,'x')]},'FILENAME_VERSION_MISMATCH');
  const archive='App-1.2.3.7z';
  assert.ok((await validateRelease({version,expected:[archive],files:[fixtureFile(archive,'x')]})).ok);
});
test('rollout controls cannot pass with a non-integer or out-of-range percentage',async()=>{
  for (const value of ['135','100.1','-1','not-a-number','false']) {
    await rejects(data(feed()+'stagingPercentage: '+value+'\n'),'MANIFEST_ENTRY');
  }
  for (const value of ['0','10','100']) {
    assert.deepEqual((await validateRelease(data(feed()+'stagingPercentage: '+value+'\n'))).issues,[]);
  }
});
test('release byte changes with unchanged size cannot pass an old feed',async()=>{
  const changed=fixtureFile(name,payload.replace('test','same'));
  assert.equal(target.size,changed.size);
  await rejects(data(feed(),[changed]),'SHA512_MISMATCH');
  await rejects(data(feed({size:target.size+1})),'SIZE_MISMATCH');
});
test('missing/unexpected/empty assets, both digests and unsafe metadata fail closed',async()=>{
  const d=data();
  d.expected.push('missing.exe');
  d.files.push({...fixtureFile('extra.dmg',''),sha256:'invalid',sha512:'bad'});
  await rejects(d,'EXPECTED_MISSING','UNEXPECTED_FILE','FILE_EMPTY','DIGEST_INVALID');
  for (const size of [1.5,-1,2**53,'42',NaN]) await rejects(data(feed(),[{...target,size}]),'SIZE_INVALID');
  await rejects(data(feed(),[{...target,sha512:'A'.repeat(85)+'B=='}]),'DIGEST_INVALID');
});
test('Windows-unsafe, traversal, percent escapes and duplicate portable names are rejected',async()=>{
  for (const n of ['../other','dir/file','dir\\file','C:drive','CON','nul.txt','trailing.','%2e%2e','\u0000','x\n']) {
    await rejects({version,files:[fixtureFile(n,'x')],expected:[n]},'NAME_UNSAFE');
  }
  for (const [a,b] of [['App.exe','App.exe'],['Desk.exe','desk.exe'],['Café','Cafe\u0301']]) {
    await rejects({version,files:[fixtureFile(a,'1'),fixtureFile(b,'2')],expected:[a,b]},'DUPLICATE_NAME','EXPECTED_DUPLICATE');
  }
});
test('feed content must correspond to a named asset with exactly one supplied source',async()=>{
  const d=data();
  await rejects({...d,manifests:[]},'MANIFEST_MISSING');
  await rejects({...d,manifests:[...d.manifests,...d.manifests]},'MANIFEST_DUPLICATE');
  await rejects({...d,files:[target]},'MANIFEST_ORPHAN','EXPECTED_MISSING');
});
test('missing, malformed, duplicate and misplaced fields are never silently dropped',async()=>{
  for (const [change,c] of [
    [s=>s.replace('version: 1.2.3','version: 1.2.4'),'MANIFEST_VERSION'],
    [s=>s.replace('    size: '+target.size+'\n',''),'MANIFEST_ENTRY'],
    [s=>s.replace('    size: '+target.size,'    size: -1'),'MANIFEST_ENTRY'],
    [s=>s.replace('    sha512: '+target.sha512,'    sha512: invalid'),'MANIFEST_ENTRY'],
    [s=>s.replace('    sha512:', '    size: '+target.size+'\n    sha512:'),'MANIFEST_SYNTAX'],
    [s=>s+'version: 1.2.3\n','MANIFEST_SYNTAX'],
    [s=>s.replace('files:','files: []'),'MANIFEST_SYNTAX'],
    [s=>s+'unsupportedField: 123\n','MANIFEST_SYNTAX'],
    [s=>s.replace('    size: '+target.size,'    size: "'+target.size+'"'),'MANIFEST_SYNTAX'],
    [s=>s.replace('  - url: '+encodeURIComponent(name),'  - url: true'),'MANIFEST_SYNTAX'],
    [s=>s.replace('version: 1.2.3','version: 1.2.3\u2028other'),'MANIFEST_SYNTAX'],
    [s=>s.replace('    size: ', '     size: '),'MANIFEST_SYNTAX'],
    [s=>s+'---\nversion: 3.0.0\n','MANIFEST_SYNTAX'],
    [s=>s.replace('files:', 'files: &anchor'),'MANIFEST_SYNTAX'],
    [s=>s.replace('    size: '+target.size,'    size: *alias'),'MANIFEST_SYNTAX'],
    [s=>s+'releaseNotes: |\n  First\n','MANIFEST_SYNTAX'],
    [s=>s.replace('  - url:', '\t- url:'),'MANIFEST_SYNTAX'],
    [s=>s.replace('  - url:', '  - foo:'),'MANIFEST_SYNTAX'],
    [s=>s.replace(/files:[\s\S]*?path:/,'files:\npath:'),'MANIFEST_FILES'],
    [()=> 'x'.repeat(262145),'MANIFEST_SYNTAX'],
  ]) await rejects(data(change(feed())),c);
});
test('supported subset handles CRLF/BOM, header, inline comments, quoted name and indentless list',async()=>{
  const text=('\uFEFF---\n# comment\n'+feed().replaceAll(encodeURIComponent(name),"'"+name+"' # verified").
    replace('  - url:','- url:').replaceAll('    ','  ')+'releaseName: "Test \\"preview\\"" # description\n...\n').replaceAll('\n','\r\n');
  const r=await validateRelease(data(text));
  assert.deepEqual(r.issues,[]);
});
test('rejects nonlocal references and path ambiguity without following anything',async()=>{
  for (const url of ['../tmp.zip','a/b.zip','a\\b.zip','https://example.invalid/a.zip','//example.invalid/a.zip','C:/bin.zip','%2e%2e%2fout','%252e%252e%252fout','a.zip?x=1','a.zip#fragment','x%00.zip','a%ZZ.zip']) {
    // Quoted to avoid even treating the leading % as YAML syntax.
    const text=feed({url:"'"+url+"'"});
    await rejects(data(text),'URL_UNSAFE');
  }
});
test('per-target verification, duplicate targets and consistency of the legacy tuple',async()=>{
  const missing=feed({url:'absent.zip'});
  await rejects(data(missing),'TARGET_MISSING');
  const duplicated=feed().replace('path:', '  - url: '+encodeURIComponent(name)+'\n    size: '+target.size+'\n    sha512: '+target.sha512+'\npath:');
  await rejects(data(duplicated),'TARGET_DUPLICATE');
  const wrong=feed().replace('path: '+encodeURIComponent(name),'path: other.zip');
  await rejects(data(wrong),'LEGACY_MISMATCH');
  await rejects(data(feed().replace('\nsha512: '+target.sha512+'\n','\n')),'LEGACY_MISMATCH');
  await rejects(data(feed()+'size: 123456\n'),'LEGACY_MISMATCH');
});
test('macOS feed needs a listed ZIP; an unrelated ZIP in the folder is insufficient',async()=>{
  const dmgName='Desk App-1.2.3.dmg', dmg=fixtureFile(dmgName,payload);
  await rejects(data(feed({url:encodeURIComponent(dmgName)}),[dmg,target]),'MAC_ZIP_MISSING');
  const good=data(feed(),[target,dmg],'beta-mac-arm64.yml');
  assert.ok((await validateRelease(good)).ok);
  assert.ok((await validateRelease(data(feed({url:encodeURIComponent(dmgName)}),[dmg],'beta.yml'))).ok);
});
test('API is deterministic, does not mutate callers or disclose extra fields or content',async()=>{
  const d=data(), extra={...d.files[0],irrelevantSecret:'not in output'};
  d.files=[extra,d.files[1]].reverse(); const before=JSON.stringify(d);
  const r=await validateRelease(d);
  assert.equal(JSON.stringify(d),before);
  assert.equal(JSON.stringify(r).includes('irrelevantSecret'),false);
  assert.deepEqual(r,await validateRelease({...d,files:[...d.files].reverse(),expected:[...d.expected].reverse()}));
  assert.equal(JSON.stringify(r).includes('releaseDate'),false);
});
