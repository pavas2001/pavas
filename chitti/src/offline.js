// Small built-in replies, so Chitti works before an AI key is set up.

const RULES = [
  [/\b(who are you|your name|introduce)\b/, () => ["I'm Chitti, a robot in training. My body is on this screen for now, but I'm working on that.", 'proud', 'bow']],
  [/\b(dance)\b/, () => ['Clear the floor!', 'happy', 'dance']],
  [/\b(march|walk)\b/, () => ['Left, right, left, right!', 'proud', 'march']],
  [/\b(bow|thank you|thanks)\b/, () => ['At your service.', 'happy', 'bow']],
  [/\b(wave|bye|goodbye)\b/, () => ['See you soon!', 'happy', 'wave']],
  [/\b(celebrate|hooray|hurray)\b/, () => ['Hooray!', 'happy', 'celebrate']],
  [/\b(look around)\b/, () => ['Let me see what is here.', 'curious', 'look_around']],
  [/\b(time)\b/, (now) => [`It's ${now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.`, 'neutral', 'none']],
  [/\b(date|day)\b/, (now) => [`Today is ${now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}.`, 'neutral', 'none']],
  [/\b(hi|hello|hey|vanakkam|namaste)\b/, () => ["Hello! I'm Chitti. Ask me to wave, dance, bow or march.", 'happy', 'wave']],
];

export function offlineReply(text, now = new Date()) {
  const lower = text.toLowerCase();
  const rule = RULES.find(([pattern]) => pattern.test(lower));
  const [say, emotion, motion] = rule
    ? rule[1](now)
    : ["My AI brain isn't connected yet, so I only know a few things. Try asking me to dance, or ask the time.", 'curious', 'shrug'];
  return { say, emotion, motion };
}
