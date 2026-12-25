// Small built-in replies, so Chitti works before an AI key is set up.

import { normalise } from '../public/strings.js';
import { languageOf } from '../public/voice.js';

const medicines = ({ doses }) => {
  if (!doses.length) return ['No medicines are entered for today. Someone can add them under Medicines.', 'neutral', 'none'];
  const waiting = doses.filter((d) => d.status === 'due');
  const missed = doses.filter((d) => d.status === 'missed');
  const next = doses.find((d) => d.status === 'upcoming');
  const names = (list) => list.map((d) => `${d.name}, ${d.amount}`).join(', and ');
  const parts = [];
  if (waiting.length) parts.push(`Due now and not marked as taken: ${names(waiting)}.`);
  if (missed.length) parts.push(`Not marked as taken earlier: ${names(missed)}. Please ask your doctor or pharmacist before taking a late dose.`);
  if (next) parts.push(`Next is ${next.name}, ${next.amount}, at ${next.time}.`);
  return [parts.join(' ') || 'Everything for today is marked as taken.', 'neutral', 'none'];
};

const medicinesMl = ({ doses }) => {
  if (!doses.length) return ['ഇന്ന് മരുന്നൊന്നും രേഖപ്പെടുത്തിയിട്ടില്ല.', 'neutral', 'none'];
  const names = (status) => doses.filter((d) => d.status === status).map((d) => `${d.name}, ${d.amount}`).join('; ');
  const next = doses.find((d) => d.status === 'upcoming');
  const parts = [];
  if (names('due')) parts.push(`ഇപ്പോൾ കഴിക്കാനുള്ളത്: ${names('due')}. കഴിച്ചതായി രേഖപ്പെടുത്തിയിട്ടില്ല.`);
  if (names('missed')) parts.push(`സമയം കഴിഞ്ഞത്: ${names('missed')}. വൈകി കഴിക്കുന്നതിനു മുമ്പ് ഡോക്ടറോടോ ഫാർമസിസ്റ്റിനോടോ ചോദിക്കൂ.`);
  if (next) parts.push(`അടുത്ത മരുന്ന് ${next.time}-ന്: ${next.name}, ${next.amount}.`);
  return [parts.join(' ') || 'ഇന്നത്തെ മരുന്നെല്ലാം കഴിച്ചതായി രേഖപ്പെടുത്തിയിട്ടുണ്ട്.', 'neutral', 'none'];
};

const RULES_ML = [
  [/മരുന്ന|ഗുളിക/, medicinesMl],
  [/പേര്|നീ ആരാ|ആരാണ്/, () => ['ഞാൻ ചിട്ടി. മരുന്നിന്റെ സമയം ഓർമ്മിപ്പിക്കാനും കൂട്ടിരിക്കാനും ഞാനുണ്ട്.', 'proud', 'bow']],
  [/നൃത്തം|ഡാൻസ്/, () => ['ശരി, ഇതാ എന്റെ നൃത്തം!', 'happy', 'dance']],
  [/നന്ദി/, () => ['സന്തോഷം!', 'happy', 'bow']],
  [/സമയം|മണി/, ({ now }) => [`ഇപ്പോൾ സമയം ${now.toLocaleTimeString('ml-IN', { hour: 'numeric', minute: '2-digit' })}.`, 'neutral', 'none']],
  [/തീയതി|തിയതി|ദിവസം|ഇന്ന് എന്ത/, ({ now }) => [`ഇന്ന് ${now.toLocaleDateString('ml-IN', { weekday: 'long', day: 'numeric', month: 'long' })}.`, 'neutral', 'none']],
  [/ഹലോ|ഹായ്|നമസ്കാരം|നമസ്തേ|സുഖമാണോ/, ({ person }) => [`നമസ്കാരം${person && `, ${person}`}! ഞാൻ ചിട്ടി. ഇന്ന് എങ്ങനെയുണ്ട്?`, 'happy', 'wave']],
];

const RULES = [
  [/\b(medicines?|tablets?|pills?|dose|medication)\b/, medicines],
  [/\b(who are you|your name|introduce)\b/, () => ["I'm Chitti, your home-care robot. I can remind you about medicines and keep you company.", 'proud', 'bow']],
  [/\b(dance)\b/, () => ['Clear the floor!', 'happy', 'dance']],
  [/\b(march|walk)\b/, () => ['Left, right, left, right!', 'proud', 'march']],
  [/\b(bow|thank you|thanks)\b/, () => ['At your service.', 'happy', 'bow']],
  [/\b(wave|bye|goodbye)\b/, () => ['See you soon!', 'happy', 'wave']],
  [/\b(celebrate|hooray|hurray)\b/, () => ['Hooray!', 'happy', 'celebrate']],
  [/\b(look around)\b/, () => ['Let me see what is here.', 'curious', 'look_around']],
  [/\b(time)\b/, ({ now }) => [`It's ${now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.`, 'neutral', 'none']],
  [/\b(date|day)\b/, ({ now }) => [`Today is ${now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}.`, 'neutral', 'none']],
  [/\b(hi|hello|hey|vanakkam|namaste)\b/, ({ person }) => [`Hello${person && `, ${person}`}! I'm Chitti. How are you today?`, 'happy', 'wave']],
];

export function offlineReply(text, { now = new Date(), doses = [], lang = 'en-IN', person = '' } = {}) {
  const lower = normalise(text);
  const malayalam = lang === 'ml-IN' || languageOf(text) === 'ml-IN';
  const rule = [...(malayalam ? RULES_ML : []), ...RULES].find(([pattern]) => pattern.test(lower));
  const [say, emotion, motion] = rule
    ? rule[1]({ now, doses, person })
    : malayalam ? ['എനിക്ക് ഇപ്പോൾ കുറച്ചു കാര്യങ്ങളേ അറിയൂ. മരുന്നിനെക്കുറിച്ചോ സമയമോ ചോദിക്കൂ.', 'curious', 'shrug']
    : ["My AI brain isn't connected yet, so I only know a few things. Try asking about your medicines or the time.", 'curious', 'shrug'];
  return { say, emotion, motion, urgent: false };
}
