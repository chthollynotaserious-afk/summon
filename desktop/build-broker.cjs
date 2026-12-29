'use strict';
if (process.platform === 'win32') {
  const path = require('node:path');
  const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  require('node:child_process').execFileSync(compiler, [
    '/nologo', '/target:exe', '/platform:x64', '/optimize+', '/reference:System.IO.Compression.dll',
    '/out:' + path.resolve(__dirname, '../src/pi/ProjectBroker.exe'),
    path.join(__dirname, 'ProjectBroker.cs')
  ], {stdio: 'inherit'});
}
