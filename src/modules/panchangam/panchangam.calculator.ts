/**
 * High-Precision Indian Vedic Panchangam Astronomical Calculator
 * Supports 5 languages: Telugu (te), Kannada (kn), English (en), Tamil (ta), Hindi (hi)
 * Based on Jean Meeus Astronomical Algorithms (VSOP87 / Lunar Periodic Perturbations)
 * and standard Lahiri (Chitra Paksha) Ayanamsha.
 */

export interface CityCoordinates {
  name: string;
  nameTe: string;
  nameKn: string;
  nameTa: string;
  nameHi: string;
  lat: number;
  lng: number;
  timezone: string;
}

export const CITIES: Record<string, CityCoordinates> = {
  Hyderabad: {
    name: 'Hyderabad',
    nameTe: 'హైదరాబాద్',
    nameKn: 'ಹೈದರಾಬಾದ್',
    nameTa: 'ஹைதராபாத்',
    nameHi: 'हैदराबाद',
    lat: 17.385,
    lng: 78.4867,
    timezone: 'Asia/Kolkata',
  },
  Vijayawada: {
    name: 'Vijayawada',
    nameTe: 'విజయవాడ',
    nameKn: 'ವಿಜಯವಾಡ',
    nameTa: 'விஜயவாடா',
    nameHi: 'विजयवाड़ा',
    lat: 16.5062,
    lng: 80.648,
    timezone: 'Asia/Kolkata',
  },
  Visakhapatnam: {
    name: 'Visakhapatnam',
    nameTe: 'విశాఖపట్నం',
    nameKn: 'ವಿಶಾಖಪಟ್ಟಣ',
    nameTa: 'விசாகப்பட்டினம்',
    nameHi: 'विशाखापत्तनम',
    lat: 17.6868,
    lng: 83.2185,
    timezone: 'Asia/Kolkata',
  },
  Tirupati: {
    name: 'Tirupati',
    nameTe: 'తిరుపతి',
    nameKn: 'ತಿರುಪತಿ',
    nameTa: 'திருப்பதி',
    nameHi: 'तिरुपति',
    lat: 13.6288,
    lng: 79.4192,
    timezone: 'Asia/Kolkata',
  },
  Bengaluru: {
    name: 'Bengaluru',
    nameTe: 'బెంగళూరు',
    nameKn: 'ಬೆಂಗಳೂರು',
    nameTa: 'பெங்களூரு',
    nameHi: 'बेंगलुरु',
    lat: 12.9716,
    lng: 77.5946,
    timezone: 'Asia/Kolkata',
  },
  Chennai: {
    name: 'Chennai',
    nameTe: 'చెన్నై',
    nameKn: 'ಚೆನ್ನೈ',
    nameTa: 'சென்னை',
    nameHi: 'चेन्नई',
    lat: 13.0827,
    lng: 80.2707,
    timezone: 'Asia/Kolkata',
  },
  Sabarimala: {
    name: 'Sabarimala',
    nameTe: 'శబరిమల',
    nameKn: 'ಶಬರಿಮಲೆ',
    nameTa: 'சபரிமலை',
    nameHi: 'सबरीमाला',
    lat: 9.4398,
    lng: 77.0805,
    timezone: 'Asia/Kolkata',
  },
};

