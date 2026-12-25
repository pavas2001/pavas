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
];

export function isUrgent(text) {
  const plain = text.toLowerCase().replace(/[’‘]/g, "'").trim();
  return URGENT.some((pattern) => pattern.test(plain));
}
