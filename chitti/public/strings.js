// Everything Chitti shows or says by itself, by language. Languages without an
// entry use English. The family's editing form stays in English.

const en = {
  talk: 'Talk', listening: 'Listening', thinking: 'Thinking', stop: 'Stop', send: 'Send', help: 'Get help',
  type: 'Or type to Chitti', medicines: 'Medicines', keepListening: 'Keep listening after each reply',
  you: 'You', start: 'Press Talk and say hello.',
  typeOnly: 'Type to me below. To talk by voice, open me in Chrome or Edge.',
  hello: "Hi, I'm Chitti. How does this voice sound?",
  taken: 'Taken', undo: 'Undo', later: 'Remind me in 10 minutes', nothing: 'Nothing due today.',
  upcoming: 'Later today', due: 'Due now', missed: 'Missed. Ask a doctor or pharmacist before taking it late',
  takenAt: (time) => `Taken at ${time}`,
  remind: (name, amount) => `It's time for your ${name}: ${amount}. Press Taken once you've had it.`,
  noted: "Thank you. I've noted that.",
  notSaved: "I couldn't save that. Please write it down so the dose isn't taken twice.",
  helpTitle: 'Call for help now',
  helpNote: "Chitti can't make the call. Use a phone, or shout for someone nearby.",
  emergency: 'Emergency', family: 'Family', okay: "I'm okay, close this",
  helpSay: (number) => `Call ${number} now. The number is on the screen. I can't call for you.`,
  refuse: "I can't help with that one. Ask me something else?",
  noServer: "I can't reach my server. Is it still running?",
  problem: (detail) => detail,
  micBlocked: 'I need permission to use the microphone. Allow it in the browser, then press Talk.',
  micMissing: "I can't find a microphone. You can type to me instead.",
  micNetwork: 'Speech recognition needs the internet. You can type to me instead.',
  micLanguage: "This browser can't listen in that language. You can type to me instead.",
  micOther: 'I could not hear that. Try again, or type to me.',
};

const ml = {
  talk: 'സംസാരിക്കൂ', listening: 'കേൾക്കുന്നു', thinking: 'ആലോചിക്കുന്നു', stop: 'നിർത്തൂ', send: 'അയയ്ക്കൂ', help: 'സഹായം വേണം',
  type: 'അല്ലെങ്കിൽ ഇവിടെ എഴുതൂ', medicines: 'മരുന്നുകൾ', keepListening: 'മറുപടിക്കു ശേഷം വീണ്ടും കേൾക്കുക',
  you: 'നിങ്ങൾ', start: '"സംസാരിക്കൂ" എന്ന ബട്ടൺ അമർത്തി ഹലോ പറയൂ.',
  typeOnly: 'താഴെ എഴുതൂ. ശബ്ദത്തിൽ സംസാരിക്കാൻ Chrome അല്ലെങ്കിൽ Edge ഉപയോഗിക്കൂ.',
  hello: 'നമസ്കാരം, ഞാൻ ചിട്ടി. ഈ ശബ്ദം എങ്ങനെയുണ്ട്?',
  taken: 'കഴിച്ചു', undo: 'തിരുത്തൂ', later: '10 മിനിറ്റ് കഴിഞ്ഞ് ഓർമ്മിപ്പിക്കൂ', nothing: 'ഇന്ന് മരുന്നൊന്നും ഇല്ല.',
  upcoming: 'പിന്നീട് കഴിക്കാനുള്ളത്', due: 'ഇപ്പോൾ കഴിക്കണം', missed: 'സമയം കഴിഞ്ഞു. വൈകി കഴിക്കുന്നതിനു മുമ്പ് ഡോക്ടറോടോ ഫാർമസിസ്റ്റിനോടോ ചോദിക്കൂ',
  takenAt: (time) => `കഴിച്ച സമയം: ${time}`,
  remind: (name, amount) => `മരുന്ന് കഴിക്കാൻ സമയമായി. ${name}, ${amount}. കഴിച്ചതിനു ശേഷം "കഴിച്ചു" എന്ന ബട്ടൺ അമർത്തൂ.`,
  noted: 'നന്ദി. ഞാൻ അത് കുറിച്ചുവച്ചു.',
  notSaved: 'അത് രേഖപ്പെടുത്താൻ കഴിഞ്ഞില്ല. മരുന്ന് രണ്ടു തവണ കഴിക്കാതിരിക്കാൻ ദയവായി ഒരു കടലാസിൽ എഴുതിവയ്ക്കൂ.',
  helpTitle: 'ഉടൻ ഫോൺ വിളിക്കൂ',
  helpNote: 'ചിട്ടിക്ക് ഫോൺ വിളിക്കാൻ കഴിയില്ല. ഒരു ഫോണിൽ നിന്ന് വിളിക്കൂ, അല്ലെങ്കിൽ അടുത്തുള്ള ആരെയെങ്കിലും ഉറക്കെ വിളിക്കൂ.',
  emergency: 'അടിയന്തര സഹായം', family: 'വീട്ടുകാർ', okay: 'എനിക്ക് കുഴപ്പമില്ല, ഇത് അടയ്ക്കൂ',
  helpSay: (number) => `ഉടൻ ${number} എന്ന നമ്പറിൽ വിളിക്കൂ. നമ്പർ സ്ക്രീനിലുണ്ട്. എനിക്ക് ഫോൺ വിളിക്കാൻ കഴിയില്ല.`,
  refuse: 'അതിൽ സഹായിക്കാൻ എനിക്ക് കഴിയില്ല. വേറെ എന്തെങ്കിലും ചോദിക്കൂ.',
  noServer: 'ഇപ്പോൾ പ്രവർത്തിക്കാൻ കഴിയുന്നില്ല. വീട്ടിലുള്ള ആരോടെങ്കിലും പറയൂ. (Chitti server is not running.)',
  problem: (detail) => `ഇപ്പോൾ മറുപടി പറയാൻ കഴിയുന്നില്ല. കുറച്ചു കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കൂ. (${detail})`,
  micBlocked: 'മൈക്രോഫോൺ ഉപയോഗിക്കാൻ അനുവാദം വേണം. (Allow the microphone in the browser.)',
  micMissing: 'മൈക്രോഫോൺ കണ്ടെത്താൻ കഴിഞ്ഞില്ല. താഴെ എഴുതാം.',
  micNetwork: 'കേൾക്കാൻ ഇന്റർനെറ്റ് വേണം. താഴെ എഴുതാം.',
  micLanguage: 'ഈ ബ്രൗസറിന് മലയാളം കേൾക്കാൻ കഴിയില്ല. (Try Chrome.)',
  micOther: 'കേട്ടില്ല. ഒന്നുകൂടി പറയാമോ?',
};

export const STRINGS = { 'en-IN': en, 'ml-IN': ml };
export const LANGUAGES = {
  'en-IN': 'English', 'ml-IN': 'Malayalam', 'ta-IN': 'Tamil', 'hi-IN': 'Hindi', 'te-IN': 'Telugu', 'kn-IN': 'Kannada',
};
export const stringsFor = (lang) => STRINGS[lang] ?? en;

/** Keyboards and speech engines write Malayalam final consonants two ways; use one. */
export const normalise = (text) => text.toLowerCase().replace(/[’‘]/g, "'")
  .replace(/([ണനരലള])\u0D4D\u200D/g, (_, c) => ({ ണ: 'ൺ', ന: 'ൻ', ര: 'ർ', ല: 'ൽ', ള: 'ൾ' })[c])
  .replace(/[\u200B-\u200D]/g, '').trim();