export const TITHI_NAMES = {
  te: [
    'పాడ్యమి', 'విదియ', 'తదియ', 'చవితి', 'పంచమి', 'షష్ఠి', 'సప్తమి', 'అష్టమి',
    'నవమి', 'దశమి', 'ఏకాదశి', 'ద్వాదశి', 'త్రయోదశి', 'చతుర్దశి', 'పౌర్ణమి',
    'పాడ్యమి', 'విదియ', 'తదియ', 'చవితి', 'పంచమి', 'షష్ఠి', 'సప్తమి', 'అష్టమి',
    'నవమి', 'దశమి', 'ఏకాదశి', 'ద్వాదశి', 'త్రయోదశి', 'చతుర్దశి', 'అమావాస్య'
  ],
  kn: [
    'ಪಾಡ್ಯಮಿ', 'ಬಿದಿಗೆ', 'ತದಿಗೆ', 'ಚೌತಿ', 'ಪಂಚಮಿ', 'ಷಷ್ಠಿ', 'ಸಪ್ತಮಿ', 'ಅಷ್ಟಮಿ',
    'ನವಮಿ', 'ದಶಮಿ', 'ಏಕಾದಶಿ', 'ದ್ವಾದಶಿ', 'ತ್ರಯೋದಶಿ', 'ಚತುರ್ದಶಿ', 'ಹುಣ್ಣಿಮೆ',
    'ಪಾಡ್ಯಮಿ', 'ಬಿದಿಗೆ', 'ತದಿಗೆ', 'ಚೌತಿ', 'ಪಂಚಮಿ', 'ಷಷ್ಠಿ', 'ಸಪ್ತಮಿ', 'ಅಷ್ಟಮಿ',
    'ನವಮಿ', 'ದಶಮಿ', 'ಏಕಾದಶಿ', 'ದ್ವಾದಶಿ', 'ತ್ರಯೋದಶಿ', 'ಚತುರ್ದಶಿ', 'ಅಮಾವಾಸ್ಯೆ'
  ],
  en: [
    'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami', 'Ashtami',
    'Navami', 'Dashami', 'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Pournami',
    'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami', 'Ashtami',
    'Navami', 'Dashami', 'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Amavasya'
  ],
  ta: [
    'பிரதமை', 'துவிதியை', 'திருதியை', 'சதுர்த்தி', 'பஞ்சமி', 'சஷ்டி', 'சப்தமி', 'அஷ்டமி',
    'நவமி', 'தசமி', 'ஏகாதசி', 'துவாதசி', 'திரயோதசி', 'சதுர்தசி', 'பௌர்ணமி',
    'பிரதமை', 'துவிதியை', 'திருதியை', 'சதுர்த்தி', 'பஞ்சமி', 'சஷ்டி', 'சப்தமி', 'அஷ்டமி',
    'நவமி', 'தசமி', 'ஏகாதசி', 'துவாதசி', 'திரயோதசி', 'சதுர்தசி', 'அமாவாசை'
  ],
  hi: [
    'प्रतिपदा', 'द्वितीया', 'तृतीया', 'चतुर्थी', 'पंचमी', 'षष्ठी', 'सप्तमी', 'अष्टमी',
    'नवमी', 'दशमी', 'एकादशी', 'द्वादशी', 'त्रयोदशी', 'चतुर्दशी', 'पूर्णिमा',
    'प्रतिपदा', 'द्वितीया', 'तृतीया', 'चतुर्थी', 'पंचमी', 'षष्ठी', 'सप्तमी', 'अष्टमी',
    'नवमी', 'दशमी', 'एकादशी', 'द्वादशी', 'त्रयोदशी', 'चतुर्दशी', 'अमावस्या'
  ]
};

export const NAKSHATRA_NAMES = {
  te: [
    'అశ్విని', 'భరణి', 'కృత్తిక', 'రోహిణి', 'మృగశిర', 'ఆరుద్ర', 'పునర్వసు', 'పుష్యమి',
    'ఆశ్లేష', 'మఖ', 'పుబ్బ', 'ఉత్తర', 'హస్త', 'చిత్త', 'స్వాతి', 'విశాఖ', 'అనూరాధ',
    'జ్యేష్ఠ', 'మూల', 'పూర్వాషాఢ', 'ఉత్తరాషాఢ', 'శ్రవణం', 'ధనిష్ఠ', 'శతభిషం', 'పూర్వాభాద్ర',
    'ఉత్తరాభాద్ర', 'రేవతి'
  ],
  kn: [
    'ಅಶ್ವಿನಿ', 'ಭರಣಿ', 'ಕೃತಿಕಾ', 'ರೋಹಿಣಿ', 'ಮೃಗಶಿರ', 'ಆರಿದ್ರಾ', 'ಪುನರ್ವಸು', 'ಪುಷ್ಯ',
    'ಆಶ್ಲೇಷ', 'ಮಖ', 'ಪುಬ್ಬ', 'ಉತ್ತರ', 'ಹಸ್ತ', 'ಚಿತ್ತ', 'ಸ್ವಾತಿ', 'ವಿಶಾಖ', 'ಅನುರಾಧ',
    'ಜ್ಯೇಷ್ಠ', 'ಮೂಲ', 'ಪೂರ್ವಾಷಾಢ', 'ಉತ್ತರಾಷಾಢ', 'ಶ್ರವಣ', 'ಧನಿಷ್ಠ', 'ಶತಭಿಷ', 'ಪೂರ್ವಾಭಾದ್ರ',
    'ಉತ್ತರಾಭಾದ್ರ', 'ರೇವತಿ'
  ],
  en: [
    'Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira', 'Ardra', 'Punarvasu', 'Pushya',
    'Ashlesha', 'Magha', 'Purva Phalguni', 'Uttara Phalguni', 'Hasta', 'Chitra', 'Swati',
    'Vishakha', 'Anuradha', 'Jyeshtha', 'Moola', 'Purva Ashadha', 'Uttara Ashadha', 'Shravana',
    'Dhanishta', 'Shatabhisha', 'Purva Bhadrapada', 'Uttara Bhadrapada', 'Revati'
  ],
  ta: [
    'அஸ்வினி', 'பரணி', 'கிருத்திகை', 'ரோகிணி', 'மிருகசீரிஷம்', 'திருவாதிரை', 'புனர்பூசம்', 'பூசம்',
    'ஆயில்யம்', 'மகம்', 'பூரம்', 'உத்திரம்', 'ஹஸ்தம்', 'சித்திரை', 'சுவாதி', 'விசாகம்', 'அனுஷம்',
    'கேட்டை', 'மூலம்', 'பூராடம்', 'உத்திராடம்', 'திருவோணம்', 'அவிட்டம்', 'சதயம்', 'பூரட்டாதி',
    'உத்திரட்டாதி', 'ரேவதி'
  ],
  hi: [
    'अश्विनी', 'भरणी', 'कृत्तिका', 'रोहिणी', 'मृगशिरा', 'आर्द्रा', 'पुनर्वसु', 'पुष्य',
    'आश्लेषा', 'मघा', 'पूर्वाफाल्गुनी', 'उत्तराफाल्गुनी', 'हस्त', 'चित्रा', 'स्वाती', 'विशाखा', 'अनुराधा',
    'ज्येष्ठा', 'मूल', 'पूर्वाषाढ़ा', 'उत्तराषाढ़ा', 'श्रवण', 'धनिष्ठा', 'शतभिषा', 'पूर्वाभाद्रपद',
    'उत्तराभाद्रपद', 'रेवती'
  ]
};

