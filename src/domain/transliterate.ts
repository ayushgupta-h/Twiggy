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
  "सुन": "suno",
  "सूने": "suno",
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
  "आर्डर": "order",
  "प्लेस": "place",
  "आउट": "out",
  "चेकआउट": "checkout",
  "अमेरिकन": "American",
  "इटैलियन": "Italian",
  "मैक्सिकन": "Mexican",
  "थाई": "Thai",
  "टैंगी": "tangy",
  "टेंगी": "tangy",
  "खट्टा": "khatta",
  "खट्टी": "khatti",
  "कार्ड": "cart",
  "केंसल": "cancel",
  "केंसिल": "cancel",
  "कैंसिल": "cancel",
  "रद्द": "cancel",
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

  // Common English words & phrases transcribed in Devanagari by Chrome hi-IN
  "वॉन्ट": "want",
  "वांट": "want",
  "वोंट": "want",
  "वान्ट": "want",
  "वॉन्टेड": "wanted",
  "वांटेड": "wanted",
  "ईट": "eat",
  "टू": "to",
  "टु": "to",
  "वुड": "would",
  "कुड": "could",
  "शुड": "should",
  "कैन": "can",
  "विल": "will",
  "डू": "do",
  "डोंट": "don't",
  "लाइक": "like",
  "लव": "love",
  "नीड": "need",
  "हैव": "have",
  "गेट": "get",
  "गिव": "give",
  "शो": "show",
  "फाइंड": "find",
  "बाय": "buy",
  "पुट": "put",
  "टेक": "take",
  "चेक": "check",
  "टेल": "tell",
  "स्टार्ट": "start",
  "गो": "go",
  "दिस": "this",
  "दैट": "that",
  "दीज़": "these",
  "दीज": "these",
  "दोज़": "those",
  "दोज": "those",
  "देम": "them",
  "द": "the",
  "एंड": "and",
  "ऑर": "or",
  "ऑफ": "of",
  "ऑफ़": "of",
  "फॉर": "for",
  "फ़ॉर": "for",
  "फ्रॉम": "from",
  "फ़्रॉम": "from",
  "इन": "in",
  "ऑन": "on",
  "एट": "at",
  "विद": "with",
  "विदाउट": "without",
  "अंडर": "under",
  "बिलो": "below",
  "नियर": "near",
  "ओनली": "only",
  "ऑल्सो": "also",
  "जस्ट": "just",
  "नाउ": "now",
  "टुडे": "today",
  "थैंक": "thank",
  "यस": "yes",
  "नो": "no",
  "सॉरी": "sorry",
  "मी": "me",
  "माय": "my",
  "माई": "my",
  "यू": "you",
  "योर": "your",
  "वी": "we",
  "इज़": "is",
  "इज": "is",
  "आर": "are",
  "वॉज़": "was",
  "वाज़": "was",
  "वाज": "was",
  "बी": "be",
  "इनटू": "into",
  "समथिंग": "something",
  "सम": "some",
  "एनीथिंग": "anything",
  "एवरीथिंग": "everything",
  "ऑल": "all",
  "बोथ": "both",
  "मोर": "more",
  "लेस": "less",
  "बेस्ट": "best",
  "गुड": "good",
  "नाइस": "nice",
  "हॉट": "hot",
  "कोल्ड": "cold",
  "माइल्ड": "mild",
  "स्वीट": "sweet",
  "चीप": "cheap",
  "चीपर": "cheaper",
  "फास्ट": "fast",
  "फ़ास्ट": "fast",
  "क्विक": "quick",
  "ओपन": "open",
  "क्लोज़": "close",
  "क्लोज्ड": "closed",
  "टॉप": "top",
  "फर्स्ट": "first",
  "फ़र्स्ट": "first",
  "थर्ड": "third",
  "फोर्थ": "fourth",
  "फिफ्थ": "fifth",
  "लास्ट": "last",
  "नेक्स्ट": "next",
  "अगेन": "again",
  "वन": "one",
  "थ्री": "three",
  "फोर": "four",
  "फ़ोर": "four",
  "फाइव": "five",
  "फ़ाइव": "five",
  "डिशेज़": "dishes",
  "डिशेस": "dishes",
  "डिशेज": "dishes",
  "आइटम": "item",
  "आइटम्स": "items",
  "ऑप्शन": "option",
  "ऑप्शंस": "options",
  "लिस्ट": "list",
  "फूड": "food",
  "फ़ूड": "food",
  "मील": "meal",
  "लंच": "lunch",
  "डिनर": "dinner",
  "ब्रेकफास्ट": "breakfast",
  "स्नैक": "snack",
  "स्नैक्स": "snacks",
  "डेजर्ट": "dessert",
  "डेज़र्ट": "dessert",
  "ड्रिंक": "drink",
  "हंग्री": "hungry",
  "क्रेविंग": "craving",
  "व्हाट": "what",
  "वॉट": "what",
  "व्हेयर": "where",
  "वेयर": "where",
  "विच": "which",
  "व्हिच": "which",
  "हाउ": "how",
  "मच": "much",
  "लिसन": "listen",
  "लीसन": "listen",
  "लिसें": "listen",
  "एक्सक्यूज़": "excuse",
  "होल्ड": "hold",
  "वेट": "wait",
  "स्वैप": "swap",
  "रिप्लेस": "replace",
  "डिलीट": "delete",
  "क्लियर": "clear",
  "व्यू": "view",
  "टोटल": "total",
  "टाइम": "time",
  "डिलीवरी": "delivery",

  // Indian dishes, sweets & cuisines
  "गुलाब": "gulab",
  "जामुन": "jamun",
  "जलेबी": "jalebi",
  "हलवा": "halwa",
  "खीर": "kheer",
  "लड्डू": "laddu",
  "बर्फी": "barfi",
  "चिक्की": "chikki",
  "फ्रूट": "fruit",
  "फ़्रूट": "fruit",
  "चिकन": "chicken",
  "मटन": "mutton",
  "फिश": "fish",
  "प्रॉन": "prawn",
  "प्रॉन्स": "prawns",
  "एग": "egg",
  "मशरूम": "mushroom",
  "पालक": "palak",
  "छोले": "chole",
  "भटूरे": "bhature",
  "राजमा": "rajma",
  "मखनी": "makhani",
  "कढ़ाई": "kadai",
  "शाही": "shahi",
  "तंदूरी": "tandoori",
  "कबाब": "kabab",
  "वड़ा": "vada",
  "वडा": "vada",
  "उत्तपम": "uttapam",
  "उपमा": "upma",
  "पोहा": "poha",
  "पाव": "pav",
  "भाजी": "bhaji",
  "पास्ता": "pasta",
  "सैंडविच": "sandwich",
  "ब्राउनी": "brownie",
  "आइसक्रीम": "ice cream",
  "मैसूर": "Mysore",
  "हैदराबादी": "Hyderabadi",
  "साउथ": "South",
  "नॉर्थ": "North",
  "इंडियन": "Indian",
  "चाइनीज़": "Chinese",
  "स्पेशल": "Special",
  "रेगुलर": "Regular",
  "लार्ज": "Large",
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

