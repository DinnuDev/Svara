/* ==================================================================
   3. REGISTRIES AND SAMPLE DATA
   Languages, models and packs are data. No UI code names a language
   or a model, so new ones can be registered at runtime.
   ================================================================== */
// rate = typical syllables per second in conversational speech (used for timing estimates)
const LANG_SEED = {
  en:{name:'English',native:'English',rate:5.4}, hi:{name:'Hindi',native:'हिन्दी',rate:6.4}, te:{name:'Telugu',native:'తెలుగు',rate:7.2},
  ta:{name:'Tamil',native:'தமிழ்',rate:7.2}, kn:{name:'Kannada',native:'ಕನ್ನಡ',rate:7.2}, ml:{name:'Malayalam',native:'മലയാളം',rate:7.4},
  bn:{name:'Bengali',native:'বাংলা',rate:6.6}, mr:{name:'Marathi',native:'मराठी',rate:6.6}, gu:{name:'Gujarati',native:'ગુજરાતી',rate:6.5},
  pa:{name:'Punjabi',native:'ਪੰਜਾਬੀ',rate:6.2}, es:{name:'Spanish',native:'Español',rate:7.4}, fr:{name:'French',native:'Français',rate:6.8},
  de:{name:'German',native:'Deutsch',rate:5.8}, ja:{name:'Japanese',native:'日本語',rate:7.6}, ko:{name:'Korean',native:'한국어',rate:6.6},
  zh:{name:'Chinese',native:'中文',rate:5.0}, ar:{name:'Arabic',native:'العربية',rate:6.2}
};
const L = id => S.langs[id] || {name:id, native:id, rate:6};

