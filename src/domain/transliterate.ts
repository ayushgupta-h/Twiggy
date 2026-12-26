const DEVANAGARI_RE = /[\u0900-\u097F]/;

const WORD_MAP: Record<string, string> = {
  // Common spoken fillers & pronouns
  "अच्छा": "achha",
  "अच्छे": "achhe",
  "अभी": "abhi",
  "ना": "na",
  "मैं": "main",
  "मै": "main",
  "में": "mein",
  "मे": "mein",
  "हूं": "hoon",
  "हूँ": "hoon",
  "है": "hai",
  "हैं": "hain",
  "हो": "ho",
  "तुम्हारा": "tumhara",
  "तुम्हारी": "tumhari",
  "तुम्हारे": "tumhare",
  "मेरा": "mera",
  "मेरी": "meri",
  "मेरे": "mere",
  "मुझे": "mujhe",
  "मुझको": "mujhko",
  "हमको": "humko",
  "हमें": "humein",
  "आपका": "aapka",
  "आपकी": "aapki",
  "आपको": "aapko",
  "और": "aur",
  "या": "ya",
  "भी": "bhi",
  "तो": "to",
  "से": "se",
  "को": "ko",
  "का": "ka",
  "की": "ki",
  "के": "ke",
  "पर": "par",
  "यह": "yeh",
  "ये": "ye",
  "वह": "woh",
  "वो": "wo",
  "क्या": "kya",
  "कब": "kab",
  "कहा": "kahan",
  "कहाँ": "kahan",
  "कौन": "kaun",
  "कौनसा": "kaunsa",
  "क्यों": "kyun",
  "कुछ": "kuch",
  "सा": "sa",
  "सी": "si",
  "मन": "mann",
  "मूड": "mood",
  "रहा": "raha",
  "रही": "rahi",
  "रहे": "rahe",
  "भाई": "bhai",
  "यार": "yaar",
  "जी": "ji",
  "प्लीज": "please",
  "प्लीज़": "please",
  "थैंक्स": "thanks",
  "शुक्रिया": "shukriya",
  "नहीं": "nahi",
  "नही": "nahi",
  "मत": "mat",
  "बहुत": "bahut",
  "थोड़ा": "thoda",
  "ज्यादा": "zyada",
  "ज़्यादा": "zyada",
  "अंदर": "andar",
  "तक": "tak",
  "पास": "paas",
  "साथ": "saath",
  "सब": "sab",
  "ठीक": "theek",
  "हाँ": "haan",
  "हां": "haan",
  "पक्का": "pakka",

  // Wake word & greetings
  "हे": "hey",
  "हाय": "hi",
  "हेलो": "hello",
  "हैलो": "hello",
  "ओके": "ok",
  "सुनो": "suno",
  "सुनिए": "suniye",
  "दोनों": "dono",
  "अरे": "arre",
  "सेकंड": "second",
  "ट्विगी": "Twiggy",
  "त्विगी": "Twiggy",
  "स्विगी": "Twiggy",
  "टिगी": "Twiggy",
  "जीनी": "Genie",

  // Cities
  "बेंगलुरु": "Bengaluru",
  "बैंगलोर": "Bengaluru",
  "बंगलौर": "Bengaluru",
  "बेंगलोर": "Bengaluru",
  "मुंबई": "Mumbai",
  "बम्बई": "Mumbai",
  "बॉम्बे": "Mumbai",
  "दिल्ली": "Delhi",
  "नई": "New",
  "हैदराबाद": "Hyderabad",
  "पुणे": "Pune",
  "पूना": "Pune",
  "चेन्नई": "Chennai",
  "मद्रास": "Chennai",

  // Actions, location & budget
  "लोकेशन": "location",
  "स्थान": "location",
  "शहर": "city",
  "सिटी": "city",
  "एड्रेस": "address",
  "चेंज": "change",
  "बदलो": "badlo",
  "बदल": "badal",
  "करो": "karo",
  "कर": "kar",
  "करना": "karna",
  "करने": "karne",
  "दो": "do",
  "दे": "de",
  "देना": "dena",
  "दिखाओ": "dikhao",
  "दिखा": "dikha",
  "बताओ": "batao",
  "बनाओ": "banao",
  "बना": "bana",
  "लाओ": "lao",
  "मंगवा": "mangwa",
  "मंगवाना": "mangwana",
  "मंगाओ": "mangao",
  "चाहिए": "chahiye",
  "खानी": "khani",
  "खाना": "khana",
  "खाने": "khane",
  "बजट": "budget",
  "रुपए": "rupees",
  "रुपये": "rupees",
  "रुपया": "rupee",
  "मेक": "make",
  "इट": "it",
  "प्राइस": "price",
  "सस्ता": "sasta",
  "महंगा": "mehenga",
  "ऐड": "add",
  "एड": "add",
  "कार्ट": "cart",
  "डाल": "daal",
  "डालना": "daalna",
  "डालो": "daalo",
  "हटा": "hata",
  "निकाल": "nikal",
  "रिमूव": "remove",
  "ऑर्डर": "order",
  "चेकआउट": "checkout",
  "प्रिव्यू": "preview",
  "प्रीव्यू": "preview",
  "बिल": "bill",
  "कन्फर्म": "confirm",
  "कंफर्म": "confirm",
  "कैंसल": "cancel",
  "ट्रैक": "track",
  "स्टेटस": "status",
  "रिऑर्डर": "reorder",
  "बंद": "band",
  "वॉइस": "voice",
  "रुको": "ruko",
  "चुप": "chup",
  "स्टॉप": "stop",
  "मेन्यू": "menu",
  "रेस्टोरेंट": "restaurant",
  "किचन": "kitchen",
  "सर्च": "search",
  "फिल्टर": "filter",
  "मिनट": "minute",
  "मिनट्स": "minutes",
  "जल्दी": "jaldi",
  "कॉम्बो": "combo",
  "डिश": "dish",

  // Ordinals & numbers
  "पहला": "pehla",
  "पहले": "pehle",
  "पहली": "pehli",
  "दूसरा": "dusra",
  "दूसरे": "dusre",
  "दूसरी": "dusri",
  "तीसरा": "teesra",
  "तीसरे": "teesre",
  "तीसरी": "teesri",
  "चौथा": "chautha",
  "पांचवा": "paanchwa",
  "पाँचवा": "paanchwa",
  "वाला": "wala",
  "वाली": "wali",
  "वाले": "wale",
  "नंबर": "number",
  "एक": "ek",
  "तीन": "teen",
  "चार": "char",
  "पांच": "paanch",
  "पाँच": "paanch",
  "छह": "chhe",
  "सात": "saat",
  "आठ": "aath",
  "नौ": "nau",
  "दस": "das",
  "प्लेट": "plate",

  // Diet, spice, allergens & food words
  "बिना": "bina",
  "प्याज": "pyaaz",
  "प्याज़": "pyaaz",
  "लहसुन": "lehsun",
  "लसुन": "lehsun",
  "जैन": "jain",
  "वेज": "veg",
  "नॉनवेज": "nonveg",
  "शुद्ध": "shudh",
  "शाकाहारी": "shakahari",
  "अंडा": "anda",
  "अंडे": "ande",
  "चलेगा": "chalega",
  "मूंगफली": "moongfali",
  "मूँगफली": "moongfali",
  "दूध": "doodh",
  "दही": "dahi",
  "मलाई": "malai",
  "घी": "ghee",
  "मक्खन": "makhan",
  "बटर": "butter",
  "पनीर": "paneer",
  "काजू": "kaju",
  "बादाम": "badam",
  "पिस्ता": "pista",
  "झींगा": "jhinga",
  "मैदा": "maida",
  "तिल": "til",
  "एलर्जी": "allergy",
  "तीखा": "teekha",
  "चटपटा": "chatpata",
  "स्पाइसी": "spicy",
  "मसालेदार": "masaledar",
  "कम": "kam",
  "फीका": "feeka",
  "हल्का": "halka",
  "मीठा": "meetha",
  "बिरयानी": "biryani",
  "दम": "dum",
  "डोसा": "dosa",
  "इडली": "idli",
  "सांभर": "sambar",
  "मसाला": "masala",
  "चाट": "chaat",
  "नूडल्स": "noodles",
  "हक्का": "hakka",
  "मंचूरियन": "manchurian",
  "टिक्का": "tikka",
  "चिल्ली": "chilli",
  "चिली": "chilli",
  "थाली": "thali",
  "पुलाव": "pulao",
  "रोटी": "roti",
  "नान": "naan",
  "पराठा": "paratha",
  "दाल": "dal",
  "करी": "curry",
  "राइस": "rice",
  "सलाद": "salad",
  "सूप": "soup",
  "मोमोज": "momos",
  "मोमोस": "momos",
  "बर्गर": "burger",
  "पिज्जा": "pizza",
  "पिज़्ज़ा": "pizza",
  "रैप": "wrap",
  "कुल्फी": "kulfi",
  "रसमलाई": "rasmalai",
  "कस्टर्ड": "custard",
  "समोसा": "samosa",
  "चाय": "chai",
  "कॉफी": "coffee",
  "लस्सी": "lassi",
};

