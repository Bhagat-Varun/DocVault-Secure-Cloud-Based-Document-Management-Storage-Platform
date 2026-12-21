import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'docvault-language'

export const LANGUAGES = [
  'English (India)',
  'हिन्दी',
  'ગુજરાતી',
  'বাংলা',
  'தமிழ்',
  'తెలుగు',
  'मराठी',
]

const LANGUAGE_CODES = {
  'English (India)': 'en-IN',
  'हिन्दी': 'hi',
  'ગુજરાતી': 'gu',
  'বাংলা': 'bn',
  'தமிழ்': 'ta',
  'తెలుగు': 'te',
  'मराठी': 'mr',
}

// Common interface phrases. Word-level substitutions below cover the rest.
const PHRASES = {
  hi: {
    'All Documents': 'सभी दस्तावेज़', 'Expiry Tracker': 'समाप्ति ट्रैकर', 'Shared Links': 'साझा लिंक',
    'Security & Compliance': 'सुरक्षा और अनुपालन', 'Profile photo': 'प्रोफ़ाइल फ़ोटो',
    'Personal information': 'व्यक्तिगत जानकारी', 'Display language': 'प्रदर्शन भाषा',
    'Country or region': 'देश या क्षेत्र', 'Time zone': 'समय क्षेत्र', 'Date format': 'तारीख़ प्रारूप',
    'First day of week': 'सप्ताह का पहला दिन', 'Save preferences': 'प्राथमिकताएँ सहेजें',
    'Regional preferences': 'क्षेत्रीय प्राथमिकताएँ', 'No results found': 'कोई परिणाम नहीं मिला',
    'Loading…': 'लोड हो रहा है…', 'Try again': 'फिर से प्रयास करें', 'No documents match this view': 'इस दृश्य से कोई दस्तावेज़ मेल नहीं खाता',
  },
  gu: {
    'All Documents': 'બધા દસ્તાવેજો', 'Expiry Tracker': 'સમાપ્તિ ટ્રેકર', 'Shared Links': 'શેર કરેલી લિંક્સ',
    'Security & Compliance': 'સુરક્ષા અને અનુપાલન', 'Profile photo': 'પ્રોફાઇલ ફોટો',
    'Personal information': 'વ્યક્તિગત માહિતી', 'Display language': 'દર્શન ભાષા',
    'Country or region': 'દેશ અથવા પ્રદેશ', 'Time zone': 'સમય ક્ષેત્ર', 'Date format': 'તારીખ ફોર્મેટ',
    'First day of week': 'અઠવાડિયાનો પહેલો દિવસ', 'Save preferences': 'પસંદગીઓ સાચવો',
    'Regional preferences': 'પ્રાદેશિક પસંદગીઓ', 'No results found': 'કોઈ પરિણામ મળ્યું નથી',
    'Loading…': 'લોડ થઈ રહ્યું છે…', 'Try again': 'ફરીથી પ્રયાસ કરો',
  },
  bn: {
    'All Documents': 'সমস্ত নথি', 'Expiry Tracker': 'মেয়াদ ট্র্যাকার', 'Shared Links': 'শেয়ার করা লিঙ্ক',
    'Security & Compliance': 'নিরাপত্তা ও সম্মতি', 'Profile photo': 'প্রোফাইল ছবি',
    'Personal information': 'ব্যক্তিগত তথ্য', 'Display language': 'প্রদর্শন ভাষা',
    'Country or region': 'দেশ বা অঞ্চল', 'Time zone': 'সময় অঞ্চল', 'Date format': 'তারিখ বিন্যাস',
    'First day of week': 'সপ্তাহের প্রথম দিন', 'Save preferences': 'পছন্দ সংরক্ষণ করুন',
    'Regional preferences': 'আঞ্চলিক পছন্দ', 'No results found': 'কোনো ফলাফল পাওয়া যায়নি',
    'Loading…': 'লোড হচ্ছে…', 'Try again': 'আবার চেষ্টা করুন',
  },
  ta: {
    'All Documents': 'அனைத்து ஆவணங்கள்', 'Expiry Tracker': 'காலாவதி டிராக்கர்', 'Shared Links': 'பகிரப்பட்ட இணைப்புகள்',
    'Security & Compliance': 'பாதுகாப்பும் இணக்கமும்', 'Profile photo': 'சுயவிவரப் படம்',
    'Personal information': 'தனிப்பட்ட தகவல்', 'Display language': 'காட்சி மொழி',
    'Country or region': 'நாடு அல்லது பகுதி', 'Time zone': 'நேர மண்டலம்', 'Date format': 'தேதி வடிவம்',
    'First day of week': 'வாரத்தின் முதல் நாள்', 'Save preferences': 'விருப்பங்களைச் சேமிக்க',
    'Regional preferences': 'பிராந்திய விருப்பங்கள்', 'No results found': 'முடிவுகள் இல்லை',
    'Loading…': 'ஏற்றப்படுகிறது…', 'Try again': 'மீண்டும் முயற்சிக்க',
  },
  te: {
    'All Documents': 'అన్ని పత్రాలు', 'Expiry Tracker': 'గడువు ట్రాకర్', 'Shared Links': 'భాగస్వామ్య లింకులు',
    'Security & Compliance': 'భద్రత మరియు అనుకూలత', 'Profile photo': 'ప్రొఫైల్ ఫోటో',
    'Personal information': 'వ్యక్తిగత సమాచారం', 'Display language': 'ప్రదర్శన భాష',
    'Country or region': 'దేశం లేదా ప్రాంతం', 'Time zone': 'సమయ మండలం', 'Date format': 'తేదీ ఫార్మాట్',
    'First day of week': 'వారంలో మొదటి రోజు', 'Save preferences': 'ప్రాధాన్యతలను భద్రపరచండి',
    'Regional preferences': 'ప్రాంతీయ ప్రాధాన్యతలు', 'No results found': 'ఫలితాలు లేవు',
    'Loading…': 'లోడ్ అవుతోంది…', 'Try again': 'మళ్లీ ప్రయత్నించండి',
  },
  mr: {
    'All Documents': 'सर्व कागदपत्रे', 'Expiry Tracker': 'मुदत ट्रॅकर', 'Shared Links': 'शेअर केलेल्या लिंक',
    'Security & Compliance': 'सुरक्षा व अनुपालन', 'Profile photo': 'प्रोफाइल फोटो',
    'Personal information': 'वैयक्तिक माहिती', 'Display language': 'प्रदर्शन भाषा',
    'Country or region': 'देश किंवा प्रदेश', 'Time zone': 'वेळ क्षेत्र', 'Date format': 'तारीख फॉर्मेट',
    'First day of week': 'आठवड्याचा पहिला दिवस', 'Save preferences': 'पसंती जतन करा',
    'Regional preferences': 'प्रादेशिक पसंती', 'No results found': 'कोणतेही निकाल आढळले नाहीत',
    'Loading…': 'लोड होत आहे…', 'Try again': 'पुन्हा प्रयत्न करा',
  },
}

