// Original lyric phrase banks for the offline lyric helper. Written for SwaraSense; no lines are taken
// from existing songs. Each entry is [Tanglish, Tamil script, English]. Slots: {a} a word of address,
// {n} a theme word, {p} a place, {t} a time. Tamil lines use everyday spoken forms, as film songs do;
// they should still be checked by a native speaker before release.

export type Role = 'chant' | 'hook' | 'image' | 'address' | 'memory' | 'promise' | 'question' | 'boast' | 'rap';
export type Tri = [string, string, string];
export type ThemeId = 'love' | 'heartbreak' | 'mass' | 'dance' | 'friendship' | 'motivation';

export interface Theme {
  id: ThemeId;
  name: string;
  blurb: string;
  fill: { a: Tri[]; n: Tri[]; p: Tri[]; t: Tri[] };
  lines: Partial<Record<Role, Tri[]>>;
}

export const THEMES: Record<ThemeId, Theme> = {
  love: {
    id: 'love', name: 'Love', blurb: 'First love, longing looks, promises',
    fill: {
      a: [['anbe', 'அன்பே', 'my love'], ['kanmani', 'கண்மணி', 'darling'], ['uyire', 'உயிரே', 'my life'], ['chellame', 'செல்லமே', 'sweetheart'], ['penne', 'பெண்ணே', 'girl'], ['azhage', 'அழகே', 'beautiful']],
      n: [['kaadhal', 'காதல்', 'love'], ['kanavu', 'கனவு', 'a dream'], ['nilavu', 'நிலவு', 'moonlight'], ['punnagai', 'புன்னகை', 'a smile'], ['mazhai', 'மழை', 'rain'], ['kavidhai', 'கவிதை', 'a poem'], ['vaanavil', 'வானவில்', 'a rainbow'], ['isai', 'இசை', 'music']],
      p: [['kadal karaiyil', 'கடல் கரையில்', 'by the sea'], ['theru munaiyil', 'தெரு முனையில்', 'at the corner'], ['maadiyil', 'மாடியில்', 'on the rooftop'], ['bus stop-la', 'பஸ் ஸ்டாப்பில்', 'at the bus stop'], ['kovil vaasalil', 'கோவில் வாசலில்', 'at the temple gate'], ['coffee shop-la', 'காபி ஷாப்பில்', 'in the café']],
      t: [['andhi maalaiyil', 'அந்தி மாலையில்', 'at dusk'], ['nalliravil', 'நள்ளிரவில்', 'at midnight'], ['kaalai veyilil', 'காலை வெயிலில்', 'in the morning sun'], ['mazhai naalil', 'மழை நாளில்', 'on a rainy day'], ['muzhu nilavil', 'முழு நிலவில்', 'under a full moon']],
    },
    lines: {
      chant: [['Unnaale unnaale', 'உன்னாலே உன்னாலே', 'Because of you, because of you'], ['Nee mattum podhum', 'நீ மட்டும் போதும்', 'Only you, only you'], ['Hey {a}, hey {a}', 'ஹே {a}, ஹே {a}', 'Hey {a}, hey {a}'], ['Konjam paaru {a}', 'கொஞ்சம் பாரு {a}', 'Look at me, {a}']],
      hook: [['{t} unnai paarthen, naan {n} aanen', '{t} உன்னைப் பார்த்தேன், நான் {n} ஆனேன்', 'Saw you {t}, I turned into {n}'], ['Un kannil en {n} theriyudhe', 'உன் கண்ணில் என் {n} தெரியுதே', 'I can see {n} in your eyes'], ['{a}, nee illaama naan illai', '{a}, நீ இல்லாம நான் இல்லை', '{a}, without you there is no me'], ['Nenjukkulle {n} pookkudhe', 'நெஞ்சுக்குள்ளே {n} பூக்குதே', "There's {n} blooming in my chest"]],
      image: [['{p} un nizhal vizhundhadhe', '{p} உன் நிழல் விழுந்ததே', 'Your shadow fell {p}'], ['{t} vaanam kooda sirikkudhe', '{t} வானம் கூட சிரிக்குதே', 'Even the sky smiles {t}'], ['Un perai sonnaal mazhai peiyudhe', 'உன் பேரைச் சொன்னால் மழை பெய்யுதே', 'Say your name and the rain begins']],
      address: [['{a}, konjam nillu, oru vaarthai sollu', '{a}, கொஞ்சம் நில்லு, ஒரு வார்த்தை சொல்லு', '{a}, stay a while and say a word'], ['{a}, en kadhai unnodu thodangum', '{a}, என் கதை உன்னோடு தொடங்கும்', '{a}, my story starts with you']],
      memory: [['{p} nee sonna vaarthai innum kaadhil', '{p} நீ சொன்ன வார்த்தை இன்னும் காதில்', 'What you said {p} still rings in my ears'], ['{t} pesiya pechu ellaam nenaivil', '{t} பேசிய பேச்செல்லாம் நினைவில்', 'Every word {t} is still on my mind']],
      promise: [['Kadaisi varai un kaiyai vidamaatten', 'கடைசி வரை உன் கையை விடமாட்டேன்', "I won't let go of your hand till the end"], ['Un sirippukkaaga ulagaiye maatruven', 'உன் சிரிப்புக்காக உலகையே மாற்றுவேன்', "For your smile I'd change the world"]],
      question: [['Idhu kanavaa, illai nijamaa?', 'இது கனவா, இல்லை நிஜமா?', 'Is it a dream or is it real?'], ['{a}, ennai nee ninaippaayaa?', '{a}, என்னை நீ நினைப்பாயா?', '{a}, will you think of me?']],
      rap: [['Morning-la un message, en day-ye full charge', 'காலையில் உன் மெசேஜ், என் நாளே ஃபுல் சார்ஜ்', "Your text at dawn and my whole day's charged"], ['Status-la un photo, scroll panna mudiyala', 'ஸ்டேட்டஸில் உன் போட்டோ, ஸ்க்ரோல் பண்ண முடியல', "Your photo on my status, I can't scroll past"], ['{p} wait panren, time paakkaama', '{p} வெயிட் பண்றேன், டைம் பாக்காம', 'Waiting {p}, not checking the time'], ['Love-u solla bayam, aana kannu sollum ellaam', 'லவ்வு சொல்ல பயம், ஆனா கண்ணு சொல்லும் எல்லாம்', 'Scared to say love, but my eyes say it all']],
    },
  },
  heartbreak: {
    id: 'heartbreak', name: 'Heartbreak (soup)', blurb: 'Love failure, missing someone, getting back up',
    fill: {
      a: [['penne', 'பெண்ணே', 'girl'], ['kaadhale', 'காதலே', 'love'], ['uyire', 'உயிரே', 'my life'], ['nenje', 'நெஞ்சே', 'my heart']],
      n: [['kanneer', 'கண்ணீர்', 'tears'], ['nenaivu', 'நினைவு', 'memory'], ['mounam', 'மௌனம்', 'silence'], ['vali', 'வலி', 'pain'], ['iruttu', 'இருட்டு', 'darkness'], ['kaayam', 'காயம்', 'a scar']],
      p: [['kaali theruvil', 'காலி தெருவில்', 'on an empty street'], ['pazhaya bench-la', 'பழைய பெஞ்சில்', 'on the old bench'], ['jannal oramaa', 'ஜன்னல் ஓரமா', 'by the window'], ['railway station-la', 'ரயில் நிலையத்தில்', 'at the station']],
      t: [['nalliravil', 'நள்ளிரவில்', 'at midnight'], ['ovvoru iravum', 'ஒவ்வொரு இரவும்', 'every night'], ['mazhai naalil', 'மழை நாளில்', 'on rainy days'], ['vidiyum varai', 'விடியும் வரை', 'until dawn']],
    },
    lines: {
      chant: [['Poyitta poyitta', 'போயிட்ட போயிட்ட', "Gone, you're gone"], ['Vali vali vali', 'வலி வலி வலி', 'It hurts, it hurts'], ['Ennai vittu poonaye', 'என்னை விட்டுப் போனாயே', 'You walked away from me']],
      hook: [['{t} un nenaivu ennai kolludhe', '{t} உன் நினைவு என்னைக் கொல்லுதே', "{t} your memory's killing me"], ['Siricha mugam ippo {n} aachu', 'சிரிச்ச முகம் இப்போ {n} ஆச்சு', 'The smiling face is only {n} now'], ['{a}, indha {n} ellaam unnaale', '{a}, இந்த {n} எல்லாம் உன்னாலே', '{a}, all this {n} because of you']],
      image: [['{p} naan mattum thaniyaa', '{p} நான் மட்டும் தனியா', 'Just me, alone {p}'], ['{t} nilavum azhudhadhe', '{t} நிலவும் அழுததே', 'Even the moon cried {t}'], ['Un phone number innum en kaiyil', 'உன் போன் நம்பர் இன்னும் என் கையில்', 'Still got your number in my phone']],
      address: [['{a}, oru murai thirumbi paaru', '{a}, ஒரு முறை திரும்பிப் பாரு', '{a}, look back just once']],
      memory: [['{p} nee sirichadhu innum kannil', '{p} நீ சிரிச்சது இன்னும் கண்ணில்', 'Your laugh {p} is still in my eyes'], ['Rendu peru nadandha paadhai ippo {n}', 'ரெண்டு பேர் நடந்த பாதை இப்போ {n}', 'The road we walked is only {n} now']],
      promise: [['Unnai marakka mudiyaadhu endrum', 'உன்னை மறக்க முடியாது என்றும்', "I'll never be able to forget you"], ['Naalai vidiyum, naanum ezhuven', 'நாளை விடியும், நானும் எழுவேன்', 'Tomorrow comes and I will rise']],
      question: [['{a}, naan senja thappu enna?', '{a}, நான் செஞ்ச தப்பு என்ன?', '{a}, what did I do wrong?'], ['Kaadhal ingu yen ippadi?', 'காதல் இங்கு ஏன் இப்படி?', 'Why is love like this?']],
      rap: [['Last seen paathu paathu kannu sevandhuchu', 'லாஸ்ட் சீன் பாத்து பாத்து கண்ணு செவந்துச்சு', 'Checking your last seen till my eyes went red'], ['Block panninaalum nenjil unblock thaan', 'ப்ளாக் பண்ணினாலும் நெஞ்சில் அன்ப்ளாக் தான்', 'You blocked me but my heart still lets you in'], ['Soup song paadi paadi voice-um poachu', 'சூப் சாங் பாடி பாடி வாய்ஸும் போச்சு', 'Sang sad songs till my voice was gone'], ['Gym-ku poren, aana manasu dhaan weight', 'ஜிம்முக்குப் போறேன், ஆனா மனசு தான் வெயிட்', "Hit the gym, but my heart's the heavy weight"]],
    },
  },
  mass: {
    id: 'mass', name: 'Mass / hero', blurb: 'Hero entry, chant hooks, big boasts',
    fill: {
      a: [['thalaiva', 'தலைவா', 'boss'], ['nanba', 'நண்பா', 'brother'], ['makkale', 'மக்களே', 'people'], ['machaan', 'மச்சான்', 'bro']],
      n: [['neruppu', 'நெருப்பு', 'fire'], ['puyal', 'புயல்', 'a storm'], ['singam', 'சிங்கம்', 'a lion'], ['idi', 'இடி', 'thunder'], ['thee', 'தீ', 'flames'], ['veeram', 'வீரம்', 'courage']],
      p: [['oorukkulle', 'ஊருக்குள்ளே', 'into town'], ['theruvula', 'தெருவுல', 'down the street'], ['mass entry-la', 'மாஸ் என்ட்ரியில்', 'at the entry'], ['ulagam muzhukka', 'உலகம் முழுக்க', 'all over the world']],
      t: [['inniku', 'இன்னிக்கு', 'today'], ['ippove', 'இப்பவே', 'right now'], ['ovvoru naalum', 'ஒவ்வொரு நாளும்', 'every day'], ['ini mel', 'இனி மேல்', 'from now on']],
    },
    lines: {
      chant: [['Vaa vaa {a}!', 'வா வா {a}!', 'Come on, {a}!'], ['Adichu thookku!', 'அடிச்சுத் தூக்கு!', 'Hit it, lift it!'], ['Thaarumaaru!', 'தாறுமாறு!', 'Total chaos!'], ['Ezhundhu vaa, ezhundhu vaa', 'எழுந்து வா, எழுந்து வா', 'Rise up, rise up']],
      hook: [['{p} {n} pola varaan', '{p} {n} போல வரான்', 'Here he comes {p} like {n}'], ['{t} namma aattam thodangudhu', '{t} நம்ம ஆட்டம் தொடங்குது', '{t} our game begins'], ['Thotta {n}, paatha {n}', 'தொட்டா {n}, பாத்தா {n}', 'One touch, {n}; one look, {n}']],
      image: [['{p} kodi parakkudhu paaru', '{p} கொடி பறக்குது பாரு', 'Watch the flag fly {p}'], ['Kaal vechaa bhoomi adhirum', 'கால் வெச்சா பூமி அதிரும்', 'One step and the ground shakes']],
      address: [['{a}, kai thattu, saththam podu', '{a}, கை தட்டு, சத்தம் போடு', '{a}, clap your hands, make some noise'], ['{a}, bayam enna, munnaadi vaa', '{a}, பயம் என்ன, முன்னாடி வா', '{a}, why fear? Step up front']],
      memory: [['Keezha vizhundha naal ellaam nenaivirukku', 'கீழ விழுந்த நாள் எல்லாம் நினைவிருக்கு', 'I remember every day I fell']],
      boast: [['Pesura vaai ellaam ippo mounam', 'பேசுற வாய் எல்லாம் இப்போ மௌனம்', 'All the talking mouths are silent now'], ['Namma per sonnaa oore ezhum', 'நம்ம பேர் சொன்னா ஊரே எழும்', 'Say our name and the whole town stands']],
      promise: [['{t} jeyippom, adhu urudhi', '{t} ஜெயிப்போம், அது உறுதி', "{t} we win, and that's for sure"]],
      question: [['Yaaru da namma mela?', 'யாருடா நம்ம மேல?', "Who's above us now?"]],
      rap: [['Haters ellaam line-la, naan mattum on time-la', 'ஹேட்டர்ஸ் எல்லாம் லைன்ல, நான் மட்டும் ஆன் டைம்ல', "Haters all in line, I'm the one on time"], ['Kaasu illa, aana thillu full-a irukku', 'காசு இல்ல, ஆனா தில்லு ஃபுல்லா இருக்கு', 'No cash, but my nerve is full'], ['Area-ve shake aagum, beat drop aagum podhu', 'ஏரியாவே ஷேக் ஆகும், பீட் டிராப் ஆகும் போது', 'Whole area shakes when the beat drops'], ['Velicham pola vandhen, nizhal pola nippen', 'வெளிச்சம் போல வந்தேன், நிழல் போல நிப்பேன்', "Came in like light, I'll stand like a shadow"]],
    },
  },
  dance: {
    id: 'dance', name: 'Dance / party', blurb: 'Kuthu, weddings, all-night celebration',
    fill: {
      a: [['machaan', 'மச்சான்', 'bro'], ['makkale', 'மக்களே', 'everyone'], ['dei', 'டேய்', 'hey you'], ['chellam', 'செல்லம்', 'sweetie']],
      n: [['aattam', 'ஆட்டம்', 'dancing'], ['kondaattam', 'கொண்டாட்டம்', 'a party'], ['beat-u', 'பீட்டு', 'the beat'], ['jolly', 'ஜாலி', 'fun'], ['thiruvizha', 'திருவிழா', 'a festival']],
      p: [['dance floor-la', 'டான்ஸ் ஃப்ளோர்ல', 'on the dance floor'], ['kalyaana veetula', 'கல்யாண வீட்டுல', 'at the wedding'], ['theru muzhukka', 'தெரு முழுக்க', 'down the street'], ['college canteen-la', 'காலேஜ் கேன்டீன்ல', 'in the canteen']],
      t: [['inniku raathiri', 'இன்னிக்கு ராத்திரி', 'tonight'], ['vidiya vidiya', 'விடிய விடிய', 'all night long'], ['weekend-la', 'வீக்கெண்ட்ல', 'on the weekend'], ['ippo ippo', 'இப்போ இப்போ', 'right now']],
    },
    lines: {
      chant: [['Aadu aadu aadu!', 'ஆடு ஆடு ஆடு!', 'Dance, dance, dance!'], ['Kuthu kuthu!', 'குத்து குத்து!', 'Kuthu, kuthu!'], ['Podu podu {a}!', 'போடு போடு {a}!', 'Turn it up, {a}!'], ['Jolly jolly O!', 'ஜாலி ஜாலி ஓ!', 'Jolly jolly oh!']],
      hook: [['{t} {n} thaan, nippaatha {a}', '{t} {n} தான், நிப்பாட்டாத {a}', "{t} it's {n}, don't stop, {a}"], ['{p} kaalu thaanaa aadudhu', '{p} காலு தானா ஆடுது', 'My feet move on their own {p}'], ['Beat-u kettaa nenju thudikkudhu', 'பீட்டு கேட்டா நெஞ்சு துடிக்குது', 'Hear the beat and my heart jumps']],
      image: [['{p} lights ellaam minnudhu', '{p} லைட்ஸ் எல்லாம் மின்னுது', 'All the lights flash {p}'], ['Parai saththam vaanam varai', 'பறை சத்தம் வானம் வரை', 'Parai drums up to the sky']],
      address: [['{a}, kai thookku, moonu thadavai', '{a}, கை தூக்கு, மூணு தடவை', '{a}, hands up, three times'], ['{a}, vetkam venaam, vaa aadalaam', '{a}, வெட்கம் வேணாம், வா ஆடலாம்', "{a}, don't be shy, come and dance"]],
      boast: [['Namma step-u paathu ooru copy', 'நம்ம ஸ்டெப்பு பாத்து ஊரு காப்பி', 'The whole town copies our steps']],
      promise: [['{t} yaarum veetukku pogamaattom', '{t} யாரும் வீட்டுக்குப் போகமாட்டோம்', "{t} nobody's going home"]],
      question: [['Yaaru ready, kai thookku?', 'யாரு ரெடி, கை தூக்கு?', "Who's ready? Hands up!"], ['Pona varusham {p} aadunadhu nenaivirukkaa?', 'போன வருஷம் {p} ஆடுனது நினைவிருக்கா?', 'Remember dancing {p} last year?']],
      rap: [['Left-u right-u, beat-u tight-u', 'லெஃப்ட்டு ரைட்டு, பீட்டு டைட்டு', 'Left and right, the beat is tight'], ['Volume kammi pannaadha, uncle-um aadraaru', 'வால்யூம் கம்மி பண்ணாத, அங்கிளும் ஆடுறாரு', "Don't turn it down, even uncle's dancing"], ['Dhool kelappu, sweat-u kottudhu', 'தூள் கிளப்பு, ஸ்வெட்டு கொட்டுது', 'Kick up dust, the sweat is pouring'], ['Saree-um shirt-um ellaam ippo swag', 'சேலையும் ஷர்ட்டும் எல்லாம் இப்போ ஸ்வாக்', "Sarees and shirts, it's all swag now"]],
    },
  },
  friendship: {
    id: 'friendship', name: 'Friendship', blurb: 'The gang, college days, standing by each other',
    fill: {
      a: [['machaan', 'மச்சான்', 'bro'], ['nanba', 'நண்பா', 'my friend'], ['mapla', 'மாப்ள', 'buddy'], ['dei', 'டேய்', 'hey']],
      n: [['natpu', 'நட்பு', 'friendship'], ['sirippu', 'சிரிப்பு', 'laughter'], ['payanam', 'பயணம்', 'the journey'], ['nenaivu', 'நினைவு', 'memories']],
      p: [['tea kadaiyil', 'டீக்கடையில்', 'at the tea stall'], ['kadaisi benchil', 'கடைசி பெஞ்சில்', 'on the last bench'], ['bike-la', 'பைக்ல', 'on the bike'], ['hostel room-la', 'ஹாஸ்டல் ரூம்ல', 'in the hostel room']],
      t: [['andha naal', 'அந்த நாள்', 'back then'], ['ovvoru maalaiyum', 'ஒவ்வொரு மாலையும்', 'every evening'], ['endrum', 'என்றும்', 'always'], ['inniku varaikkum', 'இன்னிக்கு வரைக்கும்', 'to this day']],
    },
    lines: {
      chant: [['Machaan machaan!', 'மச்சான் மச்சான்!', 'Brother, brother!'], ['Naama gang-u!', 'நாம கேங்கு!', "We're the gang!"], ['Kooda vaa {a}', 'கூட வா {a}', 'Come along, {a}']],
      hook: [['{a}, nee irundhaa podhum', '{a}, நீ இருந்தா போதும்', '{a}, having you is enough'], ['{t} {n} maaraadhu', '{t} {n} மாறாது', "{t} our {n} won't change"], ['Kai kudutha naal ippo kadhai aachu', 'கை குடுத்த நாள் இப்போ கதை ஆச்சு', 'The day we shook hands became a story']],
      image: [['{p} oru tea, rendu kadhai', '{p} ஒரு டீ, ரெண்டு கதை', 'One tea, two stories {p}'], ['Mazhaiyil nanainja bike payanam', 'மழையில் நனைஞ்ச பைக் பயணம்', 'Bike rides soaked in rain']],
      address: [['{a}, kavalai vidu, naan irukken', '{a}, கவலை விடு, நான் இருக்கேன்', "{a}, don't worry, I'm here"]],
      memory: [['{p} senja kalaattaa ellaam nenaivirukku', '{p} செஞ்ச கலாட்டா எல்லாம் நினைவிருக்கு', 'I remember all the mischief {p}'], ['Exam-ku mundhina naal night study', 'எக்ஸாமுக்கு முந்தின நாள் நைட் ஸ்டடி', 'All-nighters the day before exams']],
      promise: [['Endha kashtam vandhaalum kooda nippen', 'எந்த கஷ்டம் வந்தாலும் கூட நிப்பேன்', "Whatever comes, I'll stand by you"]],
      question: [['{a}, andha naal thirumba varumaa?', '{a}, அந்த நாள் திரும்ப வருமா?', '{a}, will those days come back?']],
      rap: [['Pocket-la kaasu illa, aana friends irukkaanga', 'பாக்கெட்ல காசு இல்ல, ஆனா ஃப்ரெண்ட்ஸ் இருக்காங்க', 'No money in my pocket, but my friends are here'], ['Group chat-la meme, night full-a scream', 'குரூப் சாட்ல மீம், நைட் ஃபுல்லா ஸ்க்ரீம்', 'Memes in the group chat, screaming all night'], ['Ex pathi pesaadha, biriyani order pannu', 'எக்ஸ் பத்தி பேசாத, பிரியாணி ஆர்டர் பண்ணு', "Don't talk about the ex, order biryani"], ['Oru call podhum, ooru thaandi varuven', 'ஒரு கால் போதும், ஊரு தாண்டி வருவேன்', "One call's enough, I'll cross town for you"]],
    },
  },
  motivation: {
    id: 'motivation', name: 'Motivation / hustle', blurb: 'Rising from nothing, proving them wrong',
    fill: {
      a: [['nanba', 'நண்பா', 'my friend'], ['thambi', 'தம்பி', 'little brother'], ['thozha', 'தோழா', 'comrade'], ['manase', 'மனசே', 'my heart']],
      n: [['kanavu', 'கனவு', 'dream'], ['vetri', 'வெற்றி', 'victory'], ['uzhaippu', 'உழைப்பு', 'hard work'], ['nambikkai', 'நம்பிக்கை', 'hope'], ['velicham', 'வெளிச்சம்', 'light']],
      p: [['kadaisi varisaiyil', 'கடைசி வரிசையில்', 'in the last row'], ['ooru ellaiyil', 'ஊரு எல்லையில்', 'at the edge of town'], ['ground-la', 'கிரவுண்ட்ல', 'on the ground'], ['rail paadhaiyil', 'ரயில் பாதையில்', 'by the railway track']],
      t: [['indha nimisham', 'இந்த நிமிஷம்', 'this minute'], ['naalai kaalai', 'நாளை காலை', 'tomorrow morning'], ['ovvoru adiyum', 'ஒவ்வொரு அடியும்', 'with every step'], ['ippo illana eppo', 'இப்போ இல்லனா எப்போ', 'if not now, then when']],
    },
    lines: {
      chant: [['Odu odu odu!', 'ஓடு ஓடு ஓடு!', 'Run, run, run!'], ['Vidaadhe {a}!', 'விடாதே {a}!', "Don't give up, {a}!"], ['Ezhu ezhu!', 'எழு எழு!', 'Get up, get up!']],
      hook: [['{t} un {n} un kaiyil', '{t} உன் {n} உன் கையில்', '{t} your {n} is in your hands'], ['Vizhundhaalum ezhundhu nillu', 'விழுந்தாலும் எழுந்து நில்லு', 'Even if you fall, stand back up'], ['{a}, vaanam unakku ellai illai', '{a}, வானம் உனக்கு எல்லை இல்லை', '{a}, the sky is not your limit']],
      image: [['{p} oru {n} pirandhadhu', '{p} ஒரு {n} பிறந்தது', 'A {n} was born {p}'], ['Kaalil kaayam, kannil theeppori', 'காலில் காயம், கண்ணில் தீப்பொறி', 'Scars on my feet, sparks in my eyes']],
      address: [['{a}, yaarum unnai thadukka mudiyaadhu', '{a}, யாரும் உன்னைத் தடுக்க முடியாது', '{a}, nobody can stop you']],
      memory: [['Sirichavanga munnaadi ippo naan nikkiren', 'சிரிச்சவங்க முன்னாடி இப்போ நான் நிக்கிறேன்', 'Now I stand before the ones who laughed']],
      boast: [['Ennai nambaadhavanga ippo ticket kekkuraanga', 'என்னை நம்பாதவங்க இப்போ டிக்கெட் கேக்குறாங்க', 'Those who doubted me now ask for tickets']],
      promise: [['{t} jeyikkaama ooya maatten', '{t} ஜெயிக்காம ஓய மாட்டேன்', "{t} I won't rest until I win"]],
      question: [['Thoakkaradhu enna, kathukkaradhu thaane?', 'தோக்கறது என்ன, கத்துக்கறது தானே?', "What's losing, if not learning?"]],
      rap: [['Alarm adikkum munnaadi naan ezhundhutten', 'அலாரம் அடிக்கும் முன்னாடி நான் எழுந்துட்டேன்', 'Up before the alarm even rings'], ['Rejection letter ellaam en wall-la frame', 'ரிஜெக்ஷன் லெட்டர் எல்லாம் என் வால்ல ஃப்ரேம்', 'Every rejection letter framed on my wall'], ['Sweat-u dhaan en perfume, grind-u dhaan en theme', 'ஸ்வெட்டு தான் என் பெர்ஃப்யூம், கிரைண்டு தான் என் தீம்', "Sweat's my perfume, the grind is my theme"], ['Seat kidaikkalannaa stage-ye kattuven', 'சீட் கிடைக்கலன்னா ஸ்டேஜே கட்டுவேன்', "No seat for me? I'll build the stage"]],
    },
  },
};