const INDEP_VOWELS: Record<string, string> = {
  "अ": "a",
  "आ": "aa",
  "इ": "i",
  "ई": "ee",
  "उ": "u",
  "ऊ": "oo",
  "ऋ": "ri",
  "ए": "e",
  "ऐ": "ai",
  "ओ": "o",
  "औ": "au",
  "ऑ": "o",
  "ऍ": "e",
};

const MATRAS: Record<string, string> = {
  "ा": "a",
  "ि": "i",
  "ी": "i",
  "ु": "u",
  "ू": "u",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
  "ॅ": "e",
};

const CONSONANTS: Record<string, string> = {
  "क": "k",
  "ख": "kh",
  "ग": "g",
  "घ": "gh",
  "ङ": "n",
  "च": "ch",
  "छ": "chh",
  "ज": "j",
  "झ": "jh",
  "ञ": "n",
  "ट": "t",
  "ठ": "th",
  "ड": "d",
  "ढ": "dh",
  "ण": "n",
  "त": "t",
  "थ": "th",
  "द": "d",
  "ध": "dh",
  "न": "n",
  "प": "p",
  "फ": "ph",
  "ब": "b",
  "भ": "bh",
  "म": "m",
  "य": "y",
  "र": "r",
  "ल": "l",
  "ळ": "l",
  "व": "v",
  "श": "sh",
  "ष": "sh",
  "स": "s",
  "ह": "h",
  "क़": "q",
  "ख़": "kh",
  "ग़": "gh",
  "ज़": "z",
  "ड़": "r",
  "ढ़": "rh",
  "फ़": "f",
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

function phoneticTransliterateWord(word: string): string {
  const chars = Array.from(word);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    if (DEVANAGARI_DIGITS[ch] !== undefined) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }
    if (ch === "़") continue; // nukta handled via fallback
    if (ch === "ं" || ch === "ँ") {
      out += "n";
      continue;
    }
    if (ch === "ः") {
      out += "h";
      continue;
    }
    if (ch === "्") continue;
    if (INDEP_VOWELS[ch] !== undefined) {
      out += INDEP_VOWELS[ch];
      continue;
    }
    if (MATRAS[ch] !== undefined) {
      out += MATRAS[ch];
      continue;
    }
    const base = CONSONANTS[ch];
    if (base !== undefined) {
      let nextIdx = i + 1;
      if (chars[nextIdx] === "़") {
        const nuktaPair = CONSONANTS[ch + "़"];
        out += nuktaPair ?? base;
        nextIdx += 1;
        i += 1;
      } else {
        out += base;
      }
      const next = chars[nextIdx];
      if (next === "्") {
        i = nextIdx;
      } else if (next && MATRAS[next] !== undefined) {
        out += MATRAS[next];
        i = nextIdx;
      } else if (nextIdx < chars.length) {
        out += "a";
      }
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Converts Devanagari Hindi (including English loanwords written in Devanagari)
 * into clean, natural Romanized Hinglish letters so the UI always reads in
 * English script (e.g. "Achha abhi na main Bengaluru mein hoon...").
 */
export function transliterateDevanagariToRoman(input: string): string {
  if (!input || !DEVANAGARI_RE.test(input)) return input;

  const normalized = input
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d)
    .replace(/।/g, ".")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");

  const tokens = normalized.split(/(\s+|[,.!?;:()\[\]{}"'“”‘’]+)/);
  const converted = tokens.map((tok) => {
    if (!tok || !DEVANAGARI_RE.test(tok)) return tok;
    const mapped = WORD_MAP[tok];
    if (mapped) return mapped;
    return phoneticTransliterateWord(tok);
  });

  const joined = converted.join("").replace(/\s+/g, " ").trim();
  if (!joined) return "";
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

const WAKE_WORD_RE =
  /\b(?:hey|hi|hello|ok|okay|hew|aye|oy|oye)\s+(?:twiggy|twigi|twiggie|twigy|triggy|swiggy|tigi)\b/i;

const BARGE_IN_RE =
  /\b(?:(?:arre|arey|bhai|yaar|hey|hello)\s+)?(?:suno(?:\s+na)?|suniye|listen(?:\s+to\s+me)?|excuse\s+me|ek\s+minute|ek\s+second|hold\s+on|wait(?:\s+a\s+second)?|ruko(?:\s+na)?|stop\s+talking)\b/i;

const AUTOCORRECT_RULES: Array<[RegExp, string]> = [
  // Wake word & barge-in
  [
    /\b(?:hey|hi|hello|ok|okay|hew|aye|oy|oye)\s+(?:twiggy|twigi|twiggie|twigy|triggy|swiggy|tigi)\b/gi,
    "Hey Twiggy",
  ],
  [/\bsunno\b/gi, "suno"],

  // Cities
  [/\b(?:bangaluru|banglore|bengalore|bengluru|benglore)\b/gi, "Bengaluru"],
  [/\b(?:hyderbad|hydrabad|haiderabad)\b/gi, "Hyderabad"],
  [/\b(?:mumbay|bombay)\b/gi, "Mumbai"],
  [/\b(?:dilli|dehli)\b/gi, "Delhi"],
  [/\b(?:poona|puna)\b/gi, "Pune"],
  [/\b(?:chenai|madras)\b/gi, "Chennai"],

  // Dishes & ingredients
  [/\b(?:panner|panir|panier)\b/gi, "paneer"],
  [/\b(?:biriyani|briyani|birani|beryani|biryaani)\b/gi, "biryani"],
  [/\b(?:dossa|dosha)\b/gi, "dosa"],
  [/\b(?:idlee|idly)\b/gi, "idli"],
  [/\b(?:sambhar|saambar)\b/gi, "sambar"],
  [/\b(?:massala|masla)\b/gi, "masala"],
  [/\b(?:noodels|nudels|noodls)\b/gi, "noodles"],
  [/\b(?:manchuriyan|manchurin)\b/gi, "manchurian"],
  [/\b(?:chily|chilly)\b/gi, "chilli"],
  [/\btikkaa\b/gi, "tikka"],
  [/\b(?:parota|parata)\b/gi, "paratha"],
  [/\b(?:pulav|puloa)\b/gi, "pulao"],
  [/\b(?:momoes|momoos)\b/gi, "momos"],
  [/\b(?:piza|pizaa)\b/gi, "pizza"],
  [/\bburgar\b/gi, "burger"],
  [/\b(?:pyaz|piyaz|piyaaz)\b/gi, "pyaaz"],
  [/\b(?:lahsun|lasun|lasan)\b/gi, "lehsun"],
  [/\b(?:mungfali|mungphali|moongphali)\b/gi, "moongfali"],
  [/\bshakaharee\b/gi, "shakahari"],

  // Voice ordering phrases & numbers
  [/\badd\s+(?:to\s+(?:card|car|kat)|two\s+cart)\b/gi, "add to cart"],
  [/\b(?:card\s+mein|card\s+main|cart\s+main)\b/gi, "cart mein"],
  [/\b(?:locashan|lokeshan|locasion)\b/gi, "location"],
  [/\b(?:bujet|budjet|bajet)\b/gi, "budget"],
  [/\b(?:rupes|rupis|rupaiye)\b/gi, "rupees"],
  [/\b(?:spici|spisy|spycy)\b/gi, "spicy"],
  [/\b(?:tikha|teeka)\b/gi, "teekha"],
  [/\bchatpatta\b/gi, "chatpata"],
  [/\b(?:pahla|pehala)\b/gi, "pehla"],
  [/\b(?:doosra|dusara)\b/gi, "dusra"],
  [/\b(?:tisra|teesara)\b/gi, "teesra"],
  [/\bchotha\b/gi, "chautha"],
  [/\b(?:panchwa|panchva)\b/gi, "paanchwa"],
  [/\bnumber\s+won\b/gi, "number 1"],
  [/\bnumber\s+(?:to|too)\b/gi, "number 2"],
  [/\bnumber\s+(?:tree|free)\b/gi, "number 3"],
  [/\bnumber\s+for\b/gi, "number 4"],
  [/\bnumber\s+hive\b/gi, "number 5"],
  [/\b(?:odder|ordar|ordr)\b/gi, "order"],
  [/\b(?:conferm|confurm|kanfarm|conform)\b/gi, "confirm"],
  [/\bchekout\b/gi, "checkout"],
  [/\b(?:privew|prevew)\b/gi, "preview"],
  [/\b(?:chanj|chenge)\b/gi, "change"],
];

const STUTTER_RE =
  /\b(add|biryani|paneer|karo|order|cart|number|suno|listen)\s+\1\b/gi;

/**
 * Autocorrects common STT and Hinglish spelling errors in voice transcripts
 * (cities, dishes, ordinals, budget, cart, and wake-word phrases).
 */
export function autocorrectHinglishTranscript(input: string): string {
  if (!input || !input.trim()) return input;
  const startedUpper = /^[A-Z]/.test(input.trim());
  let out = input;
  for (const [pattern, replacement] of AUTOCORRECT_RULES) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(STUTTER_RE, "$1");
  out = out.replace(/\s+/g, " ").trim();
  if (!out) return "";
  if (startedUpper) {
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  return out;
}

/**
 * Full voice transcript normalizer: transliterates Devanagari Hindi to clean
 * Romanized Hinglish and applies STT/Hinglish autocorrection.
 */
export function normalizeVoiceTranscript(input: string): string {
  if (!input) return input;
  const hadDevanagari = DEVANAGARI_RE.test(input);
  const roman = transliterateDevanagariToRoman(input);
  const corrected = autocorrectHinglishTranscript(roman);
  if (!corrected) return "";
  if (hadDevanagari) {
    return corrected.charAt(0).toUpperCase() + corrected.slice(1);
  }
  return corrected;
}

/**
 * Detects hands-free wake-word phrases like "Hey Twiggy", "Hew Twiggy",
 * "हे ट्विगी", or one-breath commands like "Hey Twiggy paneer biryani dikhao".
 */
export function detectWakeWord(rawText: string): {
  matched: boolean;
  remainder: string;
} {
  if (!rawText || !rawText.trim()) {
    return { matched: false, remainder: "" };
  }
  const roman = normalizeVoiceTranscript(rawText);
  const match = WAKE_WORD_RE.exec(roman);
  if (!match) {
    return { matched: false, remainder: "" };
  }
  const afterWake = roman
    .slice(match.index + match[0].length)
    .replace(/^[\s,.:;!?-]+/, "")
    .trim();
  return { matched: true, remainder: afterWake };
}

/**
 * Detects verbal barge-in / interrupt phrases while Genie is speaking
 * (e.g., "Suno", "Suno na", "Listen", "Excuse me", "Ek minute", "सुनो",
 * or "Hey Twiggy") and extracts any trailing command.
 */
export function detectBargeIn(rawText: string): {
  matched: boolean;
  remainder: string;
} {
  if (!rawText || !rawText.trim()) {
    return { matched: false, remainder: "" };
  }
  const wake = detectWakeWord(rawText);
  if (wake.matched) return wake;

  const roman = normalizeVoiceTranscript(rawText);
  const match = BARGE_IN_RE.exec(roman);
  if (!match) {
    return { matched: false, remainder: "" };
  }
  const after = roman
    .slice(match.index + match[0].length)
    .replace(/^[\s,.:;!?-]+/, "")
    .trim();
  return { matched: true, remainder: after };
}