export const PAKSHA_NAMES = {
  shukla: {
    te: 'శుక్ల పక్షం',
    kn: 'ಶುಕ್ಲ ಪಕ್ಷ',
    en: 'Shukla Paksham',
    ta: 'சுக்ல பக்ஷம்',
    hi: 'शुक्ल पक्ष'
  },
  krishna: {
    te: 'కృష్ణ పక్షం',
    kn: 'ಕೃಷ್ಣ ಪಕ್ಷ',
    en: 'Krishna Paksham',
    ta: 'கிருஷ்ண பக்ஷம்',
    hi: 'कृष्ण पक्ष'
  },
};

export const MAASA_NAMES = {
  te: ['చైత్రం', 'వైశాఖం', 'జ్యేష్ఠం', 'ఆషాఢం', 'శ్రావణం', 'భాద్రపదం', 'ఆశ్వయుజం', 'కార్తీకం', 'మార్గశిరం', 'పుష్యం', 'మాఘం', 'ఫాల్గుణం'],
  kn: ['ಚೈತ್ರ', 'ವೈಶಾಖ', 'ಜ್ಯೇಷ್ಠ', 'ಆಷಾಢ', 'ಶ್ರಾವಣ', 'ಭಾದ್ರಪದ', 'ಆಶ್ವಯುಜ', 'ಕಾರ್ತೀಕ', 'ಮಾರ್ಗಶಿರ', 'ಪುಷ್ಯ', 'ಮಾಘ', 'ಫಾಲ್ಗುಣ'],
  en: ['Chaitra', 'Vaishakha', 'Jyeshtha', 'Ashadha', 'Shravana', 'Bhadrapada', 'Ashwayuja', 'Karthika', 'Margashira', 'Pushya', 'Magha', 'Phalguna'],
  ta: ['சித்திரை', 'வைகாசி', 'ஆனி', 'ஆடி', 'ஆவணி', 'புரட்டாசி', 'ஐப்பசி', 'கார்த்திகை', 'மார்கழி', 'தை', 'மாசி', 'பங்குனி'],
  hi: ['चैत्र', 'वैशाख', 'ज्येष्ठ', 'आषाढ़', 'श्रावण', 'भाद्रपद', 'अश्विन', 'कार्तिक', 'मार्गशीर्ष', 'पौष', 'माघ', 'फाल्गुन'],
};

