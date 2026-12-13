// Bundles the Lambdas with esbuild and zips them (no zip CLI needed).
//   src/handler.mjs        -> dist/api.zip       (index.mjs, export handler)
//   src/jobs/reminders.mjs -> dist/reminders.zip (index.mjs, export handler)
// Missing entries are skipped with a warning.
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const ENTRIES = [
  { name: 'api', entry: 'src/handler.mjs' },
  { name: 'reminders', entry: 'src/jobs/reminders.mjs' },
];

/** Minimal deterministic zip writer (deflate). files: [{ name, data: Buffer }] */
function zip(files) {
  const locals = []; const centrals = []; let offset = 0;
  const dosTime = 0; const dosDate = (1980 - 1980) << 9 | 1 << 5 | 1; // fixed timestamp -> reproducible zips
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const crc = zlib.crc32(f.data) >>> 0;
    const comp = zlib.deflateRawSync(f.data, { level: 9 });
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8); local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x031e, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(f.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });
let built = 0;
for (const { name, entry } of ENTRIES) {
  const abs = path.join(ROOT, entry);
  if (!existsSync(abs)) { console.warn(`build: WARNING ${entry} not found, skipping ${name}.zip`); continue; }
  const outdir = path.join(DIST, name);
  await build({
    entryPoints: [abs], outfile: path.join(outdir, 'index.mjs'), bundle: true, platform: 'node', target: 'node22',
    format: 'esm', external: ['@aws-sdk/*'], minify: false, sourcemap: false, legalComments: 'none', logLevel: 'warning',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  const code = await readFile(path.join(outdir, 'index.mjs'));
  const out = path.join(DIST, `${name}.zip`);
  await writeFile(out, zip([{ name: 'index.mjs', data: code }]));
  console.log(`build: ${path.relative(ROOT, out)} (${(code.length / 1024).toFixed(1)} KiB bundle)`);
  built++;
}
if (!built) { console.error('build: nothing built'); process.exit(1); }