const DEVANAGARI_PHRASE_PRE_MAP: Array<[RegExp, string]> = [
  [/(?:आई|आय|आए|आइ)\s+(?:वॉन्ट|वांट|वोंट|वान्ट)\s+(?:टू|टु)\s+ईट/g, "I want to eat"],
  [/(?:आई|आय|आए|आइ)\s+(?:वॉन्टेड|वांटेड)\s+(?:टू|टु)\s+ईट/g, "I wanted to eat"],
  [/(?:आई|आय|आए|आइ)\s+(?:वॉन्ट|वांट|वोंट|वान्ट)\s+(?:टू|टु)/g, "I want to"],
  [/(?:आई|आय|आए|आइ)\s+(?:वॉन्टेड|वांटेड)\s+(?:टू|टु)/g, "I wanted to"],
  [/(?:आई|आय|आए|आइ)\s+वुड\s+लाइक\s+(?:टू|टु)/g, "I would like to"],
  [/(?:आई|आय|आए|आइ)\s+एम/g, "I am"],
  [/ऐड\s+ऑल\s+(?:दीज़|दीज)\s+(?:डिशेज़|डिशेस|डिशेज)\s+(?:टू|टु)\s+कार्ट/g, "add all these dishes to cart"],
  [/ऐड\s+(?:दीज़|दीज)\s+(?:टू|टु|2)\s+(?:डिशेज़|डिशेस|डिशेज)\s+(?:टू|टु)\s+कार्ट/g, "add these 2 dishes to cart"],
  [/ऐड\s+(?:टू|टु)\s+कार्ट/g, "add to cart"],
  [/चेक\s+आउट/g, "checkout"],
  [/(?:प्लेस|प्रेस)\s+कर\s+दो/g, "place kar do"],
  [/(?:प्लेस|प्रेस)\s+(?:द\s+|माय\s+)?(?:ऑर्डर|आर्डर)/g, "place order"],
  [/गुलाब\s+जामुन/g, "gulab jamun"],
];

