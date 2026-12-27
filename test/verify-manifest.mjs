// The manifest decides whether this plugin exists at all.
//
// DSH reads `engines.dsh` first; when it is ABSENT the compatibility gate falls back to every
// `@deepseek-ai/dsh-*` peerDependency (`unmetRequirements()` in dsh-app-boot). A bundle that fails that gate
// is not a degraded plugin — it is dropped whole, with one stderr line and nothing in the GUI: no tools, no
// settings page, no ACP providers. That is exactly what 0.5.1 did on DSH 0.3.0-rc.1, where all five peers
// still read `^0.2.0-rc.2`.
//
// So the two failure shapes are asserted here rather than rediscovered after an upgrade:
//   1. no `engines.dsh` at all;
//   2. a `@deepseek-ai/dsh-*` peer range that cannot admit a 0.3.x or 0.4.x runtime
//      (`^0.2.x`, `<0.3.0`, `~0.2.x`, or a range that stops before 0.4).
//
// Everything else below is structural: what the package promises to ship, and the Loader row it must match.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let failures = 0;
const check = (label, condition, detail) => {
  if (condition) {
    console.log(`  ok   ${label}`);
    return;
  }
  failures += 1;
  console.log(`  FAIL ${label}${detail === undefined ? '' : `: ${detail}`}`);
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const patchText = readFileSync(join(root, 'cordis.patch.yml'), 'utf8');

console.log('the compatibility gate:');

// Shape 1: the gate must not fall back to peers. Presence of `engines.dsh` is what makes the peer list advisory.
const enginesDsh = manifest.engines?.dsh;
check('the manifest declares engines.dsh', typeof enginesDsh === 'string' && enginesDsh.trim() !== '', String(enginesDsh));
check('engines.dsh is not a workspace range', typeof enginesDsh === 'string' && !enginesDsh.includes('workspace:'), String(enginesDsh));

// Shape 2: whatever the peers say, none may veto a runtime this plugin claims to support. A range that stops
// short of 0.3 either never names it (`^0.2.x`, `~0.2.x`) or caps below it (`<0.3.0`, `<0.3.0-0`). A peer that
// names no version at all (`*`, `>=4`) is wide enough to admit 0.3 and is left alone.
const dshPeers = Object.entries(manifest.peerDependencies ?? {}).filter(([name]) => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'));
const admits03 = (range) => /0\.3\./.test(String(range)) || /^(\*|x|>=)/i.test(String(range).trim());
const admits04 = (range) => /0\.4\./.test(String(range)) || /^(\*|x|>=)/i.test(String(range).trim());
check('every dsh peer can admit a 0.3.x runtime', dshPeers.every(([, range]) => admits03(range)), JSON.stringify(dshPeers));
check('every dsh peer can admit a 0.4.x runtime', dshPeers.every(([, range]) => admits04(range)), JSON.stringify(dshPeers));
check('no dsh peer caps below 0.3', dshPeers.every(([, range]) => !/<\s*0\.3\.[0-9]/.test(String(range))), JSON.stringify(dshPeers));

console.log('\nthe package it promises to ship:');
check('cordis.patch.yml exists', existsSync(join(root, 'cordis.patch.yml')));
check('the bundle patch is declared', manifest.dsh?.bundle?.patch === './cordis.patch.yml', String(manifest.dsh?.bundle?.patch));
check('the patch names the same package as the manifest', patchText.includes(`name: '${manifest.name}'`), manifest.name);
check('index.js is shipped and present', (manifest.files ?? []).includes('index.js') && existsSync(join(root, 'index.js')));
check('the client half is shipped and present', (manifest.files ?? []).includes('lib/*.js') && existsSync(join(root, 'lib', 'client.js')));
check('the locale dictionaries are shipped', (manifest.files ?? []).includes('locale/*.json') && existsSync(join(root, 'locale')));
check('exports resolves the client subpath', manifest.exports?.['./client'] !== undefined, JSON.stringify(manifest.exports));

console.log('\nthe browser declaration:');
const client = manifest.dsh?.client;
check('dsh.client targets the web platform', client?.platform === 'web', String(client?.platform));
check('every dsh.client.inject entry is a bare package name', (client?.inject ?? []).every((id) => /^(@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*$/i.test(id)), JSON.stringify(client?.inject));
// A package here that does not exist in the runtime is a load-order promise nothing can keep; 0.5.1 listed
// `@deepseek-ai/dsh-client-runtime`, which has never shipped in either 0.2.x or 0.3.x.
check('no dsh.client.inject entry names a package this project cannot expect', (client?.inject ?? []).every((id) => id !== '@deepseek-ai/dsh-client-runtime'), JSON.stringify(client?.inject));

console.log(failures === 0 ? '\nmanifest ok' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
