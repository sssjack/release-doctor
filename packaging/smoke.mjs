// Install through npm's real global shim in a fresh prefix, with an empty cache and no network.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const tmp=await mkdtemp(join(tmpdir(),'rd-smoke-'));
const npmCli=process.env.npm_execpath;
if (!npmCli) throw Error('Use npm run smoke:install [-- /path/to/package.tgz]');
try {
  const env={...process.env,npm_config_update_notifier:'false',npm_config_cache:join(tmp,'cache'),npm_config_userconfig:join(tmp,'empty.npmrc')};
  await writeFile(env.npm_config_userconfig,'');
  const npm=(args,cwd=tmp)=>execFileSync(process.execPath,[npmCli,'--offline','--ignore-scripts','--no-audit','--no-fund',...args],{encoding:'utf8',cwd,env});
  const tgz=process.argv[2]?resolve(process.argv[2]):join(tmp,JSON.parse(npm(['pack','--json','--pack-destination',tmp],root))[0].filename);
  const prefix=join(tmp,'prefix'); npm(['install','-g','--prefix',prefix,tgz]);
  const win=process.platform==='win32',bin=win?prefix:join(prefix,'bin');
  env.PATH=bin+delimiter+process.env.PATH;
  // Use only constant arguments with cmd.exe, never user-controlled strings.
  const run=(args)=>win?spawnSync('cmd.exe',['/d','/c','release-doctor.cmd',...args],{cwd:tmp,env,encoding:'utf8'}):spawnSync(join(bin,'release-doctor'),args,{cwd:tmp,env,encoding:'utf8'});
  const version=run(['--version']); assert.equal(version.status,0,version.stderr); assert.equal(version.stdout.trim(),pkg.version);
  const artifact='Demo-1.2.3.exe',data=Buffer.from([0,5,9,0]);
  await mkdir(join(tmp,'rel')); await writeFile(join(tmp,'rel',artifact),data);
  const hash=createHash('sha512').update(data).digest('base64');
  await writeFile(join(tmp,'rel','latest.yml'),`version: 1.2.3\nfiles:\n  - url: ${artifact}\n    sha512: ${hash}\n    size: ${data.length}\n`);
  const args=['check','--dir','rel','--version','1.2.3','--expect',artifact,'--expect','latest.yml','--json'];
  let outcome=run(args); assert.equal(outcome.status,0,outcome.stderr); assert.equal(JSON.parse(outcome.stdout).ok,true);
  data[1]++; await writeFile(join(tmp,'rel',artifact),data);
  outcome=run(args); assert.equal(outcome.status,1,outcome.stderr);
  assert(JSON.parse(outcome.stdout).issues.some(i=>i.code==='SHA512_MISMATCH'));
  console.log('PASS: offline npm global install, executable shim, version, valid and stale artifact checks ('+process.platform+').');
} finally { await rm(tmp,{recursive:true,force:true}); }
