// Shows Chitti's mood and memories, and lets the family remove a memory.

const $ = (id) => document.getElementById(id);

export function createMindScreen({ onMood }) {
  function render({ mood, memories }) {
    $('mood').textContent = mood.why ? `Feeling ${mood.emotion}: ${mood.why}` : `Feeling ${mood.emotion}.`;
    $('memories').replaceChildren(...memories.toReversed().map(({ text }) => {
      const row = document.createElement('li');
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Forget' });
      button.setAttribute('aria-label', `Forget: ${text}`);
      button.addEventListener('click', () => load({
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ forget: text }),
      }));
      row.append(text, button);
      return row;
    }));
    if (!memories.length) $('memories').append(Object.assign(document.createElement('li'), { textContent: 'No memories yet. They need the AI brain.' }));
  }

  async function load(options) {
    try {
      const response = await fetch('/api/mind', options);
      const mind = await response.json();
      if (!response.ok) throw new Error(mind.error);
      render(mind);
      return mind;
    } catch (error) {
      console.error(error);
      $('mood').textContent = "Can't read Chitti's mind right now. Is the server running?";
      return null;
    }
  }

  load().then((mind) => { if (mind) onMood(mind.mood.emotion); });
  return { refresh: () => load() };
}
