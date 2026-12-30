import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
async function enumerate(dir, root=dir) {
  const paths=[];
  for(const e of await readdir(dir,{withFileTypes:true})) {
    const path=join(dir,e.name);
    if(e.isDirectory()) paths.push(...await enumerate(path,root));
    else if(e.isFile()) paths.push('/'+path.slice(root.length+1));
  }
  return paths;
}
const all=(await enumerate('out')).filter(path=>path!=='/sw.js'&&!path.startsWith('/404')&&!path.startsWith('/_not-found')).sort();
const paths=all.map(path=>path.endsWith('/index.html')?path.slice(0,-10):path);
const hash=createHash('sha256');
for(const path of all) hash.update(path).update(await readFile('out'+path));
const template=await readFile('public/sw.js','utf8');
hash.update(template);
const version='openpatch-'+hash.digest('hex').slice(0,16);
await writeFile('out/sw.js',template.replace("'openpatch-build'",JSON.stringify(version)).replace('/* BUILD_SHELL */ []',JSON.stringify([...new Set(paths)])));
console.log('Versioned',version,'with',paths.length,'same-origin shell assets');
