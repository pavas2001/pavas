// The medicine list, spoken reminders and the help screen.

const $ = (id) => document.getElementById(id);
const REPEAT_MS = 10 * 60_000;
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const clock = (value) => new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export function createCareScreen({ canInterrupt, announce, strings }) {
  let care = { person: '', medicines: [], contact: {}, emergency: '112', doses: [] };
  const askedAt = new Map(); // dose key -> when Chitti last spoke about it
  let asking = null;
  let audio = null;

  async function call(method, body) {
    const response = await fetch('/api/care', body
      ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : undefined);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    care = result;
    render();
  }

  async function mark(key, taken) {
    try {
      await call('POST', { key, taken });
      if (taken) announce(strings().noted, 'happy');
      else askedAt.set(key, Date.now()); // don't ask again straight after an undo
    } catch {
      announce(strings().notSaved, 'sad');
    }
  }

  function render() {
    const t = strings();
    $('doses').replaceChildren(...care.doses.map((dose) => {
      const taken = dose.status === 'taken';
      const row = el('li', { className: dose.status === 'due' || dose.status === 'missed' ? 'late' : '' },
        el('div', {}, `${clock(dose.at)}  ${dose.name}, ${dose.amount}`,
          el('small', { textContent: taken ? t.takenAt(clock(dose.taken)) : t[dose.status] })));
      if (dose.status !== 'upcoming') {
        const button = el('button', { type: 'button', textContent: taken ? t.undo : t.taken });
        button.setAttribute('aria-label', `${button.textContent}: ${dose.name}, ${clock(dose.at)}`);
        button.addEventListener('click', () => mark(dose.key, !taken));
        row.append(button);
      }
      return row;
    }));
    if (!care.doses.length) $('doses').append(el('li', { textContent: t.nothing }));

    if (asking && !care.doses.some((d) => d.key === asking && d.status === 'due')) asking = null;
    $('reminder').hidden = !asking;
  }

  function remind() {
    if (asking && Date.now() - askedAt.get(asking) < REPEAT_MS) return; // still on screen
    if (!canInterrupt() || $('editor').open || $('help-screen').open) return;
    const dose = care.doses.find((d) => d.status === 'due' && Date.now() - (askedAt.get(d.key) ?? 0) >= REPEAT_MS);
    if (!dose) return;
    asking = dose.key;
    askedAt.set(dose.key, Date.now());
    $('reminder-text').textContent = `${clock(dose.at)}: ${dose.name}, ${dose.amount}`;
    $('reminder').hidden = false;
    chime();
    announce((care.person && `${care.person}, `) + strings().remind(dose.name, dose.amount), 'happy', 'wave');
  }

  // A sound first, to get attention. It also works when there is no voice.
  function chime() {
    try {
      audio ??= new AudioContext();
      audio.resume();
      [659, 784, 659, 784].forEach((pitch, i) => {
        const start = audio.currentTime + i * 0.28;
        const tone = new OscillatorNode(audio, { frequency: pitch });
        const volume = new GainNode(audio, { gain: 0.3 });
        volume.gain.setValueAtTime(0.3, start);
        volume.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
        tone.connect(volume).connect(audio.destination);
        tone.start(start);
        tone.stop(start + 0.27);
      });
    } catch (error) {
      console.error(error); // a reminder on screen still beats none
    }
  }

  async function refresh() {
    try {
      await call('GET');
      remind();
    } catch (error) {
      console.error(error); // the server may be restarting; try again next time
    }
  }

  $('taken').addEventListener('click', () => mark(asking, true));
  $('later').addEventListener('click', () => {
    askedAt.set(asking, Date.now());
    asking = null;
    render();
  });

  // --- Editing ---
  const field = (label, name, value, placeholder) => {
    const input = el('input', { name, value, placeholder, required: true, maxLength: 80 });
    return el('label', {}, label, input);
  };
  function addRow({ id = '', name = '', amount = '', times = [] } = {}) {
    const remove = el('button', { type: 'button', textContent: 'Remove' });
    const row = el('div', { className: 'row' }, field('Medicine', 'name', name, ''),
      field('How much', 'amount', amount, '1 tablet after food'),
      field('Times (24-hour)', 'times', times.join(', '), '08:00, 20:00'), remove);
    row.dataset.id = id;
    remove.addEventListener('click', () => row.remove());
    $('rows').append(row);
    return row;
  }
  $('edit').addEventListener('click', () => {
    $('rows').replaceChildren();
    care.medicines.forEach(addRow);
    if (!care.medicines.length) addRow();
    $('person').value = care.person;
    $('contact-name').value = care.contact.name ?? '';
    $('contact-phone').value = care.contact.phone ?? '';
    $('emergency').value = care.emergency;
    $('care-error').textContent = '';
    $('editor').showModal();
  });
  $('add').addEventListener('click', () => addRow().querySelector('input').focus());
  $('cancel').addEventListener('click', () => $('editor').close());
  $('care-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const medicines = [...$('rows').children].map((row) => {
      const value = (name) => row.querySelector(`[name=${name}]`).value;
      const times = value('times').split(/[\s,]+/).filter(Boolean).map((t) => t.replace(/^(\d):/, '0$1:'));
      return { id: row.dataset.id, name: value('name'), amount: value('amount'), times };
    });
    try {
      await call('PUT', {
        person: $('person').value,
        medicines,
        contact: { name: $('contact-name').value, phone: $('contact-phone').value },
        emergency: $('emergency').value,
      });
      $('editor').close();
    } catch (error) {
      $('care-error').textContent = error instanceof TypeError ? "Not saved: I can't reach my server." : error.message;
    }
  });

  refresh();
  setInterval(refresh, 15_000);

  return {
    render,
    openHelp() {
      const link = (label, number) => el('a', { href: `tel:${number.replace(/[^\d+]/g, '')}`, textContent: `${label}: ${number}` });
      const { name, phone } = care.contact;
      $('numbers').replaceChildren(link(strings().emergency, care.emergency), ...(phone ? [link(name || strings().family, phone)] : []));
      if (!$('help-screen').open) $('help-screen').showModal();
    },
    helpMessage: () => strings().helpSay([...care.emergency].join(' ')),
  };
}