/**
 * Picks the best SpeechRecognition alternative: preserves native Latin/English
 * when Chrome returns an English alternative alongside a Devanagari hi-IN guess,
 * without picking truncated fragments over a full Hindi sentence.
 */
export function pickBestSpeechAlternative(
  alternatives: ArrayLike<{ transcript: string }> | undefined,
): string {
  if (!alternatives || alternatives.length === 0) return "";
  const primary = (alternatives[0]?.transcript ?? "").trim();
  if (!primary || !DEVANAGARI_RE.test(primary)) return primary;

  const primaryWordCount = primary.split(/\s+/).filter(Boolean).length;
  for (let i = 1; i < alternatives.length; i++) {
    const candidate = (alternatives[i]?.transcript ?? "").trim();
    if (!candidate || DEVANAGARI_RE.test(candidate)) continue;
    const candidateWordCount = candidate.split(/\s+/).filter(Boolean).length;
    if (candidateWordCount >= Math.max(1, Math.ceil(primaryWordCount * 0.6))) {
      return candidate;
    }
  }
  return primary;
}

/**
 * Converts Devanagari Hindi (including English loanwords written in Devanagari)
 * into clean, natural Romanized Hinglish letters so the UI always reads in
 * English script (e.g. "Achha abhi na main Bengaluru mein hoon...").
 */