// One 12-line scene, written in every initial language so any source/target pair can be shown.
const SCRIPT = {
hi:['तुम यहाँ क्यों आए हो?','तुमसे एक आख़िरी बार मिलने आया हूँ।','सात साल बाद तुम्हें मेरी याद आई?','याद तो हर रोज़ आती थी, हिम्मत नहीं थी।','भाई साहब, आख़िरी ट्रेन दस मिनट में है।','सुना? तुम्हारे पास दस मिनट हैं।','मैंने वो ख़त कभी नहीं भेजा।','कौन सा ख़त?','जिसमें मैंने सच लिखा था।','गाड़ी आ रही है, पीछे हटिए!','अगर चले गए, तो फिर मत लौटना।','इस बार मैं कहीं नहीं जा रहा।'],
te:['నువ్వు ఇక్కడికి ఎందుకు వచ్చావు?','నిన్ను చివరిసారిగా ఒక్కసారి చూడాలని వచ్చాను.','ఏడేళ్ల తర్వాత నేను గుర్తొచ్చానా?','ప్రతిరోజూ గుర్తొచ్చేదానివి, కానీ నీ ముందుకు రావడానికి నాకు ధైర్యం సరిపోలేదు.','బాబూ, చివరి రైలు పది నిమిషాల్లో ఉంది.','విన్నావా? నీకు పది నిమిషాలు ఉన్నాయి.','ఆ ఉత్తరం నేను ఎప్పుడూ పంపలేదు.','ఏ ఉత్తరం?','నేను నిజం రాసిన ఉత్తరం.','రైలు వస్తోంది, వెనక్కి జరగండి!','వెళ్లిపోతే, మళ్లీ తిరిగి రాకు.','ఈసారి నేను ఎక్కడికీ వెళ్లడం లేదు.'],
ta:['நீ ஏன் இங்கே வந்தாய்?','உன்னைக் கடைசியாக ஒருமுறை பார்க்க வந்தேன்.','ஏழு வருடங்களுக்குப் பிறகு என் ஞாபகம் வந்ததா?','தினமும் ஞாபகம் வரும், ஆனால் தைரியம் இல்லை.','ஐயா, கடைசி ரயில் பத்து நிமிடத்தில் கிளம்பும்.','கேட்டாயா? உனக்குப் பத்து நிமிடம் இருக்கிறது.','அந்தக் கடிதத்தை நான் அனுப்பவே இல்லை.','எந்தக் கடிதம்?','நான் உண்மையை எழுதிய கடிதம்.','ரயில் வருகிறது, பின்னால் தள்ளி நில்லுங்கள்!','போய்விட்டால், மீண்டும் திரும்பி வராதே.','இந்த முறை நான் எங்கும் போகவில்லை.'],
en:['Why have you come here?','I came to see you one last time.','After seven years, you finally remembered me?','I thought of you every day. I just didn’t have the courage.','Sir, the last train leaves in ten minutes.','You heard him. You have ten minutes.','I never sent that letter.','Which letter?','The one where I wrote the truth.','Train’s coming, step back!','If you leave now, don’t ever come back.','This time, I’m not going anywhere.'],
kn:['ನೀನು ಇಲ್ಲಿಗೆ ಯಾಕೆ ಬಂದೆ?','ನಿನ್ನನ್ನು ಕೊನೆಯ ಬಾರಿ ನೋಡಲು ಬಂದೆ.','ಏಳು ವರ್ಷಗಳ ನಂತರ ನನ್ನ ನೆನಪಾಯಿತಾ?','ಪ್ರತಿದಿನ ನೆನಪಾಗುತ್ತಿತ್ತು, ಆದರೆ ಧೈರ್ಯ ಇರಲಿಲ್ಲ.','ಸ್ವಾಮಿ, ಕೊನೆಯ ರೈಲು ಹತ್ತು ನಿಮಿಷದಲ್ಲಿದೆ.','ಕೇಳಿಸಿತಾ? ನಿನಗೆ ಹತ್ತು ನಿಮಿಷ ಇದೆ.','ಆ ಪತ್ರವನ್ನು ನಾನು ಕಳುಹಿಸಲೇ ಇಲ್ಲ.','ಯಾವ ಪತ್ರ?','ನಾನು ಸತ್ಯ ಬರೆದಿದ್ದ ಪತ್ರ.','ರೈಲು ಬರುತ್ತಿದೆ, ಹಿಂದೆ ಸರಿಯಿರಿ!','ಹೋದರೆ, ಮತ್ತೆ ವಾಪಸ್ ಬರಬೇಡ.','ಈ ಸಲ ನಾನು ಎಲ್ಲಿಗೂ ಹೋಗುವುದಿಲ್ಲ.'],
ml:['നീ എന്തിനാണ് ഇവിടെ വന്നത്?','നിന്നെ അവസാനമായി ഒന്നു കാണാൻ വന്നതാണ്.','ഏഴു വർഷത്തിനു ശേഷം എന്നെ ഓർമ്മ വന്നോ?','എന്നും ഓർക്കുമായിരുന്നു, പക്ഷേ ധൈര്യം ഉണ്ടായിരുന്നില്ല.','സാർ, അവസാന ട്രെയിൻ പത്തു മിനിറ്റിനുള്ളിലാണ്.','കേട്ടോ? നിനക്ക് പത്തു മിനിറ്റുണ്ട്.','ആ കത്ത് ഞാൻ ഒരിക്കലും അയച്ചില്ല.','ഏത് കത്ത്?','ഞാൻ സത്യം എഴുതിയ കത്ത്.','ട്രെയിൻ വരുന്നു, പിന്നോട്ട് മാറൂ!','പോയാൽ പിന്നെ തിരിച്ചു വരരുത്.','ഇത്തവണ ഞാൻ എങ്ങോട്ടും പോകുന്നില്ല.'],
bn:['তুমি এখানে কেন এসেছ?','তোমাকে শেষবার দেখতে এসেছি।','সাত বছর পর আমার কথা মনে পড়ল?','রোজই মনে পড়ত, সাহস ছিল না।','দাদা, শেষ ট্রেন দশ মিনিট পরে।','শুনলে? তোমার হাতে দশ মিনিট আছে।','ওই চিঠিটা আমি কখনও পাঠাইনি।','কোন চিঠি?','যেটায় আমি সত্যিটা লিখেছিলাম।','ট্রেন আসছে, পিছিয়ে যান!','চলে গেলে আর ফিরে এসো না।','এবার আমি কোথাও যাচ্ছি না।'],
mr:['तू इथे का आलास?','तुला शेवटचं एकदा भेटायला आलोय.','सात वर्षांनी माझी आठवण आली?','आठवण रोज यायची, हिंमत नव्हती.','साहेब, शेवटची गाडी दहा मिनिटांत आहे.','ऐकलंस? तुझ्याकडे दहा मिनिटं आहेत.','ते पत्र मी कधीच पाठवलं नाही.','कोणतं पत्र?','ज्यात मी खरं लिहिलं होतं.','गाडी येतेय, मागे व्हा!','गेलास तर परत येऊ नकोस.','या वेळी मी कुठेही जात नाहीये.'],
gu:['તું અહીં કેમ આવ્યો છે?','તને છેલ્લી વાર મળવા આવ્યો છું.','સાત વર્ષ પછી મારી યાદ આવી?','યાદ તો રોજ આવતી હતી, હિંમત નહોતી.','ભાઈ, છેલ્લી ટ્રેન દસ મિનિટમાં છે.','સાંભળ્યું? તારી પાસે દસ મિનિટ છે.','એ પત્ર મેં ક્યારેય મોકલ્યો નહીં.','કયો પત્ર?','જેમાં મેં સાચું લખ્યું હતું.','ગાડી આવે છે, પાછળ ખસો!','જો ગયો, તો પાછો ન આવતો.','આ વખતે હું ક્યાંય જતો નથી.'],
pa:['ਤੂੰ ਇੱਥੇ ਕਿਉਂ ਆਇਆ ਹੈਂ?','ਤੈਨੂੰ ਆਖ਼ਰੀ ਵਾਰ ਮਿਲਣ ਆਇਆ ਹਾਂ।','ਸੱਤ ਸਾਲ ਬਾਅਦ ਮੇਰੀ ਯਾਦ ਆਈ?','ਯਾਦ ਤਾਂ ਰੋਜ਼ ਆਉਂਦੀ ਸੀ, ਹਿੰਮਤ ਨਹੀਂ ਸੀ।','ਭਾਈ ਸਾਹਿਬ, ਆਖ਼ਰੀ ਗੱਡੀ ਦਸ ਮਿੰਟ ਵਿੱਚ ਹੈ।','ਸੁਣਿਆ? ਤੇਰੇ ਕੋਲ ਦਸ ਮਿੰਟ ਹਨ।','ਉਹ ਚਿੱਠੀ ਮੈਂ ਕਦੇ ਨਹੀਂ ਭੇਜੀ।','ਕਿਹੜੀ ਚਿੱਠੀ?','ਜਿਸ ਵਿੱਚ ਮੈਂ ਸੱਚ ਲਿਖਿਆ ਸੀ।','ਗੱਡੀ ਆ ਰਹੀ ਹੈ, ਪਿੱਛੇ ਹਟੋ!','ਜੇ ਚਲਾ ਗਿਆ, ਤਾਂ ਮੁੜ ਕੇ ਨਾ ਆਵੀਂ।','ਇਸ ਵਾਰ ਮੈਂ ਕਿਤੇ ਨਹੀਂ ਜਾ ਰਿਹਾ।'],
es:['¿Por qué has venido aquí?','He venido a verte por última vez.','¿Después de siete años te acordaste de mí?','Me acordaba cada día, pero me faltó valor.','Señor, el último tren sale en diez minutos.','¿Lo oíste? Tienes diez minutos.','Nunca envié aquella carta.','¿Qué carta?','La carta en la que escribí la verdad.','¡Viene el tren, atrás!','Si te vas, no vuelvas nunca.','Esta vez no me voy a ninguna parte.'],
fr:['Pourquoi es-tu venu ici ?','Je suis venu te voir une dernière fois.','Au bout de sept ans, tu te souviens de moi ?','J’y pensais chaque jour, je n’avais pas le courage.','Monsieur, le dernier train part dans dix minutes.','Tu as entendu ? Tu as dix minutes.','Je n’ai jamais envoyé cette lettre.','Quelle lettre ?','Celle où j’avais écrit la vérité.','Le train arrive, reculez !','Si tu pars, ne reviens jamais.','Cette fois, je ne vais nulle part.'],
de:['Warum bist du hergekommen?','Ich wollte dich ein letztes Mal sehen.','Nach sieben Jahren fällt dir ein, dass es mich gibt?','Ich habe jeden Tag an dich gedacht. Mir fehlte der Mut.','Mein Herr, der letzte Zug fährt in zehn Minuten.','Gehört? Du hast zehn Minuten.','Den Brief habe ich nie abgeschickt.','Welchen Brief?','Den, in dem ich die Wahrheit schrieb.','Der Zug kommt, zurücktreten!','Wenn du gehst, komm nie wieder.','Diesmal gehe ich nirgendwohin.'],
ja:['どうしてここに来たの？','最後に一度だけ、君に会いに来た。','七年経って、やっと思い出したの？','毎日思い出してた。勇気がなかったんだ。','お客さん、最終列車はあと十分です。','聞いた？あなたには十分しかない。','あの手紙は、結局出さなかった。','どの手紙？','本当のことを書いた手紙だ。','列車が来ます、下がって！','行くなら、もう戻ってこないで。','今度はどこにも行かない。'],
ko:['여긴 왜 왔어?','마지막으로 한 번 보러 왔어.','칠 년 만에 내 생각이 났어?','매일 생각했어. 용기가 없었을 뿐이야.','손님, 막차가 십 분 뒤에 떠납니다.','들었지? 너한테 십 분 있어.','그 편지, 끝내 못 보냈어.','무슨 편지?','진실을 적었던 편지.','기차 들어옵니다, 물러서세요!','가면 다시는 돌아오지 마.','이번엔 아무 데도 안 가.'],
zh:['你为什么来这里？','我来见你最后一面。','过了七年，你才想起我？','我每天都想起你，只是没有勇气。','先生，末班车十分钟后开。','听见了吗？你还有十分钟。','那封信，我一直没寄出去。','哪封信？','我写下真相的那封。','火车来了，请往后退！','你要是走了，就别再回来。','这一次，我哪儿也不去。'],
ar:['لماذا جئت إلى هنا؟','جئت لأراكِ للمرة الأخيرة.','بعد سبع سنوات تذكرتني؟','كنت أتذكرك كل يوم، لكن الشجاعة خانتني.','يا سيدي، القطار الأخير بعد عشر دقائق.','هل سمعت؟ لديك عشر دقائق.','لم أرسل تلك الرسالة أبدًا.','أي رسالة؟','التي كتبت فيها الحقيقة.','القطار قادم، ارجعوا إلى الخلف!','إن رحلت، فلا تعد أبدًا.','هذه المرة لن أذهب إلى أي مكان.']
};
// Alternative renderings: [shorter for lip sync, more formal]
const ALTS = {
te:[['ఎందుకు వచ్చావు ఇక్కడికి?','మీరు ఇక్కడికి ఎందుకు వచ్చారు?'],['చివరిసారి నిన్ను చూడాలని వచ్చా.','మిమ్మల్ని చివరిసారిగా కలవడానికి వచ్చాను.'],['ఏడేళ్లకు గుర్తొచ్చానా?','ఏడేళ్ల తర్వాత మీకు నేను గుర్తొచ్చానా?'],['రోజూ గుర్తొచ్చేదానివి, ధైర్యం సరిపోలేదు.','మీరు రోజూ గుర్తొచ్చేవారు, నాకు ధైర్యం లేకపోయింది.'],['బాబూ, పది నిమిషాల్లో చివరి రైలు.','అయ్యా, చివరి రైలు పది నిమిషాల్లో బయలుదేరుతుంది.'],['విన్నావా? పది నిమిషాలే.','విన్నారా? మీకు పది నిమిషాలు ఉన్నాయి.'],['ఆ ఉత్తరం నేను పంపలేదు.','ఆ లేఖను నేను ఎన్నడూ పంపలేదు.'],['ఏది?','ఏ లేఖ?'],['నిజం రాసిన ఉత్తరం.','నేను సత్యం రాసిన లేఖ.'],['రైలు వస్తోంది, జరగండి!','రైలు వస్తోంది, దయచేసి వెనక్కి జరగండి!'],['వెళ్తే, మళ్లీ రాకు.','వెళ్లిపోతే, మళ్లీ తిరిగి రావద్దు.'],['ఈసారి ఎక్కడికీ వెళ్లను.','ఈసారి నేను ఎక్కడికీ వెళ్లడం లేదండి.']],
ta:[['ஏன் வந்தாய்?','நீங்கள் ஏன் இங்கே வந்தீர்கள்?'],['கடைசியாக உன்னைப் பார்க்க வந்தேன்.','உங்களைக் கடைசியாக ஒருமுறை சந்திக்க வந்தேன்.'],['ஏழு வருடம் கழித்து ஞாபகமா?','ஏழு வருடங்களுக்குப் பிறகு என்னை நினைவு வந்ததா?'],['தினமும் நினைத்தேன், தைரியம் இல்லை.','தினமும் உங்களை நினைத்தேன், எனக்குத் தைரியம் இருக்கவில்லை.'],['ஐயா, பத்து நிமிடத்தில் கடைசி ரயில்.','ஐயா, கடைசி ரயில் பத்து நிமிடத்தில் புறப்படும்.'],['கேட்டாயா? பத்து நிமிடம்தான்.','கேட்டீர்களா? உங்களுக்குப் பத்து நிமிடம் இருக்கிறது.'],['அந்தக் கடிதத்தை அனுப்பவில்லை.','அந்தக் கடிதத்தை நான் ஒருபோதும் அனுப்பவில்லை.'],['எது?','எந்தக் கடிதம் அது?'],['உண்மையை எழுதிய கடிதம்.','நான் உண்மையை எழுதியிருந்த கடிதம்.'],['ரயில் வருகிறது, தள்ளுங்கள்!','ரயில் வருகிறது, தயவுசெய்து பின்னால் செல்லுங்கள்!'],['போனால், திரும்ப வராதே.','சென்றுவிட்டால், மீண்டும் வராதீர்கள்.'],['இந்த முறை போக மாட்டேன்.','இந்த முறை நான் எங்கும் செல்லப் போவதில்லை.']],
en:[['Why are you here?','May I ask why you have come here?'],['I had to see you once more.','I have come to see you one final time.'],['Seven years, and now you remember?','After seven years, you have remembered me?'],['Every day. I just wasn’t brave enough.','I thought of you daily, but I lacked the courage.'],['Sir, last train, ten minutes.','Sir, the final train departs in ten minutes.'],['Hear that? Ten minutes.','You heard the gentleman. You have ten minutes.'],['I never sent it. The letter.','I never did send that letter.'],['What letter?','To which letter do you refer?'],['The one with the truth in it.','The letter in which I told the truth.'],['Train’s coming, get back!','The train is approaching. Please stand back!'],['Go now, and don’t come back.','If you leave, please do not return.'],['Not this time. I’m staying.','On this occasion, I am not going anywhere.']]
};
// speaker index, start, duration, emotion, recognition confidence
const SCENE = [[0,6.2,2.0,'Angry',.97],[1,9.4,2.6,'Calm',.96],[0,13.6,2.8,'Sarcastic',.94],[1,17.4,3.4,'Sad',.91],[2,24.8,3.2,'Neutral',.88],[0,29.6,2.6,'Angry',.95],[1,36.5,2.5,'Emotional',.97],[0,39.8,1.1,'Fearful',.93],[1,42.0,2.1,'Emotional',.92],[2,52.4,2.3,'Excited',.74],[0,62.0,2.9,'Angry',.95],[1,68.3,2.7,'Calm',.96]];
const SCENE_LEN = 90;
const SPK_COLORS = ['#d3a765','#cf839c','#8fb36c','#7fa3d8','#c98d6b','#6fb5b0'];

