/**
 * Тексты для поисковиков: заголовки, описания и вступления разделов каталога, разметка сайта и страницы о знаках.
 * Ключ — slug раздела. Раздела без текста здесь страница показывает как раньше.
 */
const CATS = {
  kruzes: {
    lv: ['Krūzes ar latvju zīmēm un latviešu uzrakstiem', 'Keramikas krūzes 330 ml ar latvju zīmēm un uzrakstiem latviski: Auseklis, «Mīlu tevi», «Mīļā mamma», «Labdien». Apdruka abās pusēs, piegāde Latvijā un ES.', 'Baltas keramikas krūzes ar pašu zīmētiem dizainiem: latvju zīmes, vārdi latviski un joki par rupjmaizi. Dāvana mammai, tētim, omītei, kolēģim vai draugam ārzemēs. Krūzi «Mīlu tevi» varam izgatavot ar jūsu vārdu.'],
    en: ['Latvian mugs: folk signs and Latvian words', 'Ceramic 330 ml mugs with Latvian folk signs and words: Auseklis, “Mīlu tevi”, “Labdien”. Printed on both sides, made to order, shipped across the EU and to the US.', 'White ceramic mugs with our own designs: Latvian folk signs, Latvian words and a joke about rye bread. A gift for family, a colleague or anyone abroad who misses Latvia. The “Mīlu tevi” mug can carry a name of your choice.'],
    ru: ['Кружки с латышскими знаками и надписями', 'Керамические кружки 330 мл с латышскими знаками и надписями: Аусеклис, «Mīlu tevi», «Mīļā mamma», «Labdien». Печать с двух сторон, доставка по Латвии и ЕС.', 'Белые керамические кружки с нашими рисунками: латышские знаки, слова на латышском и шутка про ржаной хлеб. Подарок маме, папе, бабушке, коллеге или другу за границей. Кружку «Mīlu tevi» можем сделать с вашим именем.'],
  },
  apgerbs: {
    lv: ['T-krekli un hūdiji ar latvju zīmēm', 'Kokvilnas T-krekli un silti hūdiji ar latvju zīmēm un uzrakstiem latviski: Auseklis, «Mīlu tevi», «Labdien», Jūrmala. Izgatavojam pēc pasūtījuma, piegāde Latvijā un ES.', 'T-krekli un hūdiji ar pašu zīmētiem latviskiem dizainiem: latvju zīmes, pilsētas un vārdi, ko saprot savējie. Ikdienai, 18. novembrim, Dziesmu svētkiem un dāvanai. Pie katras preces ir izmēru tabula.'],
    en: ['Latvian t-shirts and hoodies with folk signs', 'Cotton t-shirts and warm hoodies with Latvian folk signs and words: Auseklis, “Mīlu tevi”, “Labdien”, Jūrmala. Made to order, shipped across the EU and to the US.', 'T-shirts and hoodies with our own Latvian designs: folk signs, places and words that Latvians recognise at once. For everyday wear, Independence Day, the Song Festival or a gift. Every item has a size chart.'],
    ru: ['Футболки и худи с латышскими знаками', 'Хлопковые футболки и тёплые худи с латышскими знаками и надписями: Аусеклис, «Mīlu tevi», «Labdien», Юрмала. Делаем под заказ, доставка по Латвии и ЕС.', 'Футболки и худи с нашими латышскими рисунками: знаки, города и слова, которые узнают свои. На каждый день, на 18 ноября, на Праздник песни и в подарок. У каждого товара есть таблица размеров.'],
  },
  cepures: {
    lv: ['Cepures ar Ausekli un latvju zīmēm', 'Ziemas cepures un beisbola cepures ar izšūtu Ausekli, latvju zīmēm un uzrakstu «Labdien». Izgatavojam pēc pasūtījuma, piegāde Latvijā un ES.', 'Cepures ar izšuvumu: siltas ziemai un beisbola cepures vasarai. Auseklis tradicionāli tiek uzskatīts par aizsargzīmi, tāpēc cepure ar to ir arī laba dāvana.'],
    en: ['Latvian hats with Auseklis and folk signs', 'Winter beanies and baseball caps embroidered with Auseklis, Latvian folk signs and “Labdien”. Made to order, shipped across the EU and to the US.', 'Embroidered hats: warm beanies for winter and caps for summer. Auseklis is traditionally seen as a protective sign, which makes a hat with it a good gift too.'],
    ru: ['Шапки и бейсболки с Аусеклисом', 'Зимние шапки и бейсболки с вышитым Аусеклисом, латышскими знаками и надписью «Labdien». Делаем под заказ, доставка по Латвии и ЕС.', 'Головные уборы с вышивкой: тёплые шапки на зиму и бейсболки на лето. Аусеклис по традиции считается оберегом, поэтому шапка с ним ещё и хороший подарок.'],
  },
  plakati: {
    lv: ['Plakāti ar latvju zīmēm 30×40 cm', 'Plakāti mājai un birojam ar latvju zīmēm, Ausekli, Jūrmalu un «Mīlu tevi». Matēts papīrs, 30×40 cm, piegāde Latvijā un ES.', 'Plakāti ar latviskiem motīviem viesistabai, guļamistabai vai birojam. Izmērs 30×40 cm der standarta rāmim. Rāmis komplektā nav iekļauts.'],
    en: ['Latvian posters with folk signs, 30×40 cm', 'Posters for home and office with Latvian folk signs, Auseklis, Jūrmala and “Mīlu tevi”. Matte paper, 30×40 cm, shipped across the EU and to the US.', 'Posters with Latvian motifs for the living room, bedroom or office. The 30×40 cm size fits a standard frame. The frame is not included.'],
    ru: ['Постеры с латышскими знаками 30×40 см', 'Постеры для дома и офиса с латышскими знаками, Аусеклисом, Юрмалой и «Mīlu tevi». Матовая бумага, 30×40 см, доставка по Латвии и ЕС.', 'Постеры с латышскими мотивами для гостиной, спальни или офиса. Размер 30×40 см подходит к стандартной рамке. Рамка в комплект не входит.'],
  },
  somas: {
    lv: ['Auduma somas ar uzrakstiem latviski', 'Auduma somas ar uzrakstiem «Mīlu tevi» un «Labdien». Ikdienai, tirgum un dāvanai. Izgatavojam pēc pasūtījuma, piegāde Latvijā un ES.', 'Auduma somas tirgum, grāmatām un ikdienai ar vārdiem, ko saprot katrs latvietis. Ērta un praktiska dāvana.'],
    en: ['Tote bags with Latvian words', 'Tote bags with “Mīlu tevi” and “Labdien”. For everyday use, the market or a gift. Made to order, shipped across the EU and to the US.', 'Tote bags for the market, books and everyday use with words every Latvian knows. A simple and practical gift.'],
    ru: ['Сумки из ткани с надписями на латышском', 'Сумки из ткани с надписями «Mīlu tevi» и «Labdien». На каждый день, на рынок и в подарок. Делаем под заказ, доставка по Латвии и ЕС.', 'Сумки для рынка, книг и повседневных дел со словами, которые знает каждый латыш. Простой и полезный подарок.'],
  },
  'sikumi-un-kartites': {
    lv: ['Apsveikuma kartītes un uzlīmes latviski', 'Apsveikuma kartītes «Mīlu tevi» un «Labdien» ar jūsu tekstu un uzlīmes ar Ausekli. Mazas dāvanas ar latviešu dizainu, piegāde Latvijā un ES.', 'Kartītes un uzlīmes, ko pielikt dāvanai vai nosūtīt draugam. Kartītē varam iedrukāt jūsu tekstu.'],
    en: ['Latvian greeting cards and stickers', 'Greeting cards “Mīlu tevi” and “Labdien” with your own text inside, and Auseklis stickers. Small gifts with Latvian design.', 'Cards and stickers to add to a gift or send to a friend. We can print your own text inside the card.'],
    ru: ['Открытки и наклейки на латышском', 'Открытки «Mīlu tevi» и «Labdien» с вашим текстом внутри и наклейки с Аусеклисом. Небольшие подарки с латышским дизайном, доставка по Латвии и ЕС.', 'Открытки и наклейки, чтобы добавить к подарку или отправить другу. Внутри открытки можем напечатать ваш текст.'],
  },
};
const ALL = {
  lv: ['Dāvanas un apģērbs ar latvju zīmēm', 'Viss Topbaltic katalogs: krekli, hūdiji, cepures, krūzes, plakāti un somas ar latvju zīmēm un uzrakstiem latviski. Piegāde Latvijā un ES.'],
  en: ['Latvian gifts and clothing with folk signs', 'The full Topbaltic catalogue: t-shirts, hoodies, hats, mugs, posters and bags with Latvian folk signs and words. Shipped across the EU and to the US.'],
  ru: ['Подарки и одежда с латышскими знаками', 'Весь каталог Topbaltic: футболки, худи, шапки, кружки, постеры и сумки с латышскими знаками и надписями. Доставка по Латвии и ЕС.'],
};

