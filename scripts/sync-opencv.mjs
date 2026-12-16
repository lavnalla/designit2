import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const source = require.resolve('@techstark/opencv-js');
const destination = new URL('../public/static-libs/opencv/', import.meta.url);
await mkdir(destination, { recursive: true });
const code = await readFile(source, 'utf8');
const marker = '}(this, function () {';
if (!code.includes(marker)) throw new Error('The pinned OpenCV UMD entry changed; review the module-worker shim.');
// In ES module workers top-level `this` is undefined. All algorithms/WASM remain unmodified.
await writeFile(new URL('opencv.js', destination), code.replace(marker, '}(globalThis, function () {'));
await copyFile(join(dirname(source), '..', 'LICENSE'), new URL('LICENSE', destination));
console.log('Prepared local OpenCV 4.12 runtime and license.');
