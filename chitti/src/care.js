import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// After this long a dose counts as missed. Chitti then stops asking for it:
// taking a late dose close to the next one can be harmful.
export const MISSED_AFTER_MINUTES = 120;

export class CareError extends Error {}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function text(value, field, max, required = true) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (required && !clean) throw new CareError(`Enter ${field}.`);
  if (clean.length > max) throw new CareError(`Shorten ${field} to ${max} characters.`);
  return clean;
}

function phone(value, field, required) {
  const clean = text(value, field, 20, required);
  if (clean && !/^\+?[\d\s-]{3,20}$/.test(clean)) throw new CareError(`Check ${field}: use digits only.`);
  return clean;
}

/** Medicines, contacts and which doses were taken, kept in one local file. */
export function createCare(file) {
  let data = { person: '', medicines: [], contact: { name: '', phone: '' }, emergency: '112', taken: {} };
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    // Only a missing file means "new". Never overwrite one we failed to read.
    if (error.code !== 'ENOENT') throw new Error(`Can't read ${file}: ${error.message}`);
  }

  function save(next) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    data = next;
  }

  /** Today's doses, plus any from late last night that are still due. */
  function doses(now = new Date()) {
    const result = [];
    for (const back of [1, 0]) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      for (const { id, name, amount, times } of data.medicines) {
        for (const { time, since } of times) {
          const [h, m] = time.split(':').map(Number);
          const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
          const key = `${dayKey(day)}|${id}|${time}`;
          const taken = data.taken[key]?.at ?? null;
          if (!taken && at.getTime() + 60_000 <= since) continue; // before it was added
          const late = (now - at) / 60_000;
          const status = taken ? 'taken' : late < 0 ? 'upcoming' : late < MISSED_AFTER_MINUTES ? 'due' : 'missed';
          if (back && status !== 'due') continue;
          result.push({ key, name, amount, time, status, taken, at: at.getTime() });
        }
      }
    }
    return result.sort((a, b) => a.at - b.at);
  }

  return {
    doses,
    person: () => data.person ?? '',
    view: (now) => ({
      person: data.person ?? '',
      medicines: data.medicines.map(({ id, name, amount, times }) => ({ id, name, amount, times: times.map((t) => t.time) })),
      contact: data.contact,
      emergency: data.emergency,
      doses: doses(now),
    }),

    update(input, now = new Date()) {
      if (!Array.isArray(input.medicines) || input.medicines.length > 30) throw new CareError('Add up to 30 medicines.');
      const medicines = input.medicines.map((entry) => {
        const old = data.medicines.find((m) => m.id === entry?.id);
        const name = text(entry?.name, 'the medicine name', 80);
        const times = [...new Set(Array.isArray(entry.times) ? entry.times : [])].sort();
        if (!times.length || times.length > 8 || !times.every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) {
          throw new CareError(`Enter 1 to 8 times for ${name}, like 08:00, 20:00.`);
        }
        return {
          id: old?.id ?? randomUUID(),
          name,
          amount: text(entry.amount, `how much ${name} to take`, 80),
          times: times.map((time) => old?.times.find((t) => t.time === time) ?? { time, since: now.getTime() }),
        };
      });
      save({
        ...data,
        person: text(input.person, 'the name Chitti uses', 40, false),
        medicines,
        contact: {
          name: text(input.contact?.name, 'the contact name', 80, false),
          phone: phone(input.contact?.phone, 'the contact phone number', false),
        },
        emergency: phone(input.emergency, 'the emergency number', true),
      });
    },

    mark(key, taken, now = new Date()) {
      const dose = doses(now).find((d) => d.key === key);
      if (!dose || dose.status === 'upcoming') throw new CareError("That dose isn't due.");
      const next = { ...data.taken };
      if (taken) next[key] ??= { at: now.toISOString(), name: dose.name, amount: dose.amount };
      else delete next[key];
      save({ ...data, taken: next });
    },
  };
}

/** One line per dose, for the AI and the built-in replies. */
export const describeDoses = (doses) => doses
  .map((d) => `${d.time} ${d.name}, ${d.amount}: ${d.status === 'taken' ? 'marked as taken' : d.status === 'due' ? 'due now, not marked as taken' : d.status}`);