// More verse lines per theme, so two verses and a pre-hook never need to reuse a line.
const MORE: Record<ThemeId, Partial<Record<Role, Tri[]>>> = {
  love: {
    address: [['{a}, un kural kettaa podhum', '{a}, உன் குரல் கேட்டா போதும்', '{a}, just hearing your voice will do']],
    memory: [['Mudhal murai paartha naal innum kannil', 'முதல் முறை பார்த்த நாள் இன்னும் கண்ணில்', 'The first time I saw you is still in my eyes']],
    promise: [['{t} unakkaaga kaathiruppen', '{t} உனக்காகக் காத்திருப்பேன்', "{t} I'll be waiting for you"]],
    question: [['Un manasula naan irukkenaa?', 'உன் மனசுல நான் இருக்கேனா?', 'Is there a place for me in your heart?']],
    boast: [['Ulagame paarkkudhu, nee en pakkam', 'உலகமே பார்க்குது, நீ என் பக்கம்', "The whole world watches, you're by my side"], ['Un kai pidichaa naan raajaa', 'உன் கை பிடிச்சா நான் ராஜா', "Holding your hand, I'm a king"]],
  },
  heartbreak: {
    address: [['{a}, sandhoshamaa iru, adhu podhum', '{a}, சந்தோஷமா இரு, அது போதும்', '{a}, just be happy, that is enough'], ['{a}, en kural unakku kekkudhaa?', '{a}, என் குரல் உனக்குக் கேக்குதா?', '{a}, can you hear me calling?']],
    memory: [['Nee kudutha kadidham innum pettiyil', 'நீ குடுத்த கடிதம் இன்னும் பெட்டியில்', 'The letter you gave me is still in the box']],
    promise: [['Indha kanneer naalai paadal aagum', 'இந்தக் கண்ணீர் நாளை பாடல் ஆகும்', 'These tears will be a song tomorrow']],
    question: [['{a}, unakkum ennai nenaivirukkaa?', '{a}, உனக்கும் என்னை நினைவிருக்கா?', '{a}, do you remember me too?']],
    boast: [['Udaindha nenjil kooda isai irukku', 'உடைஞ்ச நெஞ்சில் கூட இசை இருக்கு', 'Even a broken heart has music in it'], ['Naan vizhundhen, aanaa udaiyala', 'நான் விழுந்தேன், ஆனா உடையல', "I fell, but I didn't break"]],
  },
  mass: {
    image: [['{t} vaanam kooda salute adikkudhu', '{t} வானம் கூட சல்யூட் அடிக்குது', '{t} even the sky salutes']],
    address: [['{a}, thalai nimirndhu nillu', '{a}, தலை நிமிர்ந்து நில்லு', '{a}, stand with your head held high']],
    memory: [['Pasiyil thoonguna iravu ellaam nenaivirukku', 'பசியில் தூங்குன இரவு எல்லாம் நினைவிருக்கு', 'I remember every hungry night'], ['Ennai thallinavanga per kooda nenaivirukku', 'என்னைத் தள்ளினவங்க பேர் கூட நினைவிருக்கு', 'I remember the names of those who pushed me down']],
    promise: [['Kodi pidippen, kaiyai vida maatten', 'கொடி பிடிப்பேன், கையை விட மாட்டேன்', "I'll hold the flag and never let go"], ['{p} namma per ezhudhuvom', '{p} நம்ம பேர் எழுதுவோம்', "We'll write our name {p}"]],
    question: [['Thaanga mudiyumaa indha saththam?', 'தாங்க முடியுமா இந்தச் சத்தம்?', 'Can you handle this noise?'], ['{a}, ready-aa, illai bayamaa?', '{a}, ரெடியா, இல்லை பயமா?', '{a}, ready, or scared?']],
  },
  dance: {
    image: [['{t} ooru muzhukka vilakku', '{t} ஊரு முழுக்க விளக்கு', '{t} the whole town is lit up']],
    address: [['{a}, shoe-va kazhatti vechittu vaa', '{a}, ஷூவக் கழட்டி வெச்சிட்டு வா', '{a}, kick off your shoes and come']],
    memory: [['Paatti kooda aadunaanga pona kalyaanathula', 'பாட்டி கூட ஆடுனாங்க போன கல்யாணத்துல', 'Even grandma danced at the last wedding'], ['Mudhal step-la vizhundhen, ippo naan king', 'முதல் ஸ்டெப்ல விழுந்தேன், இப்போ நான் கிங்', 'Fell on my first step, now I am king']],
    boast: [['{p} namma thaan centre', '{p} நம்ம தான் சென்டர்', "We're the centre {p}"], ['DJ-ve namma paatta kekkuraaru', 'டிஜேவே நம்ம பாட்டக் கேக்குறாரு', 'Even the DJ asks for our song']],
    promise: [['Kaal valichaalum aattam nikkaadhu', 'கால் வலிச்சாலும் ஆட்டம் நிக்காது', "Even if our feet hurt, the dance won't stop"], ['{t} innum oru round podalaam', '{t} இன்னும் ஒரு ரவுண்ட் போடலாம்', "{t} let's go one more round"]],
    question: [['{a}, innum energy irukkaa?', '{a}, இன்னும் எனர்ஜி இருக்கா?', '{a}, got some energy left?']],
  },
  friendship: {
    image: [['{t} moonu per, oru plate biriyani', '{t} மூணு பேர், ஒரு பிளேட் பிரியாணி', '{t} three of us, one plate of biryani']],
    address: [['{a}, kai kudu, kooda nadappom', '{a}, கை குடு, கூட நடப்போம்', "{a}, give me your hand, let's walk together"], ['{a}, un sirippu dhaan en balam', '{a}, உன் சிரிப்பு தான் என் பலம்', '{a}, your laugh is my strength']],
    memory: [['Mudhal naal school-la nee dhaan pakkathula', 'முதல் நாள் ஸ்கூல்ல நீ தான் பக்கத்துல', 'First day of school, you were right beside me']],
    promise: [['{t} un kooda naan iruppen', '{t} உன் கூட நான் இருப்பேன்', "{t} I'll be right there with you"], ['Kalyaanathula naan dhaan mudhal dance', 'கல்யாணத்துல நான் தான் முதல் டான்ஸ்', "At your wedding I'll dance first"]],
    question: [['Yaaru da sonnaa natpu maarum-nu?', 'யாருடா சொன்னா நட்பு மாறும்னு?', 'Who said friendship ever changes?'], ['{a}, nenaivirukkaa {p} nadandhadhu?', '{a}, நினைவிருக்கா {p} நடந்தது?', '{a}, remember what happened {p}?']],
    boast: [['Namma gang-a paathaa ooru othungum', 'நம்ம கேங்கப் பாத்தா ஊரு ஒதுங்கும்', 'See our gang and the town steps aside'], ['Pirichaalum namma ottikkuvom', 'பிரிச்சாலும் நம்ம ஒட்டிக்குவோம்', "Pull us apart and we'll stick back together"]],
  },
  motivation: {
    image: [['{t} sooriyan kooda enakkaaga ezhum', '{t} சூரியன் கூட எனக்காக எழும்', '{t} even the sun rises for me']],
    address: [['{a}, kanavai vidaadhe, adhu dhaan un vazhi', '{a}, கனவை விடாதே, அது தான் உன் வழி', "{a}, don't drop your dream, it's your way"], ['{a}, kanneer thudai, munnaadi paaru', '{a}, கண்ணீர் துடை, முன்னாடி பாரு', '{a}, wipe your tears and look ahead']],
    memory: [['{p} thoattha naal ippo en balam', '{p} தோத்த நாள் இப்போ என் பலம்', 'The day I lost {p} is my strength now'], ['Amma kudutha kaasu innum en pocket-la', 'அம்மா குடுத்த காசு இன்னும் என் பாக்கெட்ல', "Mum's money is still in my pocket"]],
    boast: [['Naan thoattha kadhai ellaam ippo motivation', 'நான் தோத்த கதை எல்லாம் இப்போ மோட்டிவேஷன்', 'Every story of my losses is motivation now'], ['Kadaisi bench-la irundhu ippo spotlight-la', 'கடைசி பெஞ்சில இருந்து இப்போ ஸ்பாட்லைட்ல', 'From the last bench to the spotlight']],
    promise: [['Amma kannula sandhosham paarppen', 'அம்மா கண்ணுல சந்தோஷம் பார்ப்பேன்', "I'll see joy in my mother's eyes"], ['Oru naal indha ooru en per sollum', 'ஒரு நாள் இந்த ஊரு என் பேர் சொல்லும்', 'One day this town will say my name']],
    question: [['Mudiyaadhu-nu sonnadhu yaaru?', 'முடியாதுன்னு சொன்னது யாரு?', 'Who said it could not be done?'], ['{a}, bayam ellaam ethukku?', '{a}, பயம் எல்லாம் எதுக்கு?', '{a}, what is all the fear for?']],
  },
};
for (const id of Object.keys(MORE) as ThemeId[]) {
  for (const [role, list] of Object.entries(MORE[id]) as [Role, Tri[]][]) THEMES[id].lines[role] = [...(THEMES[id].lines[role] ?? []), ...list];
}

export const THEME_LIST = Object.values(THEMES);