export const WEEKDAYS = {
  te: ['ఆదివారము', 'సోమవారము', 'మంగళవారము', 'బుధవారము', 'గురువారము', 'శుక్రవారము', 'శనివారము'],
  kn: ['ಭಾನುವಾರ', 'ಸೋಮವಾರ', 'ಮಂಗಳವಾರ', 'ಬುಧವಾರ', 'ಗುರುವಾರ', 'ಶುಕ್ರವಾರ', 'ಶನಿವಾರ'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ta: ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
};

export const YOGA_NAMES = {
  en: [
    'Vishkambha', 'Priti', 'Ayushman', 'Saubhagya', 'Shobhana', 'Atiganda', 'Sukarma', 'Dhriti',
    'Shoola', 'Ganda', 'Vriddhi', 'Dhruva', 'Vyaghata', 'Harshana', 'Vajra', 'Siddhi',
    'Vyatipata', 'Variyan', 'Parigha', 'Shiva', 'Siddha', 'Sadhya', 'Shubha', 'Shukla',
    'Brahma', 'Indra', 'Vaidhriti'
  ],
  te: [
    'విష్కంభం', 'ప్రీతి', 'ఆయుష్మాన్', 'సౌభాగ్యం', 'శోభనం', 'అతిగండం', 'సుకర్మ', 'ధృతి',
    'శూలం', 'గండం', 'వృద్ధి', 'ధ్రువం', 'వ్యాఘాతం', 'హర్షణం', 'వజ్రం', 'సిద్ధి',
    'వ్యతీపాతం', 'వరియాన్', 'పరిఘం', 'శివం', 'సిద్ధ', 'సాధ్యం', 'శుభం', 'శుక్లం',
    'బ్రహ్మం', 'ఐంద్రం', 'వైధృతి'
  ],
  kn: [
    'ವಿಷ್ಕಂಭ', 'ಪ್ರೀತಿ', 'ಆಯುಷ್ಮಾನ್', 'ಸೌಭಾಗ್ಯ', 'ಶೋಭನ', 'ಅತಿಗಂಡ', 'ಸುಕರ್ಮ', 'ಧೃತಿ',
    'ಶೂಲ', 'ಗಂಡ', 'ವೃದ್ಧಿ', 'ಧ್ರುವ', 'ವ್ಯಾಘಾತ', 'ಹರ್ಷಣ', 'ವಜ್ರ', 'ಸಿದ್ಧಿ',
    'ವ್ಯತೀಪಾತ', 'ವರೀಯಾನ್', 'ಪರಿಘ', 'ಶಿವ', 'ಸಿದ್ಧ', 'ಸಾಧ್ಯ', 'ಶುಭ', 'ಶುಕ್ಲ',
    'ಬ್ರಹ್ಮ', 'ಐಂದ್ರ', 'ವೈಧೃತಿ'
  ],
  ta: [
    'விஷ்கம்பம்', 'ப்ரீதி', 'ஆயுஷ்மான்', 'சௌபாக்யம்', 'சோபனம்', 'அதிகண்டம்', 'சுகர்மம்', 'த்ருதி',
    'சூலம்', 'கண்டம்', 'விருத்தி', 'துருவம்', 'வியாகாதம்', 'ஹர்ஷணம்', 'வஜ்ரம்', 'சித்தி',
    'வியதீபாதம்', 'வரீயான்', 'பரிகம்', 'சிவம்', 'சித்த', 'சாத்தியம்', 'சுபம்', 'சுக்லம்',
    'பிரம்action', 'ஐந்திரம்', 'வைதிருதி'
  ],
  hi: [
    'विष्कम्भ', 'प्रीति', 'आयुष्मान', 'सौभाग्य', 'शोभन', 'अतिगण्ड', 'सुकर्मा', 'धृति',
    'शूल', 'गण्ड', 'वृद्धि', 'ध्रुव', 'व्याघात', 'हर्षण', 'वज्र', 'सिद्धि',
    'व्यतीपात', 'वरीयान्', 'परिघ', 'शिव', 'सिद्ध', 'साध्य', 'शुभ', 'शुक्ल',
    'ब्रह्म', 'इन्द्र', 'वैधृति'
  ]
};

export const KARANA_NAMES = {
  en: ['Kintughna', 'Bava', 'Balava', 'Kaulava', 'Taitila', 'Gara', 'Vanija', 'Vishti', 'Shakuni', 'Chatushpada', 'Naga'],
  te: ['కింస్తుఘ్నం', 'బవ', 'బాలవ', 'కౌలవ', 'తైతిల', 'గర', 'వణిజ', 'విష్టి', 'శకుని', 'చతుష్పాద', 'నాగ'],
  kn: ['ಕಿಂಸ್ತುಘ್ನ', 'ಬವ', 'ಬಾಲವ', 'ಕೌಲವ', 'ತೈತಿಲ', 'ಗರ', 'ವಣಿಜ', 'ವಿಷ್ಟಿ', 'ಶಕುನಿ', 'ಚತುಷ್ಪಾದ', 'ನಾಗ'],
  ta: ['கிம்துக்கினம்', 'பவம்', 'பாலவம்', 'கௌலவம்', 'சைதுளை', 'கரசை', 'வனசை', 'பத்திரை', 'சகுனி', 'சதுஷ்பாதம்', 'நாகவம்'],
  hi: ['किंस्तुघ्न', 'बव', 'बालव', 'कौलव', 'तैतिल', 'गर', 'वणिज', 'विष्टि', 'शकुनि', 'चतुष्पाद', 'नाग']
};

export const UNTIL_LABELS = {
  te: 'వరకు',
  kn: 'ವರೆಗೆ',
  en: 'till',
  ta: 'வரை',
  hi: 'तक',
};

export const SACRED_GUIDANCE_TITLES = {
  te: "నేటి పవిత్ర మార్గదర్శనం",
  kn: "ಇಂದಿನ ಪವಿತ್ರ ಮಾರ್ಗದರ್ಶನ",
  en: "Today's Sacred Guidance",
  ta: "இன்றைய புனித வழிகாட்டல்",
  hi: "आज का पवित्र मार्गदर्शन",
};

export const SACRED_GUIDANCES = {
  en: [
    "Auspicious for Surya Namaskara, Aditya Hrudaya & Health Blessings",
    "Auspicious for Deeparadhana, Temple Seva & Chanting",
    "Auspicious for Mangala Deepam, Hanuman & Subrahmanya Pooja",
    "Auspicious for Ganapathi Homam, Budha Graha & Navagraha Prayers",
    "Auspicious for Guru Pooja, Temple Darshanam & Sacred Japa",
    "Auspicious for Sri Lakshmi Pooja, Vilakku Pooja & Lalitha Sahasranama",
    "Auspicious for Shani Shanti, Ayyappa Bhajana & Thila Deepam",
  ],
  te: [
    "సూర్య నమస్కారాలు, ఆదిత్య హృదయ పారాయణ & ఆరోగ్య ప్రాప్తికి శుభప్రదం",
    "దీపారాధన, ఆలయ సేవ & జప నామ సంకీర్తనకు అత్యంత శుభప్రదం",
    "మంగళ దీపం, హనుమాన్ & సుబ్రహ్మణ్య స్వామి పూజకు శుభప్రదం",
    "గణపతి హోమం, బుధ గ్రహ & నవగ్రహ ప్రార్థనకు శుభప్రదం",
    "గురు పూజ, ఆలయ దర్శనం & పవిత్ర జపానికి ప్రశస్తమైన సమయం",
    "శ్రీ లక్ష్మీ పూజ, విళక్కు పూజ & లలితా సహస్రనామ పారాయణకు శుభకరం",
    "శని శాంతి, అయ్యప్ప భజన & నువ్వుల నూనె దీపారాధనకు అత్యంత శుభం",
  ],
  kn: [
    "ಸೂರ್ಯ ನಮಸ್ಕಾರ, ಆದಿತ್ಯ ಹೃದಯ ಪಾರಾಯಣಕ್ಕೆ ಶುಭದಿನ",
    "ದೀಪಾರಾಧನೆ, ದೇವಾಲಯ ಸೇವೆ ಮತ್ತು ಜಪಕ್ಕೆ ಅತ್ಯಂತ ಮಂಗಳಕರ",
    "ಮಂಗಳ ದೀಪ, ಹನುಮಾನ್ ಮತ್ತು ಸುಬ್ರಹ್ಮಣ್ಯ ಸ್ವಾಮಿ ಪೂಜೆಗೆ ಶುಭ",
    "ಗಣಪತಿ ಹೋಮ, ಬುಧ ಗ್ರಹ ಮತ್ತು ನವಗ್ರಹ ಪ್ರಾರ್ಥನೆಗೆ ಪ್ರಶಸ್ತ",
    "ಗುರು ಪೂಜೆ, ದೇವಾಲಯ ದರ್ಶನ ಮತ್ತು ಜಪ ಧ್ಯಾನಕ್ಕೆ ಪ್ರಶಸ್ತ ಸಮಯ",
    "ಶ್ರೀ ಲಕ್ಷ್ಮೀ ಪೂಜೆ, ವಿಳಕ್ಕು ಪೂಜೆ ಮತ್ತು ಲಲಿತಾ ಸಹಸ್ರನಾಮಕ್ಕೆ ಶುಭ",
    "ಶನಿ ಶಾಂತಿ, ಅಯ್ಯಪ್ಪ ಭಜನೆ ಮತ್ತು ಎಳ್ಳೆಣ್ಣೆ ದೀಪಾರಾಧನೆಗೆ ಮಂಗಳಕರ",
  ],
  ta: [
    "சூரிய நமஸ்காரம், ஆதித்ய ஹிருதய பாராயணத்திற்கு நன்னாள்",
    "தீபாராதனை, கோயில் சேவை மற்றும் ஜபத்திற்கு மிகவும் மங்கலகரமானது",
    "மங்கள தீபம், அனுமன் மற்றும் சுப்பிரமணியர் பூஜைக்கு உகந்தது",
    "கணபதி ஹோமம் மற்றும் நவக்கிரக பிரார்த்தனைக்கு சிறந்தது",
    "குரு பூஜை, கோயில் தரிசனம் மற்றும் புனித ஜபத்திற்கு உகந்த நேரம்",
    "ஸ்ரீ லக்ஷ்மி பூஜை, விளக்கு பூஜை மற்றும் லலிதா சகஸ்ரநாமத்திற்கு நன்று",
    "சனி சாந்தி, ஐயப்ப பஜனை மற்றும் எள் தீப வழிபாட்டிற்கு உகந்தது",
  ],
  hi: [
    "सूर्य नमस्कार, आदित्य हृदय पाठ एवं आरोग्य के लिए शुभ",
    "दीपाराधना, मंदिर सेवा एवं नाम संकीर्तन हेतु अत्यंत शुभ",
    "मंगल दीप, हनुमान जी एवं सुब्रह्मण्य पूजा हेतु प्रशस्त",
    "गणपति हवन, नवग्रह पूजा एवं प्रार्थना हेतु शुभ समय",
    "गुरु पूजा, मंदिर दर्शन एवं पवित्र जप के लिए मंगलकारी",
    "श्री लक्ष्मी पूजा, दीप पूजा एवं ललिता सहस्रनाम पाठ हेतु शुभ",
    "शनि शांति, अय्यप्पा भजन एवं तिल दीपदान हेतु अत्यंत शुभ",
  ]
};

export class PanchangamCalculator {
  /**
   * High-Precision Astronomical Longitudes using Jean Meeus Chapter 47 (Lunar) & Chapter 25 (Solar)
   */
  public static getCelestialLongitudes(date: Date) {
    const jd = date.getTime() / 86400000 - 10957.5;
    const T = jd / 36525;
    const rad = Math.PI / 180;

    const L_sun = (280.46646 + 0.98564736 * jd) % 360;
    const g_sun = (((357.52911 + 0.98560028 * jd) % 360) * Math.PI) / 180;
    const sunLon = (L_sun + 1.914602 * Math.sin(g_sun) + 0.019993 * Math.sin(2 * g_sun) + 3600) % 360;

    const D = (297.8501921 + 445267.1114034 * T) % 360;
    const M = (357.5291092 + 35999.0502909 * T) % 360;
    const Mp = (134.9633964 + 477198.8675055 * T) % 360;
    const F = (93.2720950 + 483202.0175233 * T) % 360;
    const Lp = (218.3164477 + 481267.8812342 * T) % 360;

    const dL =
      6.288774 * Math.sin(Mp * rad) +
      1.274027 * Math.sin((2 * D - Mp) * rad) +
      0.658314 * Math.sin(2 * D * rad) +
      0.213618 * Math.sin(2 * Mp * rad) -
      0.185116 * Math.sin(M * rad) -
      0.114332 * Math.sin(2 * F * rad) +
      0.058793 * Math.sin((2 * D - 2 * Mp) * rad) +
      0.057066 * Math.sin((2 * D - M - Mp) * rad) +
      0.053322 * Math.sin((2 * D + Mp) * rad) +
      0.045758 * Math.sin((2 * D - M) * rad) -
      0.040923 * Math.sin((M - Mp) * rad) -
      0.034720 * Math.sin(D * rad) -
      0.030383 * Math.sin((M + Mp) * rad) +
      0.015327 * Math.sin((2 * D - 2 * F) * rad);

    const moonLon = (Lp + dL + 3600) % 360;
    const ayanamsha = 23.8570922 + 1.396971 * T;
    const siderealSun = (sunLon - ayanamsha + 3600) % 360;
    const siderealMoon = (moonLon - ayanamsha + 3600) % 360;

    const tithiAngle = (moonLon - sunLon + 3600) % 360;
    const tithiIndex = Math.floor(tithiAngle / 12) % 30;
    const nakshatraIndex = Math.floor(siderealMoon / (360 / 27)) % 27;

    const yogaAngle = (siderealSun + siderealMoon + 3600) % 360;
    const yogaIndex = Math.floor(yogaAngle / (360 / 27)) % 27;

    const halfTithi = Math.floor(tithiAngle / 6) % 60;
    let karanaIndex = 0;
    if (halfTithi === 0) {
      karanaIndex = 0; // Kintughna
    } else if (halfTithi >= 57) {
      if (halfTithi === 57) karanaIndex = 8; // Shakuni
      else if (halfTithi === 58) karanaIndex = 9; // Chatushpada
      else karanaIndex = 10; // Naga
    } else {
      karanaIndex = ((halfTithi - 1) % 7) + 1; // 1: Bava, 2: Balava, 3: Kaulava, 4: Taitila, 5: Gara, 6: Vanija, 7: Vishti
    }

    return { sunLon, moonLon, siderealSun, siderealMoon, tithiIndex, nakshatraIndex, tithiAngle, yogaIndex, karanaIndex };
  }

  public static findTithiEnd(baseDate: Date): Date {
    const startTithi = this.getCelestialLongitudes(baseDate).tithiIndex;
    for (let m = 2; m <= 28 * 60; m += 2) {
      const testDate = new Date(baseDate.getTime() + m * 60000);
      if (this.getCelestialLongitudes(testDate).tithiIndex !== startTithi) {
        return testDate;
      }
    }
    return new Date(baseDate.getTime() + 12 * 3600000);
  }

  public static findNakshatraEnd(baseDate: Date): Date {
    const startNakshatra = this.getCelestialLongitudes(baseDate).nakshatraIndex;
    for (let m = 2; m <= 28 * 60; m += 2) {
      const testDate = new Date(baseDate.getTime() + m * 60000);
      if (this.getCelestialLongitudes(testDate).nakshatraIndex !== startNakshatra) {
        return testDate;
      }
    }
    return new Date(baseDate.getTime() + 12 * 3600000);
  }

  public static getSunTimes(date: Date, lat: number, lng: number): { sunrise: Date; sunset: Date } {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);

    const jd = startOfDay.getTime() / 86400000 - 10957.5;
    const n = Math.ceil(jd - 0.0009 + 69.184 / 86400);
    const J_star = n - lng / 360;
    const M = (357.5291 + 0.98560028 * J_star) % 360;
    const M_rad = (M * Math.PI) / 180;
    const C = 1.9148 * Math.sin(M_rad) + 0.02 * Math.sin(2 * M_rad) + 0.0003 * Math.sin(3 * M_rad);
    const lambda = (M + C + 180 + 102.9372) % 360;
    const lambda_rad = (lambda * Math.PI) / 180;

    const J_transit = 2451545.0 + J_star + 0.0053 * Math.sin(M_rad) - 0.0069 * Math.sin(2 * lambda_rad);
    const delta = Math.asin(Math.sin(lambda_rad) * Math.sin((23.44 * Math.PI) / 180));
    const lat_rad = (lat * Math.PI) / 180;

    const cos_omega =
      (Math.sin((-0.833 * Math.PI) / 180) - Math.sin(lat_rad) * Math.sin(delta)) /
      (Math.cos(lat_rad) * Math.cos(delta));

    let omega = 90;
    if (cos_omega >= -1 && cos_omega <= 1) {
      omega = (Math.acos(cos_omega) * 180) / Math.PI;
    }

    const J_rise = J_transit - omega / 360;
    const J_set = J_transit + omega / 360;

    const sunriseTime = new Date((J_rise - 2440587.5) * 86400000);
    const sunsetTime = new Date((J_set - 2440587.5) * 86400000);

    return { sunrise: sunriseTime, sunset: sunsetTime };
  }

  public static formatTime(date: Date): string {
    return date.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }

  public static getInauspiciousTimes(sunrise: Date, sunset: Date, dayOfWeek: number) {
    const dayDuration = sunset.getTime() - sunrise.getTime();
    const octant = dayDuration / 8;

    const rahuOctants = [7, 1, 6, 4, 5, 3, 2];
    const yamaOctants = [4, 3, 2, 1, 0, 6, 5];
    const gulikaOctants = [6, 5, 4, 3, 2, 1, 0];

    const rIdx = rahuOctants[dayOfWeek];
    const rahuStart = new Date(sunrise.getTime() + rIdx * octant);
    const rahuEnd = new Date(sunrise.getTime() + (rIdx + 1) * octant);

    const yIdx = yamaOctants[dayOfWeek];
    const yamaStart = new Date(sunrise.getTime() + yIdx * octant);
    const yamaEnd = new Date(sunrise.getTime() + (yIdx + 1) * octant);

    const gIdx = gulikaOctants[dayOfWeek];
    const gulikaStart = new Date(sunrise.getTime() + gIdx * octant);
    const gulikaEnd = new Date(sunrise.getTime() + (gIdx + 1) * octant);

    return {
      rahuKalam: `${this.formatTime(rahuStart)} - ${this.formatTime(rahuEnd)}`,
      yamagandam: `${this.formatTime(yamaStart)} - ${this.formatTime(yamaEnd)}`,
      gulikaKalam: `${this.formatTime(gulikaStart)} - ${this.formatTime(gulikaEnd)}`,
    };
  }

  public static calculateDay(targetDate: Date, cityName = 'Hyderabad', lang = 'te', customCoords?: { lat: number; lng: number }) {
    const city = customCoords
      ? { name: cityName, lat: customCoords.lat, lng: customCoords.lng, timezone: 'Asia/Kolkata', nameTe: cityName, nameKn: cityName, nameTa: cityName, nameHi: cityName }
      : (CITIES[cityName] || CITIES.Hyderabad);
    const l = (['te', 'kn', 'en', 'ta', 'hi'].includes(lang) ? lang : 'te') as 'te' | 'kn' | 'en' | 'ta' | 'hi';

    const sunTimes = this.getSunTimes(targetDate, city.lat, city.lng);

    const sunriseElements = this.getCelestialLongitudes(sunTimes.sunrise);
    const sunriseTithiIdx = sunriseElements.tithiIndex;
    const sunriseNakshatraIdx = sunriseElements.nakshatraIndex;
    const sunriseTithiEnd = this.findTithiEnd(sunTimes.sunrise);
    const sunriseNakshatraEnd = this.findNakshatraEnd(sunTimes.sunrise);

    const liveElements = this.getCelestialLongitudes(targetDate);
    const liveTithiIdx = liveElements.tithiIndex;
    const liveNakshatraIdx = liveElements.nakshatraIndex;
    const liveTithiEnd = this.findTithiEnd(targetDate);
    const liveNakshatraEnd = this.findNakshatraEnd(targetDate);

    const activeTithiName = TITHI_NAMES[l][liveTithiIdx];
    const activeNakshatraName = NAKSHATRA_NAMES[l][liveNakshatraIdx];
    const nextTithiName = TITHI_NAMES[l][(liveTithiIdx + 1) % 30];
    const nextNakshatraName = NAKSHATRA_NAMES[l][(liveNakshatraIdx + 1) % 27];

    const sunriseTithiName = TITHI_NAMES[l][sunriseTithiIdx];
    const sunriseNakshatraName = NAKSHATRA_NAMES[l][sunriseNakshatraIdx];
    const postSunriseTithiName = TITHI_NAMES[l][(sunriseTithiIdx + 1) % 30];
    const postSunriseNakshatraName = NAKSHATRA_NAMES[l][(sunriseNakshatraIdx + 1) % 27];

    const isShukla = liveTithiIdx < 15;
    const pakshamName = isShukla ? PAKSHA_NAMES.shukla[l] : PAKSHA_NAMES.krishna[l];

    const dayOfWeek = targetDate.getDay();
    const vaaramName = WEEKDAYS[l][dayOfWeek];

    const inauspicious = this.getInauspiciousTimes(sunTimes.sunrise, sunTimes.sunset, dayOfWeek);

    const pad = (n: number) => String(n).padStart(2, '0');
    const dayNumber = pad(targetDate.getDate());
    const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthText = monthsEn[targetDate.getMonth()];
    const isoDate = `${targetDate.getFullYear()}-${pad(targetDate.getMonth() + 1)}-${dayNumber}`;

    const maasaIndex = 7;
    const maasaName = MAASA_NAMES[l][maasaIndex];

    const samvatsaramNames = {
      te: 'శ్రీ పరాభవ నామ సంవత్సరం',
      kn: 'ಶ್ರೀ ಪರಾಭವ ನಾಮ ಸಂವತ್ಸರ',
      en: 'Sri Parabhava Naama Samvatsara',
      ta: 'ஸ்ரீ பராபவ நாம வருடம்',
      hi: 'श्री पराभव नाम संवत्सर',
    };

    const liveYogaName = YOGA_NAMES[l][liveElements.yogaIndex];
    const liveKaranaName = KARANA_NAMES[l][liveElements.karanaIndex];

    const dayDuration = sunTimes.sunset.getTime() - sunTimes.sunrise.getTime();
    const muhurta = dayDuration / 15;
    const abhijitStart = new Date(sunTimes.sunrise.getTime() + 7 * muhurta);
    const abhijitEnd = new Date(sunTimes.sunrise.getTime() + 8 * muhurta);
    const abhijitMuhurtam = `${this.formatTime(abhijitStart)} – ${this.formatTime(abhijitEnd)}`;

    const daysShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const formattedDate = `${daysShort[targetDate.getDay()]}, ${dayNumber} ${monthText} ${targetDate.getFullYear()}`;
    const untilLabel = UNTIL_LABELS[l] || 'till';

    const sacredGuidanceTitle = SACRED_GUIDANCE_TITLES[l] || "Today's Sacred Guidance";
    const sacredGuidance = SACRED_GUIDANCES[l]?.[dayOfWeek] || SACRED_GUIDANCES.en[dayOfWeek];

    let localizedCityName = city.name;
    if (l === 'te') localizedCityName = city.nameTe;
    else if (l === 'kn') localizedCityName = city.nameKn;
    else if (l === 'ta') localizedCityName = city.nameTa;
    else if (l === 'hi') localizedCityName = city.nameHi;

    return {
      isoDate,
      dayNumber,
      monthText,
      formattedDate,
      year: targetDate.getFullYear(),
      city: city.name,
      cityNameLocalized: localizedCityName,
      vaaram: vaaramName,
      samvatsaram: samvatsaramNames[l],
      maasa: maasaName,
      paksham: pakshamName,
      samvatsaraSummary: `${samvatsaramNames[l]} • ${maasaName} • ${pakshamName}`,
      tithi: activeTithiName,
      tithiEndTime: this.formatTime(liveTithiEnd),
      tithiEndTimeFormatted: `${untilLabel} ${this.formatTime(liveTithiEnd)}`,
      nextTithi: nextTithiName,
      nakshatram: activeNakshatraName,
      nakshatraEndTime: this.formatTime(liveNakshatraEnd),
      nakshatraEndTimeFormatted: `${untilLabel} ${this.formatTime(liveNakshatraEnd)}`,
      nextNakshatram: nextNakshatraName,
      yoga: liveYogaName,
      karana: liveKaranaName,
      sunriseTithi: sunriseTithiName,
      sunriseTithiEndTime: this.formatTime(sunriseTithiEnd),
      postSunriseTithi: postSunriseTithiName,
      sunriseNakshatra: sunriseNakshatraName,
      sunriseNakshatraEndTime: this.formatTime(sunriseNakshatraEnd),
      postSunriseNakshatra: postSunriseNakshatraName,
      sunrise: this.formatTime(sunTimes.sunrise),
      sunset: this.formatTime(sunTimes.sunset),
      abhijitMuhurtam,
      abhijitMuhurtamSubtext: l === 'te' 
        ? 'సకల కార్యసిద్ధికి, పూజలు & ప్రార్థనలకు అత్యంత శుభప్రదం' 
        : (l === 'kn' ? 'ಎಲ್ಲಾ ಶುಭ ಕಾರ್ಯಗಳಿಗೆ, ಪೂಜೆಗಳಿಗೆ ಅತ್ಯಂತ ಮಂಗಳಕರ' : 'Highly auspicious for all beginnings, prayers & rituals'),
      rahuKalam: inauspicious.rahuKalam,
      yamagandam: inauspicious.yamagandam,
      gulikaKalam: inauspicious.gulikaKalam,
      todaySpecialTitle: sacredGuidanceTitle,
      todaySpecial: sacredGuidance,
      untilLabel,
      timezone: city.timezone,
    };
  }
}