const EMOTIONS = ['Neutral','Happy','Sad','Angry','Fearful','Excited','Calm','Sarcastic','Emotional','Whispering'];
const DELIVERIES = ['Normal','Shouting','Whispering','Soft','Assertive','Dramatic','Conversational'];
const VOICE_DEFAULT = {emotion:'Neutral',delivery:'Conversational',sim:85,emo:60,speed:1,pitch:0,expr:60,accent:'Native target-language',pron:70,pause:0,energy:50,emph:50,breath:20,intens:50,takes:3};

const VOICE_SEED = [
  {id:'v1',name:'Meera',consent:{status:'ok',holder:'Performer release, signed',ref:'REL-2026-014',date:'2026-11-18'},mean:212,min:160,max:330,texture:'Clear, slightly nasal',style:'Measured, clipped endings',accent:'Delhi Hindi',emotion:'Restrained anger, dry sarcasm',secs:48,seed:11},
  {id:'v2',name:'Arjun',consent:{status:'ok',holder:'Performer release, signed',ref:'REL-2026-015',date:'2026-11-18'},mean:118,min:84,max:190,texture:'Warm, husky',style:'Slow, trailing pauses',accent:'Lucknow Hindi',emotion:'Subdued, breath-led',secs:61,seed:22},
  {id:'v3',name:'Station master',consent:{status:'pending',holder:'',ref:'',date:''},mean:138,min:98,max:240,texture:'Rough, projected',style:'Quick announcements',accent:'Bhojpuri-influenced Hindi',emotion:'Neutral to urgent',secs:14,seed:33}
];

