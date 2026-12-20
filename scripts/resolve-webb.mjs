// Prepare the Webb gallery: src/missions/webb/observations.json. For each curated
// picture: its sky registration (esawebb.org), when it was taken (MAST) and where
// Webb was at that moment (JPL Horizons). The same lookups as api/webb.js.
//   node scripts/resolve-webb.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pool, readPage, readRegistration } from '../api/_esaPage.js';
import { findExposure, withPositions } from '../api/_webb.js';

const at = (p) => new URL(`../${p}`, import.meta.url);
// targets.js also imports the generated JSON, which plain Node can't load: read the list only
const source = readFileSync(at('src/missions/webb/targets.js'), 'utf8');
const CURATED = new Function(`return ${/CURATED = (\[[\s\S]*?\n\]);/.exec(source)[1]}`)();

const found = (
  await pool(CURATED, 4, async (t) => {
    try {
      const exposure = await findExposure(await readPage('webb', t.esaId), t.programme);
      console.log(`${t.id.padEnd(13)} ${exposure ? `${exposure.obs.obs_id}${exposure.sure ? '' : ' (several programmes fit)'}` : 'NO MATCHING OBSERVATION'}`);
      return exposure && { t, exposure, reg: await readRegistration('webb', t.esaId) };
    } catch (err) {
      console.log(`${t.id.padEnd(13)} FAILED: ${err.message}`);
      return null;
    }
  })
).filter(Boolean);

const resolved = await withPositions(found.map((f) => f.exposure));
const pictures = Object.fromEntries(
  found.map(({ t, reg }, i) => {
    const { ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, credit } = reg;
    return [t.id, { ra, dec, refX, refY, arcsecPerPx, rotationDeg, width, height, credit, ...resolved[i] }];
  }),
);
writeFileSync(
  at('src/missions/webb/observations.json'),
  JSON.stringify({ generated: new Date().toISOString(), source: 'esawebb.org (registration), MAST (observation records), JPL Horizons (position)', pictures }, null, 1) + '\n',
);
console.log(`wrote ${found.length} of ${CURATED.length}`);
