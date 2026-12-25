import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** A small JSON file that is replaced in one step, so a crash can't half-write it. */
export function openStore(file, initial) {
  let data = initial;
  try {
    data = { ...initial, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch (error) {
    // Only a missing file means "new". Never overwrite one we failed to read.
    if (error.code !== 'ENOENT') throw new Error(`Can't read ${file}: ${error.message}`);
  }
  return {
    get data() { return data; },
    save(changes) {
      const next = { ...data, ...changes };
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
      data = next;
    },
  };
}