/* Candidate engines for the production adapters. Licence and coverage notes come from
   general knowledge at the time of writing: confirm each one before commercial use. */
const IND = ['hi','te','ta','kn','ml','bn','mr','gu','pa'], ALL17 = Object.keys(LANG_SEED);
const MODEL_CATS = ['Speech recognition','Speaker diarization','Voice embedding','Voice cloning','Multilingual TTS','Translation','Forced alignment','Voice conversion','Source separation','Audio enhancement'];
const MODEL_SEED = [
  {id:'fw',cat:0,name:'faster-whisper large-v3',ver:'1.1',gb:3.1,langs:ALL17,lic:'MIT',com:1,vram:'about 5 GB, less with int8',cpu:'Yes, slow',gpu:'CUDA',speed:9,inst:1,use:1,note:'CTranslate2 build of Whisper. No Metal support, so macOS needs CPU or a different adapter.'},
  {id:'wh',cat:0,name:'Whisper large-v3',ver:'20240930',gb:3.1,langs:ALL17,lic:'MIT',com:1,vram:'about 10 GB',cpu:'Yes, very slow',gpu:'CUDA, ROCm, Metal',speed:3,inst:0,note:'Reference implementation. Word timestamps are approximate.'},
  {id:'wx',cat:0,name:'WhisperX',ver:'3.3',gb:3.6,langs:ALL17,lic:'BSD-2-Clause',com:1,vram:'about 8 GB',cpu:'Yes, slow',gpu:'CUDA',speed:8,inst:0,note:'Adds word alignment and speaker labels. Needs a separate alignment model per language; check each Indian language.'},
  {id:'py',cat:1,name:'pyannote speaker diarization',ver:'3.1',gb:0.03,langs:ALL17,lic:'MIT, gated download',com:1,vram:'about 2 GB',cpu:'Yes, slow',gpu:'CUDA, Metal',speed:20,inst:1,use:1,note:'Language independent. Weights need an accepted agreement on Hugging Face, so plan how the app ships them.'},
  {id:'ec',cat:2,name:'ECAPA-TDNN speaker encoder',ver:'1.0',gb:0.08,langs:ALL17,lic:'Apache-2.0',com:1,vram:'about 1 GB',cpu:'Yes, fast',gpu:'CUDA, ROCm, Metal',speed:60,inst:1,use:1,note:'Identifies and compares speakers. It scores similarity; it does not generate a voice.'},
  {id:'f5',cat:3,name:'IndicF5',ver:'1.0',gb:1.4,langs:IND,lic:'MIT',com:1,vram:'about 6 GB',cpu:'Impractical',gpu:'CUDA',speed:1.4,inst:1,use:1,note:'Reference-voice synthesis for Indian languages, including Telugu. Little explicit emotion control: emotion comes from the reference clip.'},
  {id:'xt',cat:3,name:'XTTS v2',ver:'2.0.3',gb:1.9,langs:['en','hi','es','fr','de','ja','ko','zh','ar'],lic:'Coqui Public Model License',com:0,vram:'about 4 GB',cpu:'Yes, slow',gpu:'CUDA',speed:2.5,inst:1,note:'Cross-lingual cloning in 17 languages. Hindi is covered; Telugu, Tamil, Kannada, Malayalam and Bengali are not. The licence is non-commercial.'},
  {id:'ov',cat:3,name:'OpenVoice v2',ver:'2.0',gb:0.4,langs:['en','es','fr','ja','ko','zh'],lic:'MIT',com:1,vram:'about 3 GB',cpu:'Yes',gpu:'CUDA',speed:6,inst:0,note:'Copies tone colour onto a base voice. The converter can follow another TTS engine, but prosody comes from that engine.'},
  {id:'mm',cat:4,name:'MMS-TTS',ver:'1.0',gb:0.15,langs:['en','hi','te','ta','kn','ml','bn','mr','gu','pa','es','fr','de','ko','ar'],lic:'CC BY-NC 4.0',com:0,vram:'about 1 GB',cpu:'Yes, fast',gpu:'CUDA, Metal',speed:30,inst:0,note:'Very wide coverage, one checkpoint per language, one fixed voice each. Needs voice conversion to match a speaker.'},
  {id:'ip',cat:4,name:'Indic Parler-TTS',ver:'1.0',gb:3.7,langs:[...IND,'en'],lic:'Apache-2.0',com:1,vram:'about 6 GB',cpu:'Impractical',gpu:'CUDA',speed:1.2,inst:0,use:0,note:'Emotion and style from a written description. Preset voices only, so it does not clone.'},
  {id:'it',cat:5,name:'IndicTrans2',ver:'1.0',gb:4.4,langs:[...IND,'en'],lic:'MIT',com:1,vram:'about 5 GB',cpu:'Yes, slow',gpu:'CUDA',speed:40,inst:1,use:1,note:'Strong on Indian languages. Sentence level, so context and lip-sync length need a second pass.'},
  {id:'nl',cat:5,name:'NLLB-200 3.3B',ver:'1.0',gb:6.7,langs:ALL17,lic:'CC BY-NC 4.0',com:0,vram:'about 8 GB',cpu:'Yes, slow',gpu:'CUDA',speed:25,inst:1,note:'About 200 languages. The licence is non-commercial.'},
  {id:'sm',cat:5,name:'SeamlessM4T v2 large',ver:'2.0',gb:9.2,langs:ALL17,lic:'CC BY-NC 4.0',com:0,vram:'about 12 GB',cpu:'Impractical',gpu:'CUDA',speed:4,inst:0,note:'Speech and text translation in one model. Speech output uses its own voice, not the speaker’s. Non-commercial.'},
  {id:'mf',cat:6,name:'Montreal Forced Aligner',ver:'3.2',gb:0.2,langs:['en','hi','ta','es','fr','de','ja','ko','zh'],lic:'MIT',com:1,vram:'None',cpu:'Yes',gpu:'Not used',speed:15,inst:1,use:1,note:'Needs an acoustic model and dictionary per language. Telugu may need one trained in-house.'},
  {id:'rv',cat:7,name:'RVC',ver:'2',gb:0.6,langs:ALL17,lic:'MIT',com:1,vram:'about 4 GB',cpu:'Yes, slow',gpu:'CUDA',speed:12,inst:0,note:'Converts any voice to a trained target voice. Needs roughly ten minutes of clean speech per speaker.'},
  {id:'dm',cat:8,name:'Demucs htdemucs',ver:'4.0',gb:0.3,langs:ALL17,lic:'MIT',com:1,vram:'about 4 GB',cpu:'Yes',gpu:'CUDA, Metal',speed:7,inst:1,use:1,note:'Trained on songs: splits voice from the rest, but does not separate music from sound effects.'},
  {id:'df',cat:9,name:'DeepFilterNet 3',ver:'0.5.6',gb:0.01,langs:ALL17,lic:'MIT or Apache-2.0',com:1,vram:'None',cpu:'Yes, real time',gpu:'Not needed',speed:35,inst:1,use:1,note:'Speech noise reduction with a Rust runtime, which suits the Tauri build.'}
];

