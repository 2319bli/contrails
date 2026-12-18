import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

const api = new URL(process.argv[2]);
const loopback = api.protocol === 'http:' && api.hostname === '127.0.0.1';
if ((!loopback && api.protocol !== 'https:') || api.username || api.password || api.href !== api.origin + '/') {
    throw new Error('Provide an HTTPS API origin, without a path or credentials.');
}

const output = new URL('../dist/pages/', import.meta.url);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const files = [
    'index.html', 'login.html', 'editor.html', 'editor.css', 'maps.html', 'about.html', 'style.css',
    'bgs', 'fonts', 'img', 'js', 'maps', 'sounds',
];
await Promise.all(files.map(file =>
    cp(new URL('../' + file, import.meta.url), new URL(file, output), { recursive: true })));
await writeFile(new URL('js/cloud-config.js', output),
    'window.CONTRAILS_API_ORIGIN = ' + JSON.stringify(api.origin) + ';\n');
await writeFile(new URL('.nojekyll', output), '');
