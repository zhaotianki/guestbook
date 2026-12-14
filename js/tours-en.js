// =====================================================================
// English text for the sample tours, regions and cities
// (added on top of the Chinese / Japanese data in tours-data.js)
// =====================================================================
(function () {
  const REG = { hokkaido: 'Hokkaido', tohoku: 'Tohoku', kanto: 'Kanto', chubu: 'Chubu', kansai: 'Kansai', chugoku: 'Chugoku', shikoku: 'Shikoku', kyushu: 'Kyushu', okinawa: 'Okinawa' };
  const CITY = { '札幌': 'Sapporo', '小樽': 'Otaru', '函館': 'Hakodate', '富良野': 'Furano', '仙台': 'Sendai', '松島': 'Matsushima', '青森': 'Aomori', '角館': 'Kakunodate',
    '東京': 'Tokyo', '横浜': 'Yokohama', '鎌倉': 'Kamakura', '日光': 'Nikko', '箱根': 'Hakone', '名古屋': 'Nagoya', '金沢': 'Kanazawa', '高山': 'Takayama', '河口湖': 'Lake Kawaguchi',
    '白川郷': 'Shirakawa-go', '京都': 'Kyoto', '大阪': 'Osaka', '奈良': 'Nara', '神戸': 'Kobe', '広島': 'Hiroshima', '宮島': 'Miyajima', '岡山': 'Okayama', '倉敷': 'Kurashiki',
    '松山': 'Matsuyama', '高松': 'Takamatsu', '徳島': 'Tokushima', '高知': 'Kochi', '福岡': 'Fukuoka', '長崎': 'Nagasaki', '熊本': 'Kumamoto', '別府': 'Beppu', '鹿児島': 'Kagoshima',
    '那覇': 'Naha', '北谷': 'Chatan', '本部': 'Motobu', '恩納': 'Onna' };
  (window.REGIONS || []).forEach(r => { r.name.en = REG[r.id] || r.en; (r.cities || []).forEach(c => { c.en = CITY[c.ja] || c.ja; }); });

  // id: [title, summary, [[stop name, note], ...], [food, stay, transport]]
  const T = {
    'tokyo-classic': ['Classic Tokyo in a Day', 'From the forest of Meiji Shrine to old-town Asakusa — Tokyo old and new in one day.',
      [['Meiji Jingu', 'The approach is quietest early in the morning.'], ['Shibuya Crossing', 'One of the busiest crossings in the world; lots of lunch spots nearby.'],
       ['Senso-ji', 'Kaminarimon gate and Nakamise street — snack as you stroll.'], ['Tokyo Skytree', 'Go up at dusk to catch both sunset and the night view.']],
      ['Asakusa: ningyo-yaki, menchi-katsu. Shibuya: ramen, sushi.', 'Ueno or Asakusa for value; Shinjuku for transport.', 'Get a Suica card; the JR Yamanote Line and Tokyo Metro cover everything.']],
    'nikko-day': ['Nikko World Heritage Day Trip', 'The dazzling Toshogu shrine and mountain waterfalls — a classic day trip from Tokyo.',
      [['Shinkyo Bridge', 'The vermilion bridge is the gateway to Nikko.'], ['Nikko Toshogu', 'Don\'t miss the "Three Wise Monkeys" and "Sleeping Cat" carvings.'],
       ['Kegon Falls', 'One of Japan\'s three great waterfalls; stunning in autumn.']],
      ['Try yuba (tofu skin), a Nikko speciality.', 'Stay a night at Kinugawa Onsen.', 'Tobu line from Asakusa to Tobu-Nikko, then buses to each sight.']],
    'hakone-fuji': ['Hakone Onsen & Mt Fuji, 2 Days', 'Day 1: hot springs and a volcano. Day 2: photograph Mt Fuji at Lake Kawaguchi.',
      [['Hakone-Yumoto', 'Gateway to the onsen town; leave your luggage here.'], ['Owakudani', 'Volcanic vents — try the famous black eggs.'],
       ['Hakone Shrine (Lake Ashi)', 'The "Torii of Peace" in the lake is a top photo spot.'], ['Lake Kawaguchi', 'On clear days Mt Fuji reflects in the lake.'],
       ['Arakurayama Sengen Park', 'The classic pagoda-and-Fuji view.'], ['Oshino Hakkai', 'Crystal-clear ponds fed by Fuji snowmelt.']],
      ['Hakone: soba. Kawaguchiko: houtou noodles.', 'Stay a night at a ryokan with hot springs.', 'The Hakone Free Pass covers ropeways and boats; buses around Kawaguchiko.']],
    'kanazawa-day': ['Kanazawa, "Little Kyoto"', 'A great garden, a modern art museum and teahouse streets — tradition meets today.',
      [['Omicho Market', 'Seafood rice bowl for breakfast.'], ['Kenroku-en', 'One of Japan\'s three great gardens, beautiful in every season.'],
       ['21st Century Museum of Contemporary Art', 'Famous for "The Swimming Pool" installation.'], ['Higashi Chaya District', 'Try the gold-leaf ice cream.']],
      ['Seafood bowls, Kanazawa curry, oden.', 'Stay near Kanazawa Station.', 'The loop bus covers all main sights.']],
    'kyoto-classic': ['Classic Kyoto in a Day', 'Thousands of torii gates, the Kiyomizu stage, stone lanes and Gion — the essential Kyoto route.',
      [['Fushimi Inari Taisha', 'Fewer people in the morning — best for torii photos.'], ['Kiyomizu-dera', 'Home of the famous wooden stage.'],
       ['Ninenzaka & Sannenzaka', 'Stone-paved slopes made for snacking.'], ['Gion & Hanamikoji', 'With luck you may see a maiko at dusk.'],
       ['Nishiki Market', '"Kyoto\'s Kitchen" — most shops close in the early evening.']],
      ['Yudofu, matcha sweets, Kyoto ramen.', 'Stay around Shijo-Kawaramachi or Kyoto Station.', 'City buses get crowded — combine with the subway and Keihan line.']],
    'kyoto-nara': ['Kyoto Arashiyama & Nara, 2 Days', 'Kinkaku-ji and the bamboo grove, then meet the deer of Nara on day 2.',
      [['Kinkaku-ji', 'On clear days the Golden Pavilion reflects in the pond.'], ['Arashiyama Bamboo Grove', 'Go early for fewer people and great light.'],
       ['Togetsukyo Bridge', 'The iconic view of Arashiyama.'], ['Nara Park', 'Buy deer crackers and feed the deer.'],
       ['Todai-ji', 'One of the world\'s largest wooden buildings, with the Great Buddha.'], ['Kasuga Taisha', 'Thousands of stone and bronze lanterns.']],
      ['Arashiyama: yudofu. Nara: persimmon-leaf sushi, kuzu mochi.', 'Stay in Kyoto; visit Nara as a day trip.', 'Kintetsu line from Kyoto to Nara takes about 40 minutes.']],
    'osaka-food': ['Osaka Food Lover\'s Day', 'Osaka Castle history plus the food of Kuromon Market, Dotonbori and Shinsekai.',
      [['Osaka Castle', 'The main keep and moat park.'], ['Kuromon Market', 'Seafood and wagyu skewers — perfect for lunch.'],
       ['Shinsaibashi-suji', 'A covered shopping street — fine even when it rains.'], ['Dotonbori', 'Takoyaki, okonomiyaki and the Glico running man.'],
       ['Shinsekai & Tsutenkaku', 'Kushikatsu for dinner — "no double dipping"!']],
      ['Takoyaki, okonomiyaki, kushikatsu, crab.', 'Stay in Namba or Shinsaibashi for evening walks.', 'The Midosuji subway line links most sights.']],
    'hiroshima-miyajima': ['Hiroshima & Miyajima in a Day', 'Peace Memorial Park in the morning, the floating torii of Miyajima in the afternoon.',
      [['Atomic Bomb Dome', 'A UNESCO World Heritage Site.'], ['Peace Memorial Park', 'Visit the Peace Memorial Museum.'],
       ['Itsukushima Shrine', 'At high tide the torii seems to float — check the tide table.']],
      ['Hiroshima-style okonomiyaki, grilled oysters, momiji manju.', 'Stay near Hiroshima Station, or overnight on Miyajima.', 'Trams in the city; JR to Miyajimaguchi, then a 10-minute ferry.']],
    'dogo-matsuyama': ['Matsuyama Castle & Dogo Onsen', 'Climb an original castle keep, then soak in one of Japan\'s oldest hot springs.',
      [['Matsuyama Castle', 'Take the ropeway up for views over the city and the Seto Inland Sea.'], ['Dogo Haikara-dori', 'Mikan juice and Botchan dango.'],
       ['Dogo Onsen Honkan', 'A charming wooden public bathhouse.']],
      ['Tai-meshi (sea bream rice), citrus sweets.', 'Stay at a ryokan in Dogo Onsen.', 'Iyotetsu trams, including the retro "Botchan Train".']],
    'fukuoka-yatai': ['Fukuoka & Dazaifu in a Day', 'Pray at Dazaifu in the morning, eat tonkotsu ramen at Nakasu food stalls at night.',
      [['Dazaifu Tenmangu', 'Shrine of the god of learning; try umegae-mochi.'], ['Fukuoka Tower', 'Right next to Seaside Momochi beach.'],
       ['Canal City Hakata', 'Shopping and fountain shows.'], ['Nakasu Yatai', 'Riverside food stalls: tonkotsu ramen and oden.']],
      ['Tonkotsu ramen, mentaiko, motsunabe.', 'Stay in Hakata or Tenjin — close to the airport too.', 'Nishitetsu line from Tenjin to Dazaifu, about 30 minutes.']],
    'okinawa-2d': ['Okinawa Islands, 2 Days', 'Ryukyu culture in Naha, then up the coast to the aquarium and Kouri Island.',
      [['Shuri Castle', 'Royal castle of the Ryukyu Kingdom; parts are being restored — check before visiting.'], ['Kokusai-dori', 'Souvenirs and Okinawan ice cream.'],
       ['Okinawa Churaumi Aquarium', 'Whale sharks in the giant tank.'], ['Kouri Bridge', 'A drive across emerald-green sea.']],
      ['Okinawa soba, goya champuru, taco rice.', 'Night 1 in Naha; a beach resort in the north for night 2.', 'Monorail in Naha; rent a car for the north (international licence needed).']],
    'sapporo-otaru': ['Sapporo & Otaru, 2 Days', 'Markets and beer in Sapporo, then romantic Otaru Canal on day 2.',
      [['Nijo Market', 'Sea urchin and crab rice bowls for breakfast.'], ['Odori Park & TV Tower', 'Main venue of the Sapporo Snow Festival in winter.'],
       ['Sapporo Beer Museum', 'Jingisukan lamb barbecue next door for dinner.'], ['Otaru Canal', 'Most romantic when the lamps come on at dusk.'],
       ['Sakaimachi-dori', 'Glass crafts, the music box museum and sweets.']],
      ['Seafood bowls, soup curry, jingisukan, miso ramen.', 'Stay near Sapporo Station or Susukino.', 'JR rapid train Sapporo–Otaru takes about 35 minutes. Watch your step in winter.']],
    'sendai-matsushima': ['Sendai & Matsushima in a Day', 'Matsushima, one of Japan\'s Three Views, plus Sendai\'s famous beef tongue.',
      [['Matsushima Bay', 'A cruise past more than 200 islets.'], ['Zuigan-ji', 'A national-treasure temple rebuilt by Date Masamune.'],
       ['Sendai Castle Ruins', 'The Date Masamune statue and a view over Sendai.']],
      ['Grilled beef tongue, zunda mochi, Matsushima oysters.', 'Stay near Sendai Station.', 'JR Senseki line from Sendai to Matsushima-Kaigan, about 40 minutes.']]
  };
  window.addTourEnglish = function (tr) {
    const e = T[tr.id]; if (!e) return tr;
    tr.title = Object.assign({}, tr.title, { en: (tr.title && tr.title.en) || e[0] });
    tr.summary = Object.assign({}, tr.summary, { en: (tr.summary && tr.summary.en) || e[1] });
    const sample = (window.SAMPLE_TOURS || []).find(x => x.id === tr.id);
    (tr.stops || []).forEach((s, i) => {
      if (!e[2][i] || !sample || !sample.stops[i] || (s.name && sample.stops[i].name && s.name.ja !== sample.stops[i].name.ja)) return;
      s.name = Object.assign({}, s.name, { en: (s.name && s.name.en) || e[2][i][0] });
      s.note = Object.assign({}, s.note, { en: (s.note && s.note.en) || e[2][i][1] });
    });
    tr.tips = tr.tips || {};
    ['food', 'stay', 'transport'].forEach((k, i) => { tr.tips[k] = Object.assign({}, tr.tips[k], { en: (tr.tips[k] && tr.tips[k].en) || e[3][i] }); });
    return tr;
  };
  (window.SAMPLE_TOURS || []).forEach(window.addTourEnglish);
})();