// Independent components per language: recognition, translation, voice, alignment, resources
const COMPONENTS = {asr:'Recognition',mt:'Translation',tts:'Voice',align:'Alignment',res:'Text rules'};
const COMP_MB = {asr:310,mt:540,tts:760,align:95,res:24};
function packSeed(){
  const full=['en','hi','te'], P={};
  ALL17.forEach((id,i)=>{const c={};Object.keys(COMPONENTS).forEach((k,j)=>{
      const mb=Math.round(COMP_MB[k]*(.8+hash(i,j)*.5));
      c[k]={mb,st:full.includes(id)||(id==='ta'&&k!=='align')||(id==='es'&&(k==='asr'||k==='mt'))?'installed':'available'}});
    P[id]={ver:'1.'+(1+i%4)+'.0',c,update:id==='hi',clone:IND.includes(id)||['en','es','fr','de','ja','ko','zh','ar'].includes(id),prosody:IND.includes(id)?'Reference clip':'Reference clip, style tags'}});
  P.te.c.align.st='unsupported';
  return P;
}
const FORMATS = ['MP4','MOV','MKV','AVI','WEBM','WAV','MP3','FLAC','AAC','M4A'], AUDIO_EXT = ['WAV','MP3','FLAC','AAC','M4A'];
// Simulated file browser: name, seconds, width x height, fps, channels, sample rate, GB, scene, error
const FAKE_FILES = [
  ['Aakhri_Platform_R1.mov',90,'3840x2160',24,6,48000,4.82,'platform'],['Aakhri_Platform_R1_proxy.mp4',90,'1280x720',24,2,48000,.11,'platform'],
  ['Monsoon_Files_master.mkv',8040,'3840x2160',24,6,48000,58.4,'street'],['Coastal_Kitchen_S02E04.mp4',1520,'1920x1080',25,2,48000,6.3,'kitchen'],
  ['Archive_interview_1998.avi',412,'720x576',25,2,44100,1.9,'hall'],['Keynote_capture.webm',2710,'1920x1080',30,2,48000,2.2,'hall'],
  ['Score_theme_v3.wav',142,'',0,2,48000,.054,''],['Rain_night_loop.flac',60,'',0,2,96000,.021,''],['Voice_reference_Meera.m4a',48,'',0,1,48000,.001,''],
  ['Temp_music.mp3',188,'',0,2,44100,.004,''],['Radio_play_mix.aac',900,'',0,2,48000,.018,''],
  ['Broken_download.mov',0,'',0,0,0,.4,'','The file ends before its index (moov atom). Copy it again from the source drive.'],['Shot_notes.docx',0,'',0,0,0,.001,'','DOCX is not a media format. Use '+FORMATS.join(', ')+'.']
];
const ANALYSIS = ['Media inspection','Audio extraction','Audio decoding','Voice activity detection','Speech recognition','Speaker diarization','Dialogue segmentation','Background audio classification','Language identification','Word-level timestamp alignment','Emotion and vocal delivery analysis'];

