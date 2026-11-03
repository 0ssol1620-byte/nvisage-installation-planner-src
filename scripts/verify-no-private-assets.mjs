// RG-02 / RG-09 build gate: fail if the production bundle contains private CAD material,
// preview GLBs, or references to the private asset folder / dev-only URL.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const dist = join(import.meta.dirname, '..', 'dist');
const FORBIDDEN_EXT = new Set(['.stp', '.step', '.iges', '.igs', '.fcstd', '.glb', '.gltf', '.map']);
const FORBIDDEN_TEXT = [
  'source-assets-private',
  '__private-preview',
  // equipment is shown by product name only (owner instruction 2026-10-12)
  'Carl',
  'carlofet',
  // source CAD hashes must not leak into customer bundles (blueprint §16.2)
  '67abf0024901f2d764ecb0361fac793e725c250d487e81efd0c91dfb1cd9bc49',
  '7f5dafaebb9156d94f6a755574d2c77b52a5e6be74911bd8f7fa31c569ac0e36',
  '03569e7296c131f70d4f592fe9846ece03e0b87976970ae34966568282fcebc4',
];
// DL-35 product models + the MIT-licensed golfer figure (Microsoft Rocketbox, DL-41)
const APPROVED_MODEL = /^(sensor-(n1|n2|neo-e)|golfer)-[\w-]{8}\.glb$/;
// source metadata that must have been stripped by scripts/cad/publish_glb.py
const MODEL_FORBIDDEN = ['sourceCad', '.stp', 'previewOnly', 'G4F-1300G', 'LM-ES-ASSY', 'N2-5000G'];
const TEXT_EXT = new Set(['.js', '.css', '.html', '.json', '.txt', '.svg', '.webmanifest']);

const problems = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    const ext = extname(name).toLowerCase();
    // DL-35: only the three approved, metadata-free product models may ship
    const approvedModel = ext === '.glb' && APPROVED_MODEL.test(name);
    if (FORBIDDEN_EXT.has(ext) && !approvedModel) problems.push(`forbidden file type: ${relative(dist, p)}`);
    if (approvedModel) {
      const bin = readFileSync(p).toString('latin1');
      for (const needle of [...FORBIDDEN_TEXT, ...MODEL_FORBIDDEN]) if (bin.includes(needle)) problems.push(`"${needle.slice(0, 24)}…" found in ${relative(dist, p)}`);
    }
    if (TEXT_EXT.has(ext)) {
      const txt = readFileSync(p, 'utf8');
      for (const needle of FORBIDDEN_TEXT) if (txt.includes(needle)) problems.push(`"${needle.slice(0, 24)}…" found in ${relative(dist, p)}`);
    }
  }
};
walk(dist);
// DL-46: licence notices for bundled open-source code, fonts and the Rocketbox golfer must ship
const noticesFile = join(dist, 'THIRD_PARTY_NOTICES.txt');
try {
  const notices = readFileSync(noticesFile, 'utf8');
  for (const needle of ['react ', 'three ', 'Rocketbox', 'pretendard', 'SIL Open Font License']) if (!notices.includes(needle)) problems.push(`THIRD_PARTY_NOTICES.txt is missing "${needle.trim()}"`);
} catch {
  problems.push('THIRD_PARTY_NOTICES.txt missing from dist/');
}
if (problems.length) {
  console.error('✗ private-asset gate FAILED:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log('✓ private-asset gate passed: no CAD source, private previews, private paths or source CAD hashes in dist/ (approved product models only)');