// Word substitutions keep the rest of the interface translated without having
// to list every sentence. Keys are lower-case English words.
const WORDS = {
  hi: {
    dashboard:'डैशबोर्ड', documents:'दस्तावेज़', document:'दस्तावेज़', categories:'श्रेणियाँ', category:'श्रेणी',
    upload:'अपलोड', expiry:'समाप्ति', expired:'समाप्त', expiring:'समाप्त हो रहा', valid:'मान्य',
    tracker:'ट्रैकर', shared:'साझा', links:'लिंक', link:'लिंक', versions:'संस्करण', team:'टीम',
    trash:'ट्रैश', settings:'सेटिंग्स', profile:'प्रोफ़ाइल', account:'खाता', billing:'बिलिंग',
    plan:'योजना', storage:'स्टोरेज', integrations:'एकीकरण', api:'एपीआई', keys:'कुंजियाँ',
    webhooks:'वेबहुक', appearance:'रूप', language:'भाषा', region:'क्षेत्र', security:'सुरक्षा',
    compliance:'अनुपालन', notifications:'सूचनाएँ', notification:'सूचना', search:'खोजें',
    save:'सहेजें', cancel:'रद्द करें', apply:'लागू करें', back:'वापस', close:'बंद करें',
    create:'बनाएँ', delete:'हटाएँ', remove:'निकालें', edit:'संपादित करें', rename:'नाम बदलें',
    download:'डाउनलोड', open:'खोलें', view:'देखें', manage:'प्रबंधित करें', connect:'कनेक्ट करें',
    disconnect:'डिस्कनेक्ट करें', soon:'जल्द', upcoming:'आगामी', current:'वर्तमान', active:'सक्रिय',
    status:'स्थिति', name:'नाम', date:'तारीख', size:'आकार', days:'दिन', used:'उपयोग', left:'शेष',
    total:'कुल', available:'उपलब्ध', file:'फ़ाइल', files:'फ़ाइलें', folder:'फ़ोल्डर', folders:'फ़ोल्डर',
    members:'सदस्य', member:'सदस्य', owner:'मालिक', admin:'प्रशासक', editor:'संपादक', viewer:'दर्शक',
    permissions:'अनुमतियाँ', loading:'लोड हो रहा है', error:'त्रुटि', success:'सफलता',
    theme:'थीम', light:'लाइट', dark:'डार्क', system:'सिस्टम', recent:'हाल', activity:'गतिविधि',
    added:'जोड़ा गया', recent_activity:'हाल की गतिविधि', search_results:'खोज परिणाम',
    file_type:'फ़ाइल प्रकार', file_name:'फ़ाइल नाम', description:'विवरण', password:'पासवर्ड',
    email:'ईमेल', sign_in:'साइन इन', sign_out:'साइन आउट', sign_up:'साइन अप', continue:'जारी रखें',
    next:'अगला', previous:'पिछला', done:'पूर्ण', yes:'हाँ', no:'नहीं', all:'सभी', filter:'फ़िल्टर',
    preview:'पूर्वावलोकन', reset:'रीसेट', zoom:'ज़ूम', rotate:'घुमाएँ', crop:'क्रॉप',
    square:'वर्ग', circle:'वृत्त', photos:'फ़ोटो', photo:'फ़ोटो', browse:'ब्राउज़ करें',
    device:'डिवाइस', camera:'कैमरा', url:'यूआरएल', drag:'खींचें', drop:'छोड़ें', image:'छवि',
    billing_email:'बिलिंग ईमेल', invoices:'चालान', preferences:'प्राथमिकताएँ',
    capacity:'क्षमता', shared_links:'साझा लिंक', storage_used:'उपयोग किया गया स्टोरेज',
  },
  gu: {
    dashboard:'ડેશબોર્ડ', documents:'દસ્તાવેજો', document:'દસ્તાવેજ', categories:'શ્રેણીઓ', category:'શ્રેણી',
    upload:'અપલોડ', expiry:'સમાપ્તિ', expired:'સમાપ્ત', expiring:'સમાપ્ત થઈ રહ્યું', valid:'માન્ય',
    tracker:'ટ્રેકર', shared:'શેર કરેલ', links:'લિંક્સ', link:'લિંક', versions:'સંસ્કરણો', team:'ટીમ',
    trash:'ટ્રેશ', settings:'સેટિંગ્સ', profile:'પ્રોફાઇલ', account:'એકાઉન્ટ', billing:'બિલિંગ',
    plan:'યોજના', storage:'સ્ટોરેજ', integrations:'એકીકરણ', api:'API', keys:'કી',
    webhooks:'વેબહુક્સ', appearance:'દેખાવ', language:'ભાષા', region:'પ્રદેશ', security:'સુરક્ષા',
    compliance:'અનુપાલન', notifications:'સૂચનાઓ', notification:'સૂચના', search:'શોધો',
    save:'સાચવો', cancel:'રદ કરો', apply:'લાગુ કરો', back:'પાછળ', close:'બંધ કરો',
    create:'બનાવો', delete:'કાઢી નાખો', remove:'દૂર કરો', edit:'સંપાદિત કરો', rename:'નામ બદલો',
    download:'ડાઉનલોડ', open:'ખોલો', view:'જુઓ', manage:'વ્યવસ્થાપન', connect:'કનેક્ટ કરો',
    disconnect:'ડિસ્કનેક્ટ કરો', soon:'ટૂંક સમયમાં', upcoming:'આગામી', current:'વર્તમાન', active:'સક્રિય',
    status:'સ્થિતિ', name:'નામ', date:'તારીખ', size:'કદ', days:'દિવસ', used:'વપરાયેલ', left:'બાકી',
    total:'કુલ', available:'ઉપલબ્ધ', file:'ફાઇલ', files:'ફાઇલ્સ', folder:'ફોલ્ડર', folders:'ફોલ્ડર',
    members:'સભ્યો', member:'સભ્ય', owner:'માલિક', admin:'વહીવટદાર', editor:'સંપાદક', viewer:'દર્શક',
    permissions:'પરવાનગીઓ', loading:'લોડ થઈ રહ્યું છે', error:'ભૂલ', success:'સફળતા',
    theme:'થીમ', light:'લાઇટ', dark:'ડાર્ક', system:'સિસ્ટમ', recent:'તાજેતર', activity:'પ્રવૃત્તિ',
    added:'ઉમેર્યું', search_results:'શોધ પરિણામો', file_type:'ફાઇલ પ્રકાર', file_name:'ફાઇલ નામ',
    description:'વર્ણન', password:'પાસવર્ડ', email:'ઈમેલ', sign_in:'સાઇન ઇન', sign_out:'સાઇન આઉટ',
    sign_up:'સાઇન અપ', continue:'ચાલુ રાખો', next:'આગળ', previous:'પાછળ', done:'પૂર્ણ',
    yes:'હા', no:'ના', all:'બધા', filter:'ફિલ્ટર', preview:'પૂર્વાવલોકન', reset:'રીસેટ',
    zoom:'ઝૂમ', rotate:'ફેરવો', crop:'ક્રોપ', square:'ચોરસ', circle:'ગોળ',
    photos:'ફોટા', photo:'ફોટો', browse:'બ્રાઉઝ કરો', device:'ડિવાઇસ', camera:'કેમેરા',
    url:'URL', drag:'ખેંચો', drop:'છોડો', image:'છબી', preferences:'પસંદગીઓ',
  },
  bn: {
    dashboard:'ড্যাশবোর্ড', documents:'নথি', document:'নথি', categories:'বিভাগ', category:'বিভাগ',
    upload:'আপলোড', expiry:'মেয়াদ', expired:'মেয়াদোত্তীর্ণ', expiring:'মেয়াদ শেষ হচ্ছে', valid:'বৈধ',
    tracker:'ট্র্যাকার', shared:'শেয়ার করা', links:'লিংক', link:'লিংক', versions:'সংস্করণ', team:'দল',
    trash:'ট্র্যাশ', settings:'সেটিংস', profile:'প্রোফাইল', account:'অ্যাকাউন্ট', billing:'বিলিং',
    plan:'পরিকল্পনা', storage:'স্টোরেজ', integrations:'ইন্টিগ্রেশন', api:'API', keys:'কী',
    webhooks:'ওয়েবহুক', appearance:'চেহারা', language:'ভাষা', region:'অঞ্চল', security:'নিরাপত্তা',
    compliance:'সম্মতি', notifications:'বিজ্ঞপ্তি', notification:'বিজ্ঞপ্তি', search:'খুঁজুন',
    save:'সংরক্ষণ', cancel:'বাতিল', apply:'প্রয়োগ', back:'পিছনে', close:'বন্ধ',
    create:'তৈরি', delete:'মুছুন', remove:'সরান', edit:'সম্পাদনা', rename:'নাম বদলান',
    download:'ডাউনলোড', open:'খুলুন', view:'দেখুন', manage:'ব্যবস্থাপনা', connect:'সংযোগ',
    disconnect:'সংযোগ বিচ্ছিন্ন', soon:'শীঘ্রই', upcoming:'আসন্ন', current:'বর্তমান', active:'সক্রিয়',
    status:'অবস্থা', name:'নাম', date:'তারিখ', size:'আকার', days:'দিন', used:'ব্যবহৃত', left:'বাকি',
    total:'মোট', available:'উপলব্ধ', file:'ফাইল', files:'ফাইল', folder:'ফোল্ডার', folders:'ফোল্ডার',
    members:'সদস্য', member:'সদস্য', owner:'মালিক', admin:'প্রশাসক', editor:'সম্পাদক', viewer:'দর্শক',
    permissions:'অনুমতি', loading:'লোড হচ্ছে', error:'ত্রুটি', success:'সফল',
    theme:'থিম', light:'হালকা', dark:'অন্ধকার', system:'সিস্টেম', recent:'সাম্প্রতিক', activity:'কার্যকলাপ',
    added:'যোগ করা', search_results:'অনুসন্ধান ফলাফল', file_type:'ফাইলের ধরন', file_name:'ফাইলের নাম',
    description:'বিবরণ', password:'পাসওয়ার্ড', email:'ইমেইল', sign_in:'সাইন ইন', sign_out:'সাইন আউট',
    sign_up:'সাইন আপ', continue:'চালিয়ে যান', next:'পরবর্তী', previous:'আগের', done:'সম্পন্ন',
    yes:'হ্যাঁ', no:'না', all:'সব', filter:'ফিল্টার', preview:'পূর্বরূপ', reset:'রিসেট',
    zoom:'জুম', rotate:'ঘোরান', crop:'ক্রপ', square:'বর্গ', circle:'বৃত্ত',
    photos:'ছবি', photo:'ছবি', browse:'ব্রাউজ', device:'ডিভাইস', camera:'ক্যামেরা',
    url:'URL', drag:'টানুন', drop:'ছেড়ে দিন', image:'ছবি', preferences:'পছন্দ',
  },
  ta: {
    dashboard:'டேஷ்போர்டு', documents:'ஆவணங்கள்', document:'ஆவணம்', categories:'வகைகள்', category:'வகை',
    upload:'பதிவேற்றம்', expiry:'காலாவதி', expired:'காலாவதியானது', expiring:'காலாவதியாகிறது', valid:'செல்லுபடியாகும்',
    tracker:'டிராக்கர்', shared:'பகிரப்பட்ட', links:'இணைப்புகள்', link:'இணைப்பு', versions:'பதippுகள்', team:'குழு',
    trash:'குப்பை', settings:'அமைப்புகள்', profile:'சுயவிவரம்', account:'கணக்கு', billing:'பில்',
    plan:'திட்டம்', storage:'சேமிப்பு', integrations:'ஒருங்கிணைப்புகள்', api:'API', keys:'விசைகள்',
    webhooks:'வெப்ஹுக்குகள்', appearance:'தோற்றம்', language:'மொழி', region:'பகுதி', security:'பாதுகாப்பு',
    compliance:'இணக்கம்', notifications:'அறிவிப்புகள்', notification:'அறிவிப்பு', search:'தேடு',
    save:'சேமி', cancel:'ரத்து', apply:'பயன்படுத்து', back:'பின்', close:'மூடு',
    create:'உருவாக்கு', delete:'நீக்கு', remove:'அகற்று', edit:'திருத்து', rename:'பெயர் மாற்று',
    download:'பதிவிறக்கு', open:'திற', view:'காண்', manage:'நிர்வகி', connect:'இணை',
    disconnect:'துண்டி', soon:'விரைவில்', upcoming:'வரும்', current:'தற்போதைய', active:'செயலில்',
    status:'நிலை', name:'பெயர்', date:'தேதி', size:'அளவு', days:'நாட்கள்', used:'பயன்படுத்தப்பட்டது', left:'மீதம்',
    total:'மொத்தம்', available:'கிடைக்கும்', file:'கோப்பு', files:'கோப்புகள்', folder:'கோப்புறை', folders:'கோப்புறைகள்',
    members:'உறுப்பினர்கள்', member:'உறுப்பினர்', owner:'உரிமையாளர்', admin:'நிர்வாகி', editor:'திருத்துநர்', viewer:'பார்வையாளர்',
    permissions:'அனுமதிகள்', loading:'ஏற்றப்படுகிறது', error:'பிழை', success:'வெற்றி',
    theme:'தீம்', light:'ஒளி', dark:'இருள்', system:'அமைப்பு', recent:'சமீபத்திய', activity:'செயல்பாடு',
    added:'சேர்க்கப்பட்டது', search_results:'தேடல் முடிவுகள்', file_type:'கோப்பு வகை', file_name:'கோப்பு பெயர்',
    description:'விளக்கம்', password:'கடவுச்சொல்', email:'மின்னஞ்சல்', sign_in:'உள்நுழை', sign_out:'வெளியேறு',
    sign_up:'பதிவு செய்', continue:'தொடர்க', next:'அடுத்து', previous:'முந்தைய', done:'முடிந்தது',
    yes:'ஆம்', no:'இல்லை', all:'அனைத்தும்', filter:'வடிகட்டி', preview:'முன்னோட்டம்', reset:'மீட்டமை',
    zoom:'பெரிதாக்கு', rotate:'சுழற்று', crop:'வெட்டு', square:'சதுரம்', circle:'வட்டம்',
    photos:'படங்கள்', photo:'படம்', browse:'உலாவு', device:'சாதனம்', camera:'கேமரா',
    url:'URL', drag:'இழுக்க', drop:'விடு', image:'படம்', preferences:'விருப்பங்கள்',
  },
  te: {
    dashboard:'డ్యాష్ బోర్డ్', documents:'పత్రాలు', document:'పత్రం', categories:'వర్గాలు', category:'వర్గం',
    upload:'అప్ లోడ్', expiry:'గడువు', expired:'గడువు ముగిసింది', expiring:'గడువు ముగుస్తోంది', valid:'చెల్లుబాటు',
    tracker:'ట్రాకర్', shared:'భాగస్వామ్య', links:'లింకులు', link:'లింకు', versions:'వెర్షన్లు', team:'బృందం',
    trash:'ట్రాష్', settings:'సెట్టింగులు', profile:'ప్రొఫైల్', account:'ఖాతా', billing:'బిల్లింగ్',
    plan:'ప్లాన్', storage:'స్టోరేజ్', integrations:'ఇంటిగ్రేషన్లు', api:'API', keys:'కీలు',
    webhooks:'వెబ్ హుక్స్', appearance:'రూపం', language:'భాష', region:'ప్రాంతం', security:'భద్రత',
    compliance:'అనుకూలత', notifications:'సూచనలు', notification:'సూచన', search:'వెతకండి',
    save:'భద్రపరచు', cancel:'రద్దు', apply:'వర్తింపజేయు', back:'వెనుక', close:'మూసివేయి',
    create:'సృష్టించు', delete:'తొలగించు', remove:'తీసివేయి', edit:'సవరించు', rename:'పేరు మార్చు',
    download:'డౌన్ లోడ్', open:'తెరవు', view:'చూపు', manage:'నిర్వహించు', connect:'కనెక్ట్',
    disconnect:'డిస్ కనెక్ట్', soon:'త్వరలో', upcoming:'రాబోయే', current:'ప్రస్తుత', active:'చురుకుగా',
    status:'స్థితి', name:'పేరు', date:'తేదీ', size:'పరిమాణం', days:'రోజులు', used:'ఉపయోగించిన', left:'మిగిలిన',
    total:'మొత్తం', available:'అందుబాటులో', file:'ఫైల్', files:'ఫైళ్లు', folder:'ఫోల్డర్', folders:'ఫోల్డర్లు',
    members:'సభ్యులు', member:'సభ్యుడు', owner:'యజమాని', admin:'నిర్వాహకుడు', editor:'సంపాదకుడు', viewer:'వీక్షకుడు',
    permissions:'అనుమతులు', loading:'లోడ్ అవుతోంది', error:'లోపం', success:'విజయం',
    theme:'థీమ్', light:'లైట్', dark:'డార్క్', system:'సిస్టమ్', recent:'ఇటీవలి', activity:'కార్యకలాపం',
    added:'జోడించిన', search_results:'శోధన ఫలితాలు', file_type:'ఫైల్ రకం', file_name:'ఫైల్ పేరు',
    description:'వివరణ', password:'పాస్ వర్డ్', email:'ఇమెయిల్', sign_in:'సైన్ ఇన్', sign_out:'సైన్ అవుట్',
    sign_up:'సైన్ అప్', continue:'కొనసాగించు', next:'తదుపరి', previous:'మునుపటి', done:'పూర్తి',
    yes:'అవును', no:'కాదు', all:'అన్నీ', filter:'ఫిల్టర్', preview:'ప్రివ్యూ', reset:'రీసెట్',
    zoom:'జూమ్', rotate:'తిప్పు', crop:'క్రాప్', square:'చదరంగం', circle:'వృత్తం',
    photos:'ఫోటోలు', photo:'ఫోటో', browse:'బ్రౌజ్', device:'పరికరం', camera:'కెమెరా',
    url:'URL', drag:'లాగు', drop:'వదలు', image:'చిత్రం', preferences:'ప్రాధాన్యతలు',
  },
  mr: {
    dashboard:'डॅशबोर्ड', documents:'कागदपत्रे', document:'कागदपत्र', categories:'श्रेणी', category:'श्रेणी',
    upload:'अपलोड', expiry:'मुदत', expired:'मुदत संपली', expiring:'मुदत संपत आहे', valid:'वैध',
    tracker:'ट्रॅकर', shared:'शेअर केलेले', links:'लिंक', link:'लिंक', versions:'आवृत्त्या', team:'संघ',
    trash:'ट्रॅश', settings:'सेटिंग्ज', profile:'प्रोफाइल', account:'खाते', billing:'बिलिंग',
    plan:'योजना', storage:'स्टोरेज', integrations:'एकीकरणे', api:'API', keys:'कळा',
    webhooks:'वेबहुक्स', appearance:'देखावा', language:'भाषा', region:'प्रदेश', security:'सुरक्षा',
    compliance:'अनुपालन', notifications:'सूचना', notification:'सूचना', search:'शोधा',
    save:'जतन करा', cancel:'रद्द करा', apply:'लागू करा', back:'मागे', close:'बंद करा',
    create:'तयार करा', delete:'हटवा', remove:'काढा', edit:'संपादित करा', rename:'नाव बदला',
    download:'डाउनलोड', open:'उघडा', view:'पहा', manage:'व्यवस्थापित करा', connect:'कनेक्ट करा',
    disconnect:'डिस्कनेक्ट करा', soon:'लवकरच', upcoming:'आगामी', current:'वर्तमान', active:'सक्रिय',
    status:'स्थिती', name:'नाव', date:'तारीख', size:'आकार', days:'दिवस', used:'वापरलेले', left:'उरलेले',
    total:'एकूण', available:'उपलब्ध', file:'फाइल', files:'फाइल्स', folder:'फोल्डर', folders:'फोल्डर',
    members:'सदस्य', member:'सदस्य', owner:'मालक', admin:'प्रशासक', editor:'संपादक', viewer:'दर्शक',
    permissions:'परवानगी', loading:'लोड होत आहे', error:'त्रुटी', success:'यश',
    theme:'थीम', light:'लाइट', dark:'डार्क', system:'सिस्टम', recent:'नुकतेच', activity:'क्रियाकलाप',
    added:'जोडले', search_results:'शोध निकाल', file_type:'फाइल प्रकार', file_name:'फाइल नाव',
    description:'वर्णन', password:'पासवर्ड', email:'ईमेल', sign_in:'साइन इन', sign_out:'साइन आउट',
    sign_up:'साइन अप', continue:'चालू ठेवा', next:'पुढे', previous:'मागे', done:'पूर्ण',
    yes:'हो', no:'नाही', all:'सर्व', filter:'फिल्टर', preview:'पूर्वावलोकन', reset:'रीसेट',
    zoom:'झूम', rotate:'फिरवा', crop:'क्रॉप', square:'चौरस', circle:'गोल',
    photos:'फोटो', photo:'फोटो', browse:'ब्राउज करा', device:'डिव्हाइस', camera:'कॅमेरा',
    url:'URL', drag:'खेचा', drop:'सोडा', image:'प्रतिमा', preferences:'पसंती',
  },
}

