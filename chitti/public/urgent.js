import { normalise } from './strings.js';

// Words that should bring up the help screen at once, without waiting for the
// AI or the internet. False alarms are fine; misses are not. The AI also flags
// emergencies, which covers other wordings and languages.
const URGENT = [
  /\b(chest|heart) (pain|hurts?|attack)\b|\bpain in my chest\b/,
  /\b(can'?t|cannot|can not|hard to|difficult to|trouble|struggling to) breath/,
  /\bi(('?ve| have)? (just )?fallen| fell)\b|\bcan'?t get up\b/,
  /\b(bleeding|unconscious|not breathing|seizure|choking|stroke|passed out|fainted|collapsed)\b/,
  /\b(overdose|too many (tablets|pills)|poison(ed)?)\b/,
  /\b(kill myself|suicid|want to die|end my life)/,
  /\b(emergency|ambulance)\b|^(please |chitti )*help( me)?( please)?[.! ]*$/,
  /நெஞ்சு ?வலி|மூச்சு ?(விட|திணற)|காப்பாத்து|காப்பாற்று|விழுந்துட்டேன்|விழுந்துவிட்டேன்|ஆம்புலன்ஸ்/,
  /सीने में दर्द|छाती में दर्द|सांस नहीं|साँस नहीं|बचाओ|गिर गया|गिर गई|एम्बुलेंस/,
  // Malayalam: chest pain, breathing trouble, falls, bleeding, unconscious, too many tablets, wanting to die, calls for help
  /നെഞ്ച[ുി്]?[^ ]* ?വേദന|ഹൃദയാഘാത|ശ്വാസം ?(മുട്ട|കിട്ട|എടുക്കാൻ|വിടാൻ|ഇല്ല)|ശ്വാസംമുട്ട|ശ്വാസതടസ്സ|ശ്വസിക്കാൻ/,
  /വീണു|(എഴുന്നേൽക്കാൻ|എഴുന്നേക്കാൻ|എണീക്കാൻ) ?(പറ്റ|കഴിയ|വയ്യ)/,
  /(രക്തം|ചോര) ?(വരുന്ന|ഒഴുക|പോകുന്ന|വാർ)|രക്തസ്രാവ|ബോധം ?(പോയ|കെട്ട|ഇല്ല)|ബോധമില്ല|അപസ്മാര|പക്ഷാഘാത/,
  /(മരുന്ന്|ഗുളിക) ?(കുറേ|ഒരുപാട്|കൂടുതൽ) ?കഴിച്ചു|വിഷം/,
  /മരിക്കണം|ചാകണം|ചത്താൽ മതി|മരിച്ചാൽ മതി|ആത്മഹത്യ|ജീവിക്കണ്ട/,
  /രക്ഷിക്ക|ആംബുലൻസ്|ആശുപത്രിയിൽ കൊണ്ടുപോ|^(എന്നെ |ഒന്ന് |ചിട്ടി )*(സഹായിക്ക[^ ]*|സഹായം വേണം|സഹായം)[.! ]*$/,
];

export function isUrgent(text) {
  const plain = normalise(text);
  return URGENT.some((pattern) => pattern.test(plain));
}
