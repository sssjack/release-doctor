import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const entry = fileURLToPath(new URL('../cli/index.mjs', import.meta.url));
const cli = (...args) => spawnSync(process.execPath,[entry,...args],{encoding:'utf8',timeout:20000});
async function fixture(t) {
  const home=await mkdtemp(join(tmpdir(),'rd-cli-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const dir=join(home,'release'); await mkdir(dir);
  const name='Orbit-1.0.1.exe', data=Buffer.from([0,4,19,78,0,255]);
  const hash=createHash('sha512').update(data).digest('base64');
  await writeFile(join(dir,name),data);
  await writeFile(join(dir,'latest.yml'),`version: 1.0.1\nfiles:\n  - url: ${name}\n    sha512: ${hash}\n    size: ${data.length}\n`);
  return {home,dir,name,data,args:['check','--dir',dir,'--version','1.0.1','--expect',name,'--expect','latest.yml']};
}
test('CLI hashes actual bytes and exports identical JSON without modifying inputs',async t=>{
  const {home,dir,name,data,args}=await fixture(t), report=join(home,'out.json');
  const r=cli(...args,'--json','--report',report);
  assert.equal(r.status,0,r.stderr); assert.equal(r.stdout,await readFile(report,'utf8'));
  const parsed=JSON.parse(r.stdout); assert.equal(parsed.ok,true);
  assert.equal(parsed.files.find(f=>f.name===name).sha256,createHash('sha256').update(data).digest('hex'));
  assert.deepEqual(await readFile(join(dir,name)),data);
});
test('CLI fails stale manifest even after same-size replacement',async t=>{
  const {dir,name,data,args}=await fixture(t); data[0]=19; await writeFile(join(dir,name),data);
  const r=cli(...args,'--json'); assert.equal(r.status,1,r.stderr);
  assert(JSON.parse(r.stdout).issues.some(i=>i.code==='SHA512_MISMATCH'));
});
test('CLI requires independent inventory and version; rejects ambiguous arguments',async t=>{
  const {dir,args}=await fixture(t);
  for (const p of [[],['check','--dir',dir,'--version','1.0.1'],['check','--dir',dir,'--expect','latest.yml'],[...args,'--expect','../x'],[...args,'--version','1.0.1'],[...args,'--bad'],[...args,'--report']]) {
    const r=cli(...p); assert.equal(r.status,2,r.stderr); assert.equal(r.stdout,'');
  }
});
test('CLI rejects disappearing/unexpected files against allowlist',async t=>{
  const {dir,args}=await fixture(t); await rm(join(dir,'latest.yml')); await writeFile(join(dir,'draft.log'),'private');
  const r=cli(...args,'--json'); assert.equal(r.status,1,r.stderr);
  const codes=JSON.parse(r.stdout).issues.map(i=>i.code);
  assert(codes.includes('EXPECTED_MISSING')); assert(codes.includes('UNEXPECTED_FILE'));
});
test('CLI refuses to write inside the release or overwrite an existing report',async t=>{
  const {home,dir,args}=await fixture(t);
  assert.equal(cli(...args,'--report',join(dir,'out.json')).status,2);
  const kept=join(home,'out.json'); await writeFile(kept,'keep me');
  assert.equal(cli(...args,'--report',kept).status,2);
  assert.equal(await readFile(kept,'utf8'),'keep me');
});
test('CLI refuses nested directories and never descends into them',async t=>{
  const {dir,args}=await fixture(t); await mkdir(join(dir,'sub'));
  await writeFile(join(dir,'sub','other.exe'),'not scanned');
  const r=cli(...args); assert.equal(r.status,2); assert.match(r.stderr,/not a regular file/i); assert(!r.stderr.includes('other.exe'));
});
test('CLI refuses a linked file or linked root',async t=>{
  const {home,dir,name,args}=await fixture(t);
  try { await symlink(join(dir,name),join(dir,'alias.exe')); }
  catch(e) { if(e.code==='EPERM'||e.code==='EACCES') return t.skip('Creating symlinks not permitted here'); throw e; }
  let r=cli(...args); assert.equal(r.status,2); assert.match(r.stderr,/not a regular file/i);
  await rm(join(dir,'alias.exe')); const alias=join(home,'alias');
  await symlink(dir,alias,process.platform==='win32'?'junction':'dir');
  r=cli('check','--dir',alias,'--version','1.0.1','--expect',name);
  assert.equal(r.status,2); assert.match(r.stderr,/directory, not a symlink/);
});
test('CLI provides version and practical usage',()=>{
  assert.match(cli('--version').stdout,/^\d+\.\d+\.\d+\s*$/);
  assert.match(cli('--help').stdout,/--expect NAME/);
});