const GREETINGS = {
  hi: { 'Good Morning': 'सुप्रभात', 'Good Afternoon': 'नमस्कार', 'Good Evening': 'शुभ संध्या', 'Good Night': 'शुभ रात्रि' },
  gu: { 'Good Morning': 'સુપ્રભાત', 'Good Afternoon': 'નમસ્તે', 'Good Evening': 'શુભ સાંજ', 'Good Night': 'શુભ રાત્રિ' },
  bn: { 'Good Morning': 'শুভ সকাল', 'Good Afternoon': 'শুভ দুপুর', 'Good Evening': 'শুভ সন্ধ্যা', 'Good Night': 'শুভ রাত্রি' },
  ta: { 'Good Morning': 'காலை வணக்கம்', 'Good Afternoon': 'மதிய வணக்கம்', 'Good Evening': 'மாலை வணக்கம்', 'Good Night': 'இரவு வணக்கம்' },
  te: { 'Good Morning': 'శుభోదయం', 'Good Afternoon': 'శుభ మధ్యాహ్నం', 'Good Evening': 'శుభ సాయంత్రం', 'Good Night': 'శుభ రాత్రి' },
  mr: { 'Good Morning': 'शुभ सकाळ', 'Good Afternoon': 'शुभ दुपारी', 'Good Evening': 'शुभ संध्या', 'Good Night': 'शुभ रात्री' },
}

