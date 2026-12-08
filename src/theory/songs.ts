// Film songs commonly described as set in (or based on) each raga.
// Sources: "Raaga of some Tamil Film songs" (ed.iitm.ac.in/~raman/music1.html, Ilaiyaraaja songs),
// Wikipedia "List of film songs based on ragas" and raga articles, citizenmatters.in (Kannada).
// Film songs often borrow a raga loosely, so treat these as community attributions.

export type Lang = 'Tamil' | 'Telugu' | 'Malayalam' | 'Kannada';
export interface FilmSong { song: string; film: string; lang: Lang; composer?: string; year?: number }

type Row = [string, string, Lang, string?, number?];

const IR = 'Ilaiyaraaja';

const RAW: Record<string, Row[]> = {
  kalyani: [
    ['Kalaivaniye', 'Sindhu Bhairavi', 'Tamil', IR],
    ['Janani Janani', 'Thaai Mookaambikai', 'Tamil', IR],
    ['Vandhaal Mahalakshmiye', 'Uyarndha Ullam', 'Tamil', IR],
    ['Vizhigal Meeno', 'Raagangal Maaruvathillai', 'Tamil', IR],
    ['Vaidehi Raman', 'Pagal Nilavu', 'Tamil', IR],
    ['Manjal Veyil', 'Nandu', 'Tamil', IR],
    ['Mannavan Vandhanadi Thozhi', 'Thiruvarutchelvar', 'Tamil', 'K. V. Mahadevan'],
    ['Salalita Raga Sudha Rasa', 'Nartanasala', 'Telugu', 'Susarla Dakshinamurthi', 1963],
    ['Paadanaa Vani Kalyaniga', 'Meghasandesam', 'Telugu', 'Ramesh Naidu'],
    ['Rangaaru Bangaaru Chengaavulu', 'Lava Kusa', 'Telugu', 'Ghantasala'],
    ['Hosa Baalige Nee Jotheyade', 'Naa Ninna Bidalaare', 'Kannada', 'Rajan–Nagendra'],
    ['Himadri Suthe', 'Hamsageethe', 'Kannada', 'M. Balamuralikrishna'],
  ],
  mohanam: [
    ['Ninnukkori Varnam', 'Agni Natchathiram', 'Tamil', IR],
    ['Poovil Vandu Koodum', 'Kaadhal Oviyam', 'Tamil', IR],
    ['Meenkodi Theril', 'Karumbu Vil', 'Tamil', IR],
    ['Naan Undan', 'Ullasa Paravaigal', 'Tamil', IR],
    ['Giridhar Gopala', 'Meera', 'Tamil', 'S. V. Venkatraman', 1945],
    ['Lahiri Lahiri Lahirilo', 'Mayabazar', 'Telugu', 'Ghantasala'],
    ['Navaduva Nudiye', 'Gandhada Gudi', 'Kannada', 'Rajan–Nagendra'],
    ['Ee Hasiru Siriyali', 'Nagamandala', 'Kannada', 'C. Ashwath'],
  ],
  hindolam: [
    ['Om Namasivaya', 'Salangai Oli', 'Tamil', IR],
    ['Dharisanam Kidaikkaadha', 'Alaigal Oivathillai', 'Tamil', IR],
    ['Sree Devi', 'Ilamai Kolam', 'Tamil', IR],
    ['Saamajavaragamana', 'Sankarabharanam', 'Telugu', 'K. V. Mahadevan', 1980],
    ['Komuram Bheemudo', 'RRR', 'Telugu', 'M. M. Keeravani'],
    ['Rajasekhara Nee Pai Moju', 'Anarkali', 'Telugu', 'P. Adinarayana Rao', 1955],
    ['Maanava Dehavu', 'Bhakta Kumbara', 'Kannada', 'G. K. Venkatesh'],
    ['Natavisharade', 'Malaya Marutha', 'Kannada', 'Vijaya Bhaskar'],
  ],
  'sindhu-bhairavi': [
    ['Naan Oru Sindhu', 'Sindhu Bhairavi', 'Tamil', IR],
    ['Mani Osai', 'Payanangal Mudivathillai', 'Tamil', IR],
    ['Maadha Un Kovilil', 'Achchani', 'Tamil', IR],
    ['Margazhi Thingal Allava', 'Sangamam', 'Tamil', 'A. R. Rahman', 1999],
  ],
  abheri: [
    ['Kaalai Nera Poonguyil', 'Amman Kovil Kizhakale', 'Tamil', IR],
    ['Vaarayo Vennilave', 'Missiamma', 'Tamil', 'S. Rajeswara Rao'],
    ['Raavoyi Chandamama', 'Missamma', 'Telugu', 'S. Rajeswara Rao'],
    ['Neevenaa Nanu Talachinadi', 'Mayabazar', 'Telugu', 'Ghantasala'],
    ['Aakasa Veedhilo', 'Malliswari', 'Telugu', 'S. Rajeswara Rao', 1951],
    ['Jeevitame Saphalamu', 'Anarkali', 'Telugu', 'P. Adinarayana Rao', 1955],
    ['Karunaada Thaayi Sada Chinmayi', 'Naanu Nanna Hendthi', 'Kannada', 'Shankar–Ganesh'],
  ],
  abhogi: [
    ['Indraikku Yen Indha', 'Vaidehi Kathirunthal', 'Tamil', IR],
    ['Konja Neram', 'Chandramukhi', 'Tamil', 'Vidyasagar'],
    ['Aalapinchana Eevela', 'Sri Rama Pattabhishekam', 'Telugu', 'Pendyala'],
  ],
  amritavarshini: [
    ['Thoongatha Vizhigal Rendu', 'Agni Natchathiram', 'Tamil', IR],
    ['Partha Mudhal Naale', 'Vettaiyaadu Vilaiyaadu', 'Tamil', 'Harris Jayaraj'],
    ['Aanati Neeyara', 'Swathi Kiranam', 'Telugu', 'K. V. Mahadevan'],
  ],
  charukesi: [
    ['Chinnanjiru Kiliye', 'Mundhanai Mudichu', 'Tamil', IR],
    ['Aadal Kalaiye Devan Thandhadhu', 'Sri Raghavendrar', 'Tamil', IR],
    ['Bhali Bhali Bhali Devaa', 'Mayabazar', 'Telugu', 'Ghantasala'],
    ['Bombeyatavayya', 'Shruthi Seridaaga', 'Kannada', 'T. G. Lingappa'],
  ],
  keeravani: [
    ['Kaatril Endhan Geetham', 'Johnny', 'Tamil', IR],
    ['Keeravani', 'Paadum Paravaigal', 'Tamil', IR],
    ['Malargalile Aaradhanai', 'Karumbu Vil', 'Tamil', IR],
  ],
  kharaharapriya: [
    ['Maapillaikku', 'Netrikkan', 'Tamil', IR],
    ['Poo Malarndhida', 'Tik Tik Tik', 'Tamil', IR],
    ['Aaradhisuve Madanaari', 'Babruvahana', 'Kannada', 'T. G. Lingappa'],
  ],
  madhyamavati: [
    ['Solaikuyile', 'Ponnu Oorukku Pudhusu', 'Tamil', IR],
    ['Nee Thaane', 'Ninaivellam Nithya', 'Tamil', IR],
    ['Sree Seetha Ramula Kalyanamu', 'Sita Rama Kalyanam', 'Telugu', 'Gali Penchala Narasimha Rao', 1961],
    ['Guruvara Banthamma', 'Bhagyavantha', 'Kannada', 'T. G. Lingappa'],
  ],
  'shuddha-dhanyasi': [
    ['Raaghavane', 'Ilamai Kaalangal', 'Tamil', IR],
    ['Maanjolai Kilithano', 'Kizhakke Pogum Rail', 'Tamil', IR],
    ['Vizhiyil Vizhundhu', 'Alaigal Oivathillai', 'Tamil', IR],
    ['Swara Raga Ganga Pravahame', 'Sargam', 'Malayalam', 'Bombay Ravi'],
  ],
  'shuddha-saveri': [
    ['Raadha Raadha', 'Meendum Kokila', 'Tamil', IR],
    ['Malargalil Aadum Ilamai', 'Kalyanaraman', 'Tamil', IR],
    ['Koyil Mani Osai', 'Kizhakke Pogum Rail', 'Tamil', IR],
    ['Ninna Leni Andamedo', 'Pooja Phalam', 'Telugu', 'S. Rajeswara Rao'],
  ],
  hamsadhwani: [
    ['Mayile Mayile', 'Kadavul Amaitha Medai', 'Tamil', IR],
    ['Therkondu Vandhavan', 'Enakkul Oruvan', 'Tamil', IR],
    ['Vatapi Ganapathim', 'Vinayaka Chaviti', 'Telugu', 'Ghantasala'],
  ],
  hamsanandi: [
    ['Raaga Deepam', 'Payanangal Mudivathillai', 'Tamil', IR],
    ['Nee Paadum Paadal', 'Engeyo Ketta Kural', 'Tamil', IR],
    ['Vedham', 'Salangai Oli', 'Tamil', IR],
    ['Haayi Haayigaa Aamani Saage', 'Suvarna Sundari', 'Telugu', 'P. Adinarayana Rao'],
  ],
  reetigowla: [
    ['Chinna Kannan Azhaikkiraan', 'Kavikkuyil', 'Tamil', IR],
    ['Thalaiyai Kuniyum Thaamaraiye', 'Oru Odai Nadhiyagirathu', 'Tamil', IR],
    ['Raman Kathai Kelungal', 'Sippikul Muthu', 'Tamil', IR],
    ['Aramagiri Subbalakshmi', 'Bahaddur', 'Kannada', 'V. Harikrishna'],
  ],
  gourimanohari: [
    ['Kanna Varuvaaya', 'Manathil Urudhi Vendum', 'Tamil', IR],
    ['Dhoorathil Naan Kanda', 'Nizhalgal', 'Tamil', IR],
    ['Ponvaanam Panneer Thoovuthu', 'Indru Nee Naalai Naan', 'Tamil', IR],
    ['Solaipoovil', 'Vellai Roja', 'Tamil', IR],
    ['Guruleka Etuvanti', 'Tyagayya', 'Telugu', 'K. V. Mahadevan', 1981],
  ],
  mayamalavagowla: [
    ['Raama Naamam', 'Sri Raghavendrar', 'Tamil', IR],
    ['Madura Marikozhundhu', 'Enga Ooru Pattukaran', 'Tamil', IR],
    ['Manjal Nilavukku', 'Mudhal Iravu', 'Tamil', IR],
    ['Poongkadhave', 'Nizhalgal', 'Tamil', IR],
  ],
  todi: [
    ['Gangaikkarai', 'Varusham 16', 'Tamil', IR],
    ['Athiradee', 'Sivaji', 'Tamil', 'A. R. Rahman'],
    ['Arabic Kuthu', 'Beast', 'Tamil', 'Anirudh Ravichander'],
    ['Evaro Vastarani', 'Bhoomi Kosam', 'Telugu', 'Pendyala'],
    ['Nadamaya Ee Lokavella', 'Jeevana Chaitra', 'Kannada', 'Upendra Kumar'],
  ],
  simhendramadhyamam: [
    ['Aananda Raagam', 'Panneer Pushpangal', 'Tamil', IR],
    ['Nee Pournami', 'Oruvar Vaazhum Aalayam', 'Tamil', IR],
    ['Srikanta Vishkanta', 'Anuraga Aralithu', 'Kannada', 'Upendra Kumar'],
  ],
  shanmukhapriya: [
    ['Thakita Thadhimi', 'Salangai Oli', 'Tamil', IR],
    ['Tham Thananam', 'Pudhiya Vaarpugal', 'Tamil', IR],
  ],
  pantuvarali: [['Rojavai Thaalaattum', 'Ninaivellam Nithya', 'Tamil', IR]],
  shubhapantuvarali: [
    ['Vaigaraiyil', 'Payanangal Mudivathillai', 'Tamil', IR],
    ['Vaa Veliye', 'Paadu Nilave', 'Tamil', IR],
    ['Azhaikkiran Madhavan', 'Sri Raghavendrar', 'Tamil', IR],
    ['Kambada Myalina Gombeye', 'Nagamandala', 'Kannada', 'C. Ashwath'],
  ],
  chalanata: [
    ['Panivizhum Malarvanam', 'Ninaivellam Nithya', 'Tamil', IR],
    ['Kottamallippoove', 'Kallukkul Eeram', 'Tamil', IR],
  ],
  sarasangi: [
    ['Enrenrum Aanandame', 'Kadal Meengal', 'Tamil', IR],
    ['Pavadisu Paramathma', 'Sri Srinivasa Kalyana', 'Kannada', 'Rajan–Nagendra'],
  ],
  rasikapriya: [['Sangeethame', 'Koyil Pura', 'Tamil', IR]],
  kanakangi: [['Mogam Ennum', 'Sindhu Bhairavi', 'Tamil', IR]],
  vasantha: [
    ['Andhi Mazhai', 'Raja Paarvai', 'Tamil', IR],
    ['Maan Kanden', 'Rajarishi', 'Tamil', IR],
  ],
  gowla: [['Vedham Nee', 'Koyil Pura', 'Tamil', IR]],
  bilahari: [
    ['Manidha Sevai', 'Unnal Mudiyum Thambi', 'Tamil', IR],
    ['Kanna Nidurinchara', 'Baahubali 2', 'Telugu', 'M. M. Keeravani'],
  ],
  chandrakauns: [
    ['Vellichalangaigal', 'Kaadhal Oviyam', 'Tamil', IR],
    ['Aakasana Suryudundadu', 'Sundarakanda', 'Telugu', 'M. M. Keeravani', 1992],
    ['Bharata Veda Mukha', 'Pournami', 'Telugu', 'Devi Sri Prasad'],
  ],
  madhuvanti: [
    ['Ennullil Engo', 'Rosappu Ravikkaikari', 'Tamil', IR],
    ['Ilancholai Poothadha', 'Unakkaga Vaazhgiren', 'Tamil', IR],
    ['Meendum Meendum Vaa', 'Vikram', 'Tamil', IR],
    ['Anuraga Enaitu', 'Nee Nanna Gellalare', 'Kannada', IR],
  ],
  kapi: [
    ['Ae Paadal Ondru', 'Priya', 'Tamil', IR],
    ['Sangathil Paadatha Kavithai', 'Auto Raja', 'Tamil', IR],
    ['Thaayum Naane', 'Engeyo Ketta Kural', 'Tamil', IR],
    ['Pilichina Biguvatara', 'Malliswari', 'Telugu', 'S. Rajeswara Rao', 1951],
    ['Ee Sundara Beladingala', 'Amruthavarshini', 'Kannada', 'Deva'],
  ],
  saramati: [
    ['Paadariyen Padippariyen', 'Sindhu Bhairavi', 'Tamil', IR],
    ['Ellellu Sangeethave', 'Malaya Marutha', 'Kannada', 'Vijaya Bhaskar'],
  ],
  'darbari-kanada': [
    ['Poo Maalai Vaangi Vandhaan', 'Sindhu Bhairavi', 'Tamil', IR],
    ['Sivasankari Sivanandalahari', 'Jagadeka Veeruni Katha', 'Telugu', 'Pendyala'],
    ['Namo Bhootanatha', 'Satya Harishchandra', 'Telugu', 'Pendyala', 1965],
  ],
  arabhi: [
    ['Brindavanamadi Andaridi', 'Missamma', 'Telugu', 'S. Rajeswara Rao'],
    ['Navakabhishekam Kazhinju', 'Guruvayur Kesavan', 'Malayalam', 'G. Devarajan'],
  ],
  lalitha: [['Idhazhil Kadhai Ezhudhum', 'Unnal Mudiyum Thambi', 'Tamil', IR]],
  malayamarutham: [
    ['Kanmani Nee Vara', 'Thendrale Ennai Thodu', 'Tamil', IR],
    ['Poojaikkaga Vaazhum', 'Kaadhal Oviyam', 'Tamil', IR],
    ['Malaya Marutha Gana', 'Malaya Marutha', 'Kannada', 'Vijaya Bhaskar'],
  ],
  natabhairavi: [
    ['Thenmozhi', 'Thiruchitrambalam', 'Tamil', 'Anirudh Ravichander'],
    ['Megham Karukkatha', 'Thiruchitrambalam', 'Tamil', 'Anirudh Ravichander'],
    ['Anisuthide Yaako Indu', 'Mungaru Male', 'Kannada', 'Mano Murthy'],
    ['Madhumasa Chandrama', 'Vijaya Vani', 'Kannada', 'Rajan–Nagendra', 1976],
  ],
  chakravakam: [
    ['Vidukathaiya', 'Muthu', 'Tamil', 'A. R. Rahman'],
    ['Halli Laavaniyali Laali', 'Nammoora Mandara Hoove', 'Kannada', IR],
  ],
  vakulabharanam: [['Veera Vinayaka', 'Vedalam', 'Tamil', 'Anirudh Ravichander']],
  harikambhoji: [['Srivalli', 'Pushpa: The Rise', 'Telugu', 'Devi Sri Prasad']],
  kuntalavarali: [['Oru Murai Vanthu Paarthaya', 'Manichitrathazhu', 'Malayalam', 'M. G. Radhakrishnan']],
  'brindavana-saranga': [
    ['Chupulu Kalasina Shubha Vela', 'Mayabazar', 'Telugu', 'Ghantasala'],
    ['Idi Naa Priya Nartana Vela', 'Mayuri', 'Telugu', 'S. P. Balasubrahmanyam'],
  ],
  bageshri: [
    ['Nee Kosame Ne Jeevinchunadi', 'Mayabazar', 'Telugu', 'Ghantasala'],
    ['Raara Kanaraara', 'Jagadeka Veeruni Katha', 'Telugu', 'Pendyala'],
  ],
  kanada: [['Jagadabhi Ramudu Sriraamude', 'Lava Kusa', 'Telugu', 'Ghantasala']],
  desh: [['Paadave Ragamayi', 'Sita Rama Kalyanam', 'Telugu', 'Gali Penchala Narasimha Rao', 1961]],
  atana: [['Bala Kanakamaya Chela', 'Sagara Sangamam', 'Telugu', IR]],
  darbar: [['Unnavaa Asalunnavaa', 'Bhakta Tukaram', 'Telugu', 'P. Adinarayana Rao']],
  jog: [['Adhara Marola', 'Gautamiputra Satakarni', 'Telugu', 'Chirrantan Bhatt']],
  bowli: [['Vinnapaalu Vinavale', 'Anuraagam', 'Telugu', 'Pendyala', 1963]],
  bhupalam: [['Meluko SreeRama', 'Sri Ramanjaneya Yuddham', 'Telugu', 'K. V. Mahadevan']],
  hemavati: [['Paalinchara Ranga', 'Vipra Narayana', 'Telugu', 'S. Rajeswara Rao']],
  sahana: [['Aakasa Pandirilo', 'Shri Rajeswari Vilas Coffee Club', 'Telugu', 'Pendyala', 1976]],
  shivaranjani: [
    ['Abhinava Taravo', 'Sivaranjani', 'Telugu', 'Ramesh Naidu'],
    ['Shivaranjani Nava Ragini', 'Thoorpu Padamara', 'Telugu', 'Ramesh Naidu'],
    ['Shilegalu Sangeethava Haadide', 'Ratha Sapthami', 'Kannada', 'Upendra Kumar'],
  ],
  behag: [
    ['Karedaru Kelade', 'Sanaadi Appanna', 'Kannada', 'G. K. Venkatesh'],
    ['Varamosage Vanamali', 'Bhakta Prahlada', 'Telugu', 'S. Rajeswara Rao', 1967],
  ],
  shankarabharanam: [['Ide Haadu', 'Thirugu Baana', 'Kannada', 'Satyam', 1983]],
};

export const SONGS: Record<string, FilmSong[]> = Object.fromEntries(
  Object.entries(RAW).map(([id, rows]) => [
    id,
    rows.map(([song, film, lang, composer, year]) => ({ song, film, lang, composer, year })),
  ]),
);

export const SONG_SOURCES = [
  { title: 'Raaga of some Tamil Film songs (IIT Madras page)', url: 'https://ed.iitm.ac.in/~raman/music1.html' },
  { title: 'Wikipedia: List of film songs based on ragas', url: 'https://en.wikipedia.org/wiki/List_of_film_songs_based_on_ragas' },
  { title: 'Citizen Matters: Ragas in Kannada movie songs', url: 'https://citizenmatters.in/kannada-movie-songs-and-the-raga-connection/' },
];