export function transliterateDevanagariToRoman(input: string): string {
  if (!input || !DEVANAGARI_RE.test(input)) return input;

  let normalized = input
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d)
    .replace(/।/g, ".")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");

  for (const [pattern, replacement] of DEVANAGARI_PHRASE_PRE_MAP) {
    normalized = normalized.replace(pattern, replacement);
  }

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
  /\b(?:(?:arre|arey|bhai|yaar|hey|hello)\s+)?(?:suno(?:\s+na)?|sunno|soono|suniye|listen(?:\s+to\s+me)?|lisan|lesson|excuse\s+me|ek\s+minute|ek\s+second|hold\s+on|wait(?:\s+a\s+second)?|ruko(?:\s+na)?|stop\s+talking|stop|twiggy)\b/i;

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
  [/\b(?:kard|kart|caart|kaat)\b/gi, "cart"],
  [/\b(mera|my|show|view|check|open|see)\s+card\b/gi, "$1 cart"],
  [/\bcard\s+(dikhao|dikha|batao|bata|dekhna|mein)\b/gi, "cart $1"],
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
  [/\b(?:check\s+(?:aaut|aut|out)|chek\s*(?:aaut|aut|out)|chekaut|chekaaut)\b/gi, "checkout"],
  [/\b(?:aardar|aadar|aarder|odder|ordar|ordr)\b/gi, "order"],
  [/\b(?:ples|plaice|plais)\b/gi, "place"],
  [/\bpres\b(?=\s+(?:kar\s*do|karo|the\s+order|my\s+order|order|it)\b)/gi, "place"],
  [/\bamerikan\b/gi, "American"],
  [/\b(?:tangi|taingi|tengy|tengi)\b/gi, "tangy"],
  [/\b(?:kainsil|kainsal|kensil|kensal|kansil|kansal|cainsil|cainsal|cansel|cencel|radd)\b/gi, "cancel"],
  [/\b(?:traik|trak)\b/gi, "track"],
  [/\b(?:italiyan|iteliyan)\b/gi, "Italian"],
  [/\b(?:meksikan|maksikan)\b/gi, "Mexican"],
  [/\b(?:chiniz|chainiz|chainese)\b/gi, "Chinese"],
  [/\b(?:riordar|riorder|reordar|reodder|riodder|re-?order)\b/gi, "reorder"],
  [/\blast\s+(?:mail|mil|male|mele|mill|meel)\b/gi, "last meal"],
  [/\bmy\s+(?:uswal|yusual|yujual)\b/gi, "my usual"],
  [/\b(?:mitha|meeta|mita)\b/gi, "meetha"],
  [/\b(?:mirchee)\b/gi, "mirchi"],
  [/\b(?:conferm|confurm|kanfarm|conform)\b/gi, "confirm"],
  [/\bchekout\b/gi, "checkout"],
  [/\b(?:privew|prevew)\b/gi, "preview"],
  [/\b(?:chanj|chenge)\b/gi, "change"],

  // Phonetic English recovery (when hi-IN STT mangles English words)
  [
    /\b(?:aaee|aai|aae|aay)\s+(?=(?:want|wanted|would|like|love|need|am|have|can|will|order|eat)\b)/gi,
    "I ",
  ],
  [/\b(?:vaant|vont|vant)\b/gi, "want"],
  [/\b(?:vaanted|vonted)\b/gi, "wanted"],
  [/\beet\b/gi, "eat"],
  [/\bgulaab\b/gi, "gulab"],
  [/\bjaamun\b/gi, "jamun"],
  [/\b(?:deez|deej)\b/gi, "these"],
  [/\bdishez\b/gi, "dishes"],
  [/\bwant\s+too\s+eat\b/gi, "want to eat"],
  [/\bwanted\s+too\s+eat\b/gi, "wanted to eat"],
  [/\b(?:these|those)\s+(?:to|too)\s+(dishes|items|options)\b/gi, "these 2 $1"],
  [/\bsamthing\b/gi, "something"],
  [/\b(?:hngri|hangri)\b/gi, "hungry"],
  [/\bi\s+(?=(?:want|wanted|would|like|love|need|am|have|can|will)\b)/g, "I "],
];

const STUTTER_RE =
  /\b(add|biryani|paneer|karo|order|cart|number|suno|listen|cancel)\s+\1\b/gi;

const FUZZY_ACTION_RULES: Array<{
  target: string;
  maxDist: number;
  minLen: number;
  maxLen: number;
  leads: string[];
}> = [
  { target: "cancel", maxDist: 2, minLen: 5, maxLen: 8, leads: ["c", "k"] },
  { target: "checkout", maxDist: 2, minLen: 6, maxLen: 10, leads: ["c", "k"] },
  { target: "reorder", maxDist: 2, minLen: 5, maxLen: 9, leads: ["r"] },
  { target: "confirm", maxDist: 2, minLen: 5, maxLen: 9, leads: ["c", "k"] },
  { target: "track", maxDist: 2, minLen: 4, maxLen: 7, leads: ["t"] },
  { target: "cart", maxDist: 1, minLen: 4, maxLen: 5, leads: ["c", "k"] },
  { target: "order", maxDist: 2, minLen: 4, maxLen: 7, leads: ["o", "a"] },
];