/* ---------- Icons ---------- */
const ICON = {
  logo:'<path d="M2 9v-2M5 12V4M8 14V2M11 11V5M14 9V7" stroke="#45b3dc" stroke-width="1.8"/><path d="M8 14V2M11 11V5" stroke="#a986f0" stroke-width="1.8"/>',
  home:'<path d="M2.5 7.5 8 3l5.5 4.5V13h-4V9.5h-3V13h-4z"/>',folder:'<path d="M2 4h4l1.5 1.5H14V13H2z"/>',film:'<path d="M2 3h12v10H2zM5 3v10M11 3v10M2 6.3h3M2 9.7h3M11 6.3h3M11 9.7h3"/>',
  dub:'<path d="M2 4h9M2 8h6M2 12h4M10 9.5v2M12 8v5M14 9.5v2"/>',lang:'<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2.5 4 2.5 6S10 12 8 14c-2-2-2.5-4-2.5-6S6 4 8 2z"/>',
  voice:'<rect x="6" y="2" width="4" height="7" rx="2"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5"/>',chip:'<rect x="4" y="4" width="8" height="8"/><path d="M6 4V1.8M10 4V1.8M6 14.2V12M10 14.2V12M4 6H1.8M4 10H1.8M14.2 6H12M14.2 10H12"/>',
  out:'<path d="M8 10V2M5 5l3-3 3 3M3 9v5h10V9"/>',gear:'<path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7"/><circle cx="10.5" cy="4.5" r="1.7"/><circle cx="5.5" cy="11.5" r="1.7"/>',
  get:'<path d="M8 2.500v7.500M4.800 7 8 10.200 11.200 7M3 13.500h10"/>',side:'<rect x="2" y="3" width="12" height="10"/><path d="M6 3v10"/>',play:'<path class="f" d="M4.5 2.5v11l9-5.5z"/>',pause:'<path class="f" d="M4 3h3v10H4zM9 3h3v10H9z"/>',stop:'<path class="f" d="M3.5 3.5h9v9h-9z"/>',fwd:'<path class="f" d="M3 3v10l6-5zM10.5 3H12v10h-1.5z"/>',back:'<path class="f" d="M13 3v10L7 8zM4 3h1.5v10H4z"/>',start:'<path d="M4 3v10"/><path class="f" d="M13 3v10L6 8z"/>',end:'<path d="M12 3v10"/><path class="f" d="M3 3v10l7-5z"/>',
  full:'<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',fit:'<rect x="2.5" y="4" width="11" height="8"/><path d="M5 8h6"/>',undo:'<path d="M3 6h6.5a3.5 3.5 0 0 1 0 7H6M3 6l3-3M3 6l3 3"/>',redo:'<path d="M13 6H6.500a3.500 3.500 0 0 0 0 7H10M13 6l-3-3M13 6l-3 3"/>',
  save:'<path d="M2.500 2.500h9l2 2v9h-11zM5 2.500v4h5v-4M5 13.500V9.500h6v4"/>',plus:'<path d="M8 3v10M3 8h10"/>',minus:'<path d="M3 8h10"/>',x:'<path d="M4 4l8 8M12 4l-8 8"/>',check:'<path d="M3 8.500l3.500 3.500L13 4.500"/>',
  arrow:'<path class="f" d="M4 2l8.500 6.500-4 .6L6.300 13z"/>',blade:'<path d="M8 2v12M4 5.500 8 2l4 3.500"/>',split:'<path d="M8 2v12M5 5H2v6h3M11 5h3v6h-3"/>',dup:'<path d="M5.500 5.500h8v8h-8zM10.500 5.500v-3h-8v8h3"/>',trash:'<path d="M2.500 4h11M6 4V2.500h4V4M4 4l.7 9.500h6.600L12 4"/>',magnet:'<path d="M3 2.500v5a5 5 0 0 0 10 0v-5h-3v5a2 2 0 0 1-4 0v-5zM3 5h3M10 5h3"/>',
  lock:'<rect x="3.500" y="7" width="9" height="6.500"/><path d="M5.500 7V5a2.500 2.500 0 0 1 5 0v2"/>',eye:'<path d="M1.500 8S4 3.800 8 3.800 14.500 8 14.500 8 12 12.200 8 12.200 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="1.800"/>',more:'<path class="f" d="M3 7h2v2H3zM7 7h2v2H7zM11 7h2v2h-2z"/>',down:'<path d="M4 6l4 4 4-4"/>',right:'<path d="M6 4l4 4-4 4"/>',
  spark:'<path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.800 1.800M10.200 10.200 12 12M12 4l-1.800 1.800M5.800 10.200 4 12"/>',warn:'<path d="M8 2.500 14 13H2zM8 6.500v3M8 11.200v.1"/>',info:'<circle cx="8" cy="8" r="6"/><path d="M8 7.200v3.600M8 5v.1"/>',search:'<circle cx="7" cy="7" r="4"/><path d="M10 10l3.500 3.500"/>',mix:'<path d="M4 2v12M8 2v12M12 2v12"/><path class="f" d="M2.500 9h3v2h-3zM6.500 4h3v2h-3zM10.500 7h3v2h-3z"/>',
  follow:'<path d="M2 8h8M7 5l3 3-3 3M13 3v10"/>',users:'<circle cx="6" cy="5.500" r="2.500"/><path d="M1.500 13.500c0-3 2-4.500 4.500-4.500s4.500 1.500 4.500 4.500M10.500 3.200a2.500 2.500 0 0 1 0 4.600M12 9.500c1.500.6 2.500 2 2.500 4"/>',compare:'<path d="M2 3h5v10H2zM9 3h5v10H9z"/>',refresh:'<path d="M13 8a5 5 0 1 1-1.500-3.500M13 2.500v3h-3"/>',list:'<path d="M5.500 4H14M5.500 8H14M5.500 12H14M2 4h.1M2 8h.1M2 12h.1"/>',shield:'<path d="M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4zM5.800 8l1.600 1.600L10.500 6.500"/>'
};
const ico = n => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]||''}</svg>`;