/** { title, desc, intro } раздела или всего каталога; null — текста нет */
function catalog(slug, lang) {
  const row = slug ? CATS[slug] && CATS[slug][lang] : ALL[lang];
  return row ? { title: row[0], desc: row[1], intro: row[2] || '' } : null;
}

const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

/** Название сайта для выдачи Google и связь с соцсетями: имя похоже на чужую фирму «Top Baltic» */
function siteJsonLd(L) {
  const url = `${L.baseUrl}/`;
  const same = ['social_facebook', 'social_instagram', 'social_pinterest', 'social_tiktok', 'social_youtube'].map((k) => L.s[k]).filter((u) => /^https:\/\//.test(u || ''));
  return json({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', '@id': `${url}#site`, name: L.s.store_name, alternateName: new URL(url).hostname, url, inLanguage: ['lv', 'en', 'ru'], publisher: { '@id': `${url}#org` } },
    { '@type': 'OnlineStore', '@id': `${url}#org`, name: L.s.store_name, url, logo: `${L.siteUrl}/img/brand/apple-touch-icon.png`, ...(L.s.support_email ? { email: L.s.support_email } : {}), ...(same.length ? { sameAs: same } : {}) },
  ] });
}

/** Хлебные крошки: [[название, путь], …] */
function crumbsJsonLd(L, lang, items) {
  return json({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${L.baseUrl}${path}${path.includes('?') ? '&' : '?'}lang=${lang}` })) });
}

module.exports = { catalog, siteJsonLd, crumbsJsonLd };
