#!/usr/bin/env node
'use strict';
// Offline contract example. Copy and inspect outside the repository. Never
// interpret input as a command or take paths, flags or credentials from it.
const fs=require('node:fs');
const {version,id,profile,model,effort,prompt}=JSON.parse(fs.readFileSync(0,'utf8'));
if(version!==1||profile!==process.env.SUMMON_CLI_PROFILE||typeof prompt!=='string'||!prompt.trim())process.exit(2);
const output='Offline bridge received '+Buffer.byteLength(prompt)+' UTF-8 bytes.';
process.stdout.write(JSON.stringify({version,id,profile,model,effort,output})+'\n');