function translateText(text, language) {
  const code = LANGUAGE_CODES[language] || 'en'
  if (!text || !PHRASES[code] && !WORDS[code]) return text
  const leading = text.match(/^\s*/)?.[0] || ''
  const trailing = text.match(/\s*$/)?.[0] || ''
  const core = text.slice(leading.length, text.length - trailing.length)
  if (!core) return text
  const phrase = PHRASES[code]?.[core]
  if (phrase) return leading + phrase + trailing
  for (const [english, translated] of Object.entries(GREETINGS[code] || {})) {
    if (core.startsWith(english)) return leading + translated + core.slice(english.length) + trailing
  }
  const words = WORDS[code]
  if (!words) return text
  const converted = core.replace(/[A-Za-z][A-Za-z'’]*/g, (word) => {
    const found = words[word.toLowerCase()]
    if (!found) return word
    if (word[0] === word[0].toUpperCase()) return found.charAt(0).toUpperCase() + found.slice(1)
    return found
  })
  return leading + converted + trailing
}

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt']
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'OPTION', 'SELECT'])

const LanguageContext = createContext(null)

function readLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (LANGUAGES.includes(saved)) return saved
  } catch {
    /* ignore */
  }
  return 'English (India)'
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(readLanguage)
  // A selected language is previewed live but is not persisted until Save.
  const [preview, setPreview] = useState(null)
  const activeLanguage = preview || language
  const records = useMemo(() => ({ text: new WeakMap(), attrs: new WeakMap() }), [])

  const applyTo = useCallback(
    (root) => {
      if (!root || root.nodeType !== Node.ELEMENT_NODE) return
      const elements = [root, ...root.querySelectorAll('*')]
      for (const element of elements) {
        if (
          SKIP_TAGS.has(element.tagName) ||
          element.closest('select') ||
          element.closest('[data-no-translate]')
        )
          continue
        for (const name of ATTRS) {
          const value = element.getAttribute?.(name)
          if (!value) continue
          let store = records.attrs.get(element)
          if (!store) {
            store = {}
            records.attrs.set(element, store)
          }
          const previous = store[name]
          const source = previous && previous.rendered === value ? previous.source : value
          const rendered = translateText(source, activeLanguage)
          if (previous?.rendered === rendered) continue
          store[name] = { source, rendered }
          if (rendered !== value) element.setAttribute(name, rendered)
        }
        for (const child of element.childNodes) {
          if (child.nodeType !== Node.TEXT_NODE || !child.nodeValue?.trim()) continue
          const previous = records.text.get(child)
          const source = previous && previous.rendered === child.nodeValue ? previous.source : child.nodeValue
          const rendered = translateText(source, activeLanguage)
          if (previous?.rendered === rendered) continue
          records.text.set(child, { source, rendered })
          if (rendered !== child.nodeValue) child.nodeValue = rendered
        }
      }
    },
    [activeLanguage, records],
  )

  useEffect(() => {
    document.documentElement.lang = LANGUAGE_CODES[activeLanguage] || 'en'
  }, [activeLanguage])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, language)
    } catch {
      /* ignore */
    }
  }, [language])

  useEffect(() => {
    applyTo(document.body)
    // A periodic pass after React renders keeps translated text in sync without
    // observing our own DOM writes (which would cause a feedback loop).
    const timer = window.setInterval(() => applyTo(document.body), 500)
    return () => window.clearInterval(timer)
  }, [applyTo])

  const setLanguage = useCallback((value) => {
    if (LANGUAGES.includes(value)) {
      setLanguageState(value)
      setPreview(null)
    }
  }, [])

  const setPreviewLanguage = useCallback(
    (value) => {
      if (!LANGUAGES.includes(value)) return
      setPreview(value === language ? null : value)
    },
    [language],
  )

  const t = useCallback((text) => translateText(text, activeLanguage), [activeLanguage])

  const value = useMemo(
    () => ({ language, activeLanguage, preview, setLanguage, setPreviewLanguage, t }),
    [language, activeLanguage, preview, setLanguage, setPreviewLanguage, t],
  )
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const value = useContext(LanguageContext)
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider')
  return value
}