const FUZZY_PROTECTED_WORDS = new Set([
  // Common English & Hinglish words that must never be fuzzy-mapped to action verbs
  "card", "care", "car", "corn", "curd", "core", "coat", "cook", "cool", "cold", "chat", "chaat",
  "char", "chole", "chai", "cake", "check", "cheese", "chilli", "chicken", "cheap", "change",
  "choose", "chautha", "coconut", "combo", "coffee", "cream", "curry", "crisp", "crispy", "crust",
  "count", "could", "clear", "close", "closed", "clean", "class", "andar", "other", "under",
  "older", "offer", "owner", "onion", "only", "open", "over", "after", "again", "also", "added",
  "about", "allergy", "allergen", "almond", "anda", "achha", "accha", "abhi", "aur", "arre",
  "track", "train", "treat", "trial", "triple", "trust", "true", "tried", "thanks", "thank",
  "thali", "tikka", "toast", "tofu", "three", "their", "there", "these", "those", "think",
  "thing", "today", "total", "tasty", "tangy", "teekha", "teen", "teesra", "timer", "ready",
  "raita", "rajma", "rice", "roti", "rolls", "roll", "regular", "rating", "rather", "really",
  "remove", "repeat", "replace", "report", "result", "return", "review", "right", "round",
  "rupee", "rupees", "radd", "kar", "karo", "kara", "kare", "karen", "karna", "karne", "karke",
  "kardo", "kahan", "kaunsa", "kheer", "kuch", "kisi", "kabhi", "kaun",
  "khana", "khane", "khani", "khatta", "kulfi", "kadai", "kaju", "kabab", "kofta", "kulcha",
  "khichdi", "kombo", "other", "ordered", "orders", "cancel", "cancelled", "checkout", "confirm",
  "reorder", "cart", "order",
]);

/**
 * Computes standard Levenshtein edit distance between two lowercase strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return prev[n] ?? 0;
}

function matchFuzzyActionToken(word: string): string | null {
  const lower = word.toLowerCase();
  if (FUZZY_PROTECTED_WORDS.has(lower)) return null;
  if (!/^[a-z]+$/.test(lower)) return null;
  const lead = lower[0]!;
  const normCandidate = lead === "k" ? `c${lower.slice(1)}` : lower;

  let bestTarget: string | null = null;
  let bestDist = Infinity;

  for (const rule of FUZZY_ACTION_RULES) {
    if (lower.length < rule.minLen || lower.length > rule.maxLen) continue;
    if (!rule.leads.includes(lead)) continue;
    const normTarget = rule.target[0] === "k" ? `c${rule.target.slice(1)}` : rule.target;
    const dist = Math.min(
      levenshteinDistance(lower, rule.target),
      levenshteinDistance(normCandidate, normTarget),
    );
    if (dist > 0 && dist <= rule.maxDist && dist < bestDist) {
      // Avoid matching generic short English words when distance is 2 on length 5
      if (rule.target.length <= 5 && dist === 2 && !/^[a-z]{4,}$/.test(lower)) continue;
      if (rule.target === "order" && lead === "a" && !lower.startsWith("ar") && !lower.startsWith("ao")) {
        continue;
      }
      bestDist = dist;
      bestTarget = rule.target;
    }
  }
  return bestTarget;
}

/**
 * Lightweight fuzzy normalizer for voice-transcribed action words
 * (cancel, checkout, reorder, confirm, track, cart, order) using
 * Levenshtein distance <= 2 with phonetic leading-letter and stopword guards.
 */
export function fuzzyNormalizeActionTokens(input: string): string {
  if (!input || !input.trim()) return input;
  return input.replace(/\b[A-Za-z]{4,10}\b/g, (token) => {
    const matched = matchFuzzyActionToken(token);
    if (!matched) return token;
    if (/^[A-Z]/.test(token) && token === token.toUpperCase()) {
      return matched.toUpperCase();
    }
    if (/^[A-Z]/.test(token)) {
      return matched.charAt(0).toUpperCase() + matched.slice(1);
    }
    return matched;
  });
}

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
  out = fuzzyNormalizeActionTokens(out);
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
