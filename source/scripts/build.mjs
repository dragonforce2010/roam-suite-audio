import { build } from 'esbuild';
import { readdir, readFile, mkdir, writeFile, copyFile, stat, mkdtemp, rename } from 'node:fs/promises';
import { resolve, join, dirname, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

async function copyTree(from, to) {
  if (!(await stat(from).catch(() => null))?.isDirectory()) return;
  await mkdir(to,{recursive:true});
  for(const file of await readdir(from)){
    const source=join(from,file),target=join(to,file);
    if((await stat(source)).isDirectory())await copyTree(source,target);else await copyFile(source,target);
  }
}

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const project = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
let revision,dirty;
try{
  const top=execFileSync('git',['rev-parse','--show-toplevel'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  if(resolve(top)!==root)throw new Error('Source archive is inside another repository');
  revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  dirty=!!execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim();
}catch{
  const sourceVersion=JSON.parse(await readFile(join(root,'source-version.json'),'utf8'));
  if(!/^[a-f0-9]{40}$/.test(sourceVersion.revision)||typeof sourceVersion.dirty!=='boolean')throw new Error('Invalid source-version.json provenance');
  ({revision,dirty}=sourceVersion);
}
const only = process.argv.slice(2);
const names = (await readdir(join(root, 'packages'))).filter(name => name !== 'core' && (!only.length || only.includes(name))).sort();
const mime = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.svg': 'image/svg+xml', '.png': 'image/png' };
const inlineCss = {
  name: 'self-contained-css',
  setup(builder) {
    builder.onLoad({ filter: /\.css$/ }, async ({ path }) => {
      let css = await readFile(path, 'utf8');
      const urls = [...css.matchAll(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/g)];
      for (const match of urls) {
        if (/^(?:data:|https?:|#|\/\/)/i.test(match[2])) continue;
        const file = resolve(dirname(path), match[2].split(/[?#]/)[0]);
        const encoded = (await readFile(file)).toString('base64');
        css = css.replaceAll(match[0], `url("data:${mime[extname(file)] || 'application/octet-stream'};base64,${encoded}")`);
      }
      return { contents: `export default ${JSON.stringify(css)};`, loader: 'js' };
    });
  },
};

await mkdir(dist, { recursive: true });
const stage=await mkdtemp(join(dist,'.stage-'));
const artifacts = [];
for (const name of names) {
  const entry = join(root, 'packages', name, 'src', 'index.ts');
  if (!(await stat(entry).catch(() => null))?.isFile()) continue;
  const out = join(stage, name);
  await mkdir(out, { recursive: true });
  const result = await build({
    absWorkingDir:root,
    entryPoints: [entry], outfile: join(out, 'extension.js'), bundle: true,
    format: 'esm', platform: 'browser', target: ['chrome116'],
    sourcemap: true, metafile: true, minify: false, legalComments:'eof', plugins: [inlineCss],
    banner: { js: `// Roam Plugin Suite ${project.version} | ${name} | ${revision}${dirty ? '+working-tree' : ''}` },
  });
  const code = await readFile(join(out, 'extension.js'));
  const manifest = { name: `Roam Suite: ${name}`, version: project.version, main: 'extension.js',
    sourceCommit: revision, dirty, sha256: createHash('sha256').update(code).digest('hex'),
    bytes: code.length, inputs: Object.keys(result.metafile.inputs).sort() };
  await writeFile(join(out, 'build.json'), JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(join(out,'extension.css'),'/* Component styles are bundled and lifecycle-managed by extension.js. */\n');
  await writeFile(join(out,'CHANGELOG.md'),`# ${project.version}\n\nDevelopment candidate built from ${revision}${dirty?' with working-tree changes':''}. See the acceptance report before release.\n`);
  for (const file of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'NOTICE.md']) {
    const specific = join(root, 'packages', name, file);
    const common = join(root, file);
    const source = (await stat(specific).catch(() => null))?.isFile() ? specific : common;
    if ((await stat(source).catch(() => null))?.isFile()) await copyFile(source, join(out, file));
  }
  await copyTree(join(root,'packages',name,'licenses'),join(out,'licenses'));
  const depNames=new Set();
  for(const input of Object.keys(result.metafile.inputs)){
    const parts=input.split('node_modules/');if(parts.length<2)continue;
    const bits=parts.at(-1).split('/');depNames.add(bits[0].startsWith('@')?bits.slice(0,2).join('/'):bits[0]);
  }
  for(const depName of [...depNames].sort()){
    const directory=join(root,'node_modules',depName),target=join(out,'licenses','dependencies',depName.replaceAll('/','_'));
    await mkdir(target,{recursive:true});
    for(const file of await readdir(directory))if(/^(?:licen[cs]e|copying|notice)(?:\.|$)/i.test(file) && (await stat(join(directory,file))).isFile())await copyFile(join(directory,file),join(target,file));
    await copyFile(join(directory,'package.json'),join(target,'package.json'));
  }
  // Full typed source, tests and license files are required: metafile inputs omit type-only imports.
  const sourceRoot=join(out,'source');await mkdir(sourceRoot,{recursive:true});
  await copyTree(join(root,'packages'),join(sourceRoot,'packages'));
  await copyTree(join(root,'tests'),join(sourceRoot,'tests'));
  await copyTree(join(root,'docs','upstreams'),join(sourceRoot,'docs','upstreams'));
  for(const file of ['package.json','package-lock.json','LICENSE','tsconfig.json','README.md','UPSTREAMS.md','CONTRACT.md'])if((await stat(join(root,file)).catch(()=>null))?.isFile())await copyFile(join(root,file),join(sourceRoot,file));
  await writeFile(join(sourceRoot,'source-version.json'),JSON.stringify({revision,dirty},null,2)+'\n');
  await copyTree(join(root,'scripts'),join(sourceRoot,'scripts'));
  await writeFile(join(out, 'package.json'), JSON.stringify({ name: `roam-suite-${name}`, version: project.version, type: 'module', main: 'extension.js' }, null, 2) + '\n');
  const presets = join(root, 'packages', name, 'presets');
  if ((await stat(presets).catch(() => null))?.isDirectory()) {
    await mkdir(join(out, 'presets'), { recursive: true });
    for (const preset of await readdir(presets)) await copyFile(join(presets, preset), join(out, 'presets', preset));
  }
  const zipPath = join(dist, `roam-suite-${name}-${project.version}.zip`);
  execFileSync('python3',[join(root,'scripts','archive.py'),out,zipPath]);
  const published=join(dist,name);
  // Preserve the prior generated directory, but never include its stale files in a fresh archive.
  if(await stat(published).catch(()=>null))await rename(published,join(stage,`previous-${name}`));
  await rename(out,published);
  artifacts.push({ name, ...manifest, archive: zipPath.slice(root.length + 1) });
}
if (!artifacts.length) throw new Error('No plugin entry points were found');
await writeFile(join(dist, 'manifest.json'), JSON.stringify({ version: project.version, sourceCommit: revision, dirty, artifacts }, null, 2) + '\n');
console.log(artifacts.map(a => `${a.name}: ${a.bytes} bytes, sha256 ${a.sha256}`).join('\n'));
