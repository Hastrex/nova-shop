// Статьи сайта: /raksti и /raksti/:slug. Новая статья — ещё один объект в LIST.
// В тексте [[адрес|слова]] становится ссылкой; ссылка на выключенный товар остаётся обычным текстом.
const { db } = require('./db');
const dates = require('./dates');

/** Последний день заказа к ближайшему 14 февраля: «27. janvārim», «27 January», «27 января» */
function valentineDay(s, lang) {
  const today = dates.today();
  const year = Number(today.slice(0, 4)) + (today.slice(5) > '02-14' ? 1 : 0);
  const [, m, d] = dates.lastOrderDay(s, `${year}-02-14`).split('-').map(Number);
  const month = { lv: ['janvārim', 'februārim'], en: ['January', 'February'], ru: ['января', 'февраля'] }[lang][m - 1];
  return lang === 'lv' ? `${d}. ${month}` : `${d} ${month}`;
}

const LIST = [
  {
    slug: 'ko-davinat-latvietim-arzemes',
    date: '2027-01-01',
    image: '/img/products/kruze-latvju-zimes-2.jpg',
    lv: {
      title: 'Ko dāvināt latvietim ārzemēs',
      seo: 'Ko dāvināt latvietim ārzemēs: 8 latviskas dāvanu idejas',
      desc: 'Latviskas dāvanas tuviniekam, kas dzīvo ārzemēs: idejas mammai, tētim, omītei, draugam un kolēģim, un kas jāzina par sūtīšanu uz ES, ASV un citām valstīm.',
      lead: 'Cilvēkam, kas dzīvo tālu no Latvijas, dāvana bieži ir arī sveiciens no mājām. Šeit ir astoņas idejas un padomi, kā to laikus nosūtīt.',
      sections: [
        ['Krūze, ko lieto katru rītu', 'Krūze ir droša izvēle, ja nezināt izmēru vai gaumi. Krūzei [[/product/kruze-latvju-zimes|«Latvju zīmes»]] apkārt ir Auseklis, Jumis, Māra un Saule, bet [[/product/kruze-rupjmaize-un-kafija|«Rupjmaize un kafija»]] liks pasmaidīt ikvienam, kam svešumā visvairāk pietrūkst īstas rudzu maizes.', '/img/products/kruze-rupjmaize-un-kafija-2.jpg'],
        ['Mammai, tētim un omītei', 'Ģimenes dāvanai der vārdi, kurus svešvalodā nepateiksi tāpat. Uz krūzes [[/product/kruze-mila-mamma|«Mīļā mamma»]] ir Māras zīme, uz [[/product/kruze-milais-tetis|«Mīļais tētis»]] Dieva zīme, bet uz [[/product/kruze-mila-omite|«Mīļā omīte»]] Laimas slotiņa. Ko katra zīme nozīmē, varat izlasīt lapā [[/page/zimes|«Latvju zīmju nozīme»]] un pierakstīt klāt kartītē.', '/img/products/kruze-mila-omite-3.jpg'],
        ['Silta cepure ar zīmēm', 'Ziemeļvalstīs, Kanādā vai Īrijas vējā noderēs [[/product/cepure-ar-bumbuli-latvju-zimes|cepure ar bumbuli un izšūtām latvju zīmēm]] vai vienkāršāka [[/product/izsuta-cepure-auseklis|cepure ar Ausekli]]. Izmērs nav jāmin, un latvietis latvieti pa cepuri pazīs arī pūlī.', '/img/products/cepure-ar-bumbuli-latvju-zimes-2.jpg'],
        ['Krekls ar vienu vārdu', '[[/product/t-krekls-labdien|T-krekls «Labdien»]] ir labs sarunas sākums: kolēģi noteikti pajautās, ko tas nozīmē. Ja dāvināsiet kreklu, pirms pasūtīšanas salīdziniet izmēru tabulu preces lapā ar kreklu, ko cilvēks jau valkā.', '/img/products/t-krekls-labdien-2.jpg'],
        ['Jūrmala pie sienas', 'Jaunam dzīvoklim citā valstī der [[/product/plakats-jurmala-30-40|plakāts «Jūrmala»]] ar priedēm un sauli virs jūras. Tas ir 30×40 cm, tāpēc rāmi viegli nopirkt uz vietas, un sūtījums ir viegls.', '/img/products/plakats-jurmala-30-40-2.jpg'],
        ['Kartīte ar jūsu vārdiem', 'Ja gribat nosūtīt tikai sveicienu, izvēlieties [[/product/apsveikuma-kartite-labdien|kartīti «Labdien»]] vai [[/product/apsveikuma-kartite-milu-tevi|«Mīlu tevi»]]. Iekšpusē varam iedrukāt jūsu tekstu, tāpēc kartīti var sūtīt uzreiz saņēmējam.', '/img/products/apsveikuma-kartite-labdien-2.jpg'],
        ['Garša no mājām', 'Mūsu veikalā pārtikas nav, bet rupjmaize, medus, zāļu tēja un konfektes ir dāvana, ko gaida gandrīz katrs. ES robežās to sūtīt ir vienkārši. Ja sūtāt ārpus ES, vispirms pārbaudiet saņēmēja valsts noteikumus: pārtiku, īpaši gaļu un piena produktus, daudzviet ievest nedrīkst.'],
        ['Ja laika vairs nav', '[[/gift-card|Dāvanu karte]] pienāk e-pastā pēc apmaksas. Cilvēks pats izvēlas krāsu un izmēru, un jums nav jāuztraucas par pastu.'],
      ],
      shipTitle: 'Kas jāzina par sūtīšanu',
      ship: (s) => [
        `Katru preci izgatavojam pēc pasūtījuma. Izgatavošana aizņem ${s.processing_days} darba dienas, piegāde ES parasti ${s.delivery_days} darba dienas, ārpus ES ilgāk. Svētku dāvanu pasūtiet vismaz trīs nedēļas iepriekš.`,
        'Pasūtot norādiet saņēmēja adresi, un sūtījums aizceļos tieši pie viņa.',
        'Ārpus ES saņēmējam var prasīt ievedmuitu vai nodokli. Labāk viņu par to brīdināt.',
        'Uz Lielbritāniju mēs pagaidām nesūtām. Cenas pa valstīm ir lapā [[/page/shipping|«Piegāde un apmaksa»]].',
      ],
    },
    en: {
      title: 'What to give a Latvian living abroad',
      seo: 'Gifts for a Latvian living abroad: 8 ideas',
      desc: 'Latvian gifts for someone living away from home: ideas for mum, dad, grandma, a friend or a colleague, and what to know about shipping to the EU, the US and beyond.',
      lead: 'For someone who lives far from Latvia, a gift is often also a hello from home. Here are eight ideas, and tips on sending them in time.',
      sections: [
        ['A mug for every morning', 'A mug is a safe choice when you do not know someone’s size or taste. The [[/product/kruze-latvju-zimes|Latvian signs mug]] carries Auseklis, Jumis, Māra and Saule, and the [[/product/kruze-rupjmaize-un-kafija|“Rye bread and coffee” mug]] will make anyone smile who misses real Latvian rye bread.', '/img/products/kruze-rupjmaize-un-kafija-2.jpg'],
        ['For mum, dad and grandma', 'Some words do not feel the same in another language. The [[/product/kruze-mila-mamma|“Mīļā mamma” (dear mum) mug]] has the sign of Māra, [[/product/kruze-milais-tetis|“Mīļais tētis” (dear dad)]] the sign of Dievs, and [[/product/kruze-mila-omite|“Mīļā omīte” (dear grandma)]] Laima’s broom. Look up what each one means on our [[/page/zimes|Latvian signs page]] and add it to your card.', '/img/products/kruze-mila-omite-3.jpg'],
        ['A warm hat with folk signs', 'For Scandinavia, Canada or the Irish wind, there is a [[/product/cepure-ar-bumbuli-latvju-zimes|pom-pom beanie with embroidered Latvian signs]] or a simpler [[/product/izsuta-cepure-auseklis|Auseklis beanie]]. There is no size to guess, and one Latvian will spot another in any crowd.', '/img/products/cepure-ar-bumbuli-latvju-zimes-2.jpg'],
        ['A t-shirt with one word', 'The [[/product/t-krekls-labdien|“Labdien” t-shirt]] says “good day” and starts conversations: colleagues will ask what it means. Before ordering, compare the size chart on the product page with a t-shirt the person already wears.', '/img/products/t-krekls-labdien-2.jpg'],
        ['Jūrmala on the wall', 'For a new flat in another country, try the [[/product/plakats-jurmala-30-40|Jūrmala poster]] with pine trees and the sun over the sea. It measures 30×40 cm, a standard frame size in Europe. In the US, look for a 12×16 inch frame.', '/img/products/plakats-jurmala-30-40-2.jpg'],
        ['A card with your own words', 'If you only want to say hello, choose the [[/product/apsveikuma-kartite-labdien|“Labdien” card]] or the [[/product/apsveikuma-kartite-milu-tevi|“Mīlu tevi” (I love you) card]]. We can print your text inside, so the card can go straight to the recipient.', '/img/products/apsveikuma-kartite-labdien-2.jpg'],
        ['A taste of home', 'We do not sell food, but rye bread, honey, herbal tea and sweets are welcome almost everywhere. Sending them within the EU is simple. Outside the EU, check the rules of the destination country first: many do not allow food by post, especially meat and dairy.'],
        ['When you are out of time', 'A [[/gift-card|gift card]] arrives by email after payment. The recipient picks the colour and size, and you do not have to worry about the post.'],
      ],
      shipTitle: 'What to know about shipping',
      ship: (s) => [
        `Every item is made to order. Production takes ${s.processing_days} business days and delivery within the EU usually ${s.delivery_days} business days; outside the EU it takes longer. For a holiday gift, order at least three weeks ahead.`,
        'Enter the recipient’s address at checkout and the parcel goes straight to them.',
        'Outside the EU, the recipient may be asked to pay import tax or duty. It is kind to warn them.',
        'We do not ship to the United Kingdom yet. Prices by country are on the [[/page/shipping|Shipping and payment]] page.',
      ],
    },
    ru: {
      title: 'Что подарить латышу за границей',
      seo: 'Что подарить латышу за границей: 8 идей из Латвии',
      desc: 'Латышские подарки близким, которые живут за границей: идеи для мамы, папы, бабушки, друга и коллеги, и что нужно знать о доставке в ЕС, США и другие страны.',
      lead: 'Для человека, который живёт далеко от Латвии, подарок часто ещё и привет из дома. Вот восемь идей и советы, как отправить подарок вовремя.',
      sections: [
        ['Кружка на каждое утро', 'Кружка выручает, когда вы не знаете размер или вкус человека. На кружке [[/product/kruze-latvju-zimes|«Латышские знаки»]] есть Аусеклис, Юмис, Мара и Сауле, а [[/product/kruze-rupjmaize-un-kafija|«Ржаной хлеб и кофе»]] заставит улыбнуться каждого, кто скучает по настоящему латвийскому хлебу.', '/img/products/kruze-rupjmaize-un-kafija-2.jpg'],
        ['Маме, папе и бабушке', 'Некоторые слова на чужом языке звучат не так. На кружке [[/product/kruze-mila-mamma|«Mīļā mamma» (милая мама)]] изображён знак Мары, на [[/product/kruze-milais-tetis|«Mīļais tētis» (милый папа)]] знак Диевса, на [[/product/kruze-mila-omite|«Mīļā omīte» (милая бабушка)]] метёлочка Лаймы. Значение каждого знака есть на странице [[/page/zimes|«Значение латышских знаков»]], его можно написать в открытке.', '/img/products/kruze-mila-omite-3.jpg'],
        ['Тёплая шапка со знаками', 'Для Скандинавии, Канады или ирландского ветра подойдёт [[/product/cepure-ar-bumbuli-latvju-zimes|шапка с помпоном и вышитыми латышскими знаками]] или [[/product/izsuta-cepure-auseklis|шапка с Аусеклисом]] попроще. Размер угадывать не нужно, а латыш узнает латыша по такой шапке даже в толпе.', '/img/products/cepure-ar-bumbuli-latvju-zimes-2.jpg'],
        ['Футболка с одним словом', '[[/product/t-krekls-labdien|Футболка «Labdien»]] помогает начать разговор: коллеги обязательно спросят, что значит это слово. А значит оно «добрый день». Перед заказом сравните таблицу размеров на странице товара с футболкой, которую человек уже носит.', '/img/products/t-krekls-labdien-2.jpg'],
        ['Юрмала на стене', 'Для новой квартиры в другой стране подойдёт [[/product/plakats-jurmala-30-40|постер «Юрмала»]] с соснами и солнцем над морем. Его размер 30×40 см, поэтому рамку легко купить на месте.', '/img/products/plakats-jurmala-30-40-2.jpg'],
        ['Открытка с вашими словами', 'Если хочется просто передать привет, выберите [[/product/apsveikuma-kartite-labdien|открытку «Labdien»]] или [[/product/apsveikuma-kartite-milu-tevi|«Mīlu tevi» (я тебя люблю)]]. Внутри мы можем напечатать ваш текст, поэтому открытку можно отправить сразу получателю.', '/img/products/apsveikuma-kartite-labdien-2.jpg'],
        ['Вкус дома', 'Еду мы не продаём, но ржаному хлебу, мёду, травяному чаю и конфетам рад почти каждый. Внутри ЕС отправить их просто. Если посылка идёт за пределы ЕС, сначала проверьте правила страны получателя: во многие страны нельзя ввозить продукты, особенно мясные и молочные.'],
        ['Если времени уже нет', '[[/gift-card|Подарочный сертификат]] приходит на e-mail после оплаты. Человек сам выберет цвет и размер, а вам не нужно волноваться из-за почты.'],
      ],
      shipTitle: 'Что нужно знать о доставке',
      ship: (s) => [
        `Каждый товар мы делаем под заказ. Изготовление занимает ${s.processing_days} рабочих дней, доставка по ЕС обычно ${s.delivery_days} рабочих дней, за пределы ЕС дольше. Подарок к празднику заказывайте минимум за три недели.`,
        'При заказе укажите адрес получателя, и посылка поедет сразу к нему.',
        'За пределами ЕС с получателя могут взять пошлину или налог. Лучше предупредить его заранее.',
        'В Великобританию мы пока не отправляем. Цены по странам есть на странице [[/page/shipping|«Доставка и оплата»]].',
      ],
    },
  },
  {
    slug: 'ko-davinat-valentindiena',
    date: '2027-01-01',
    image: '/img/products/kruze-milu-tevi-4.jpg',
    lv: {
      title: 'Ko dāvināt Valentīndienā',
      seo: 'Ko dāvināt Valentīndienā: latviskas dāvanas ar vārdiem «Mīlu tevi»',
      desc: 'Dāvanu idejas Valentīndienai viņai un viņam: krūze ar jūsu vārdiem, kartīte ar savu tekstu, krekls, hūdijs un plakāts «Mīlu tevi». Un ko uzrakstīt kartītē latviski.',
      lead: 'Labai dāvanai 14. februārī nav jābūt lielai. Pietiek, ja no tās var saprast, ka domājāt tieši par šo cilvēku. Šeit ir idejas un vārdi kartītei.',
      sections: [
        ['Krūze ar jūsu vārdiem', 'Uz krūzes [[/product/kruze-milu-tevi|«Mīlu tevi»]] varam uzdrukāt arī vārdu vai abus vārdus, piemēram, «JĀNIS & LĪGA». Ierakstiet tekstu preces lapā pirms pasūtīšanas, tas ir bez piemaksas. Pārbaudiet burtus un garumzīmes, jo drukāsim tieši to, ko ierakstīsiet.', '/img/products/kruze-milu-tevi-4.jpg'],
        ['Kartīte, ko gribas paturēt', '[[/product/apsveikuma-kartite-milu-tevi|Kartītē «Mīlu tevi»]] var būt jūsu teksts, līdz 200 zīmēm. Ja esat tālu viens no otra, norādiet saņēmēja adresi, un kartīte aizceļos tieši pie viņa.', '/img/products/apsveikuma-kartite-milu-tevi-2.jpg'],
        ['Kaut kas silts viņai vai viņam', '[[/product/hudijs-milu-tevi|Hūdijs «Mīlu tevi»]] der abiem, tikai izmērs katram savs. Vienkāršāka izvēle ir [[/product/t-krekls-milu-tevi|balts T-krekls]] ar to pašu sirdi. Izmēru visdrošāk noteikt, izmērot apģērbu, ko cilvēks jau valkā, un salīdzinot ar tabulu preces lapā.', '/img/products/hudijs-milu-tevi-2.jpg'],
        ['Dāvana mājai', '[[/product/plakats-milu-tevi-30-40|Plakāts «Mīlu tevi»]] 30×40 cm izskatās labi guļamistabā vai virs rakstāmgalda. Ja kopā esat nesen, tas ir mierīgāks žests nekā liela dāvana.', '/img/products/plakats-milu-tevi-30-40-2.jpg'],
        ['Soma katrai dienai', '[[/product/auduma-soma-milu-tevi|Auduma soma]] nav dāvana, kas nostāv plauktā. Ar to iet uz tirgu, darbu un pludmali, un «Mīlu tevi» iet līdzi.', '/img/products/auduma-soma-milu-tevi-2.jpg'],
        ['Ja gribat vairāk par vienu lietu', '[[/sets|Dāvanu komplektos]] jau ir salikts kopā: krūze un kartīte, divas krūzes pārim vai krekls ar krūzi un kartīti. Krekliem izmēru izvēlaties paši.'],
        ['Ko uzrakstīt kartītē', 'Ja vārdi nenāk prātā, ņemiet kādu no šiem: «Ar tevi man ir mājas.» «Man patīk mūsu ikdiena.» «Paldies, ka esi.» «Es izvēlētos tevi vēlreiz.» «Man tevis pietrūkst, drīz tiksimies.» Viens īsts teikums ir labāks nekā garš dzejolis no interneta.'],
        ['Ja atcerējāties 13. februārī', '[[/gift-card|Dāvanu karte]] pienāk e-pastā pēc apmaksas. Pierakstiet klāt ar roku, ko kopā varētu izvēlēties, un tā vairs nebūs dāvana pēdējā brīdī.'],
      ],
      shipTitle: 'Kad pasūtīt',
      ship: (s) => [
        `Katru preci izgatavojam pēc pasūtījuma: ${s.processing_days} darba dienas izgatavošanai un parasti ${s.delivery_days} darba dienas piegādei ES.`,
        `Lai dāvana Latvijā vai ES paspētu atnākt līdz 14. februārim, pasūtiet līdz ${valentineDay(s, 'lv')}. Ārpus ES pasūtiet agrāk.`,
        'Visas «Mīlu tevi» dāvanas vienuviet: [[/valentindiena|Dāvanas Valentīndienai]].',
      ],
    },
    en: {
      title: 'What to give on Valentine’s Day',
      seo: 'Latvian Valentine’s Day gifts: “Mīlu tevi” means I love you',
      desc: 'Valentine’s gift ideas with the Latvian words “Mīlu tevi” (I love you): a mug with your names, a card with your own text, a hoodie, a poster. Plus what to write in Latvian.',
      lead: '“Mīlu tevi” is Latvian for “I love you”. If your person is Latvian, or you fell in love in Latvia, these words say more than another box of chocolates. Here are some ideas.',
      sections: [
        ['A mug with your names', 'We can print a name, or both names, on the [[/product/kruze-milu-tevi|“Mīlu tevi” mug]], for example “JĀNIS & LĪGA”. Type the text on the product page before ordering; it costs nothing extra. Check the spelling, because we print exactly what you type.', '/img/products/kruze-milu-tevi-4.jpg'],
        ['A card worth keeping', 'The [[/product/apsveikuma-kartite-milu-tevi|“Mīlu tevi” card]] can carry your own text inside, up to 200 characters. If you are far apart, enter the recipient’s address and the card goes straight to them.', '/img/products/apsveikuma-kartite-milu-tevi-2.jpg'],
        ['Something warm for her or him', 'The [[/product/hudijs-milu-tevi|“Mīlu tevi” hoodie]] suits both of you, just in different sizes. A simpler choice is the [[/product/t-krekls-milu-tevi|white t-shirt]] with the same heart. The safest way to find the size is to measure something the person already wears and compare it with the chart on the product page.', '/img/products/hudijs-milu-tevi-2.jpg'],
        ['A gift for the home', 'The [[/product/plakats-milu-tevi-30-40|“Mīlu tevi” poster]], 30×40 cm, looks good in a bedroom or above a desk. If you have not been together long, it is a calmer gesture than a big present.', '/img/products/plakats-milu-tevi-30-40-2.jpg'],
        ['A bag for every day', 'The [[/product/auduma-soma-milu-tevi|tote bag]] will not sit on a shelf. It goes to the market, to work and to the beach, and “Mīlu tevi” goes with it.', '/img/products/auduma-soma-milu-tevi-2.jpg'],
        ['If you want more than one thing', 'Our [[/sets|gift sets]] are already put together: a mug and a card, two mugs for a couple, or a t-shirt with a mug and a card. You choose the t-shirt size.'],
        ['What to write in Latvian', 'A few lines you can copy: “Mīlu tevi” (I love you). “Paldies, ka esi” (Thank you for being there). “Ar tevi man ir mājas” (With you I am home). “Es izvēlētos tevi vēlreiz” (I would choose you again). “Man tevis pietrūkst” (I miss you).'],
        ['If you remembered on 13 February', 'A [[/gift-card|gift card]] arrives by email after payment. Add a handwritten note about what you could choose together, and it no longer feels last-minute.'],
      ],
      shipTitle: 'When to order',
      ship: (s) => [
        `Every item is made to order: ${s.processing_days} business days for production and usually ${s.delivery_days} business days for delivery within the EU.`,
        `For the gift to arrive in Latvia or the EU by 14 February, order by ${valentineDay(s, 'en')}. Outside the EU, order earlier.`,
        'All “Mīlu tevi” gifts in one place: [[/valentindiena|Valentine’s Day gifts]].',
      ],
    },
    ru: {
      title: 'Что подарить на День святого Валентина',
      seo: 'Что подарить на День святого Валентина: подарки «Mīlu tevi» из Латвии',
      desc: 'Идеи подарков на 14 февраля для неё и для него: кружка с вашими именами, открытка со своим текстом, футболка, худи и постер «Mīlu tevi». И что написать по-латышски.',
      lead: 'Хороший подарок на 14 февраля не обязан быть большим. Достаточно, чтобы по нему было видно: вы думали именно об этом человеке. «Mīlu tevi» по-латышски значит «я тебя люблю». Вот несколько идей и слова для открытки.',
      sections: [
        ['Кружка с вашими именами', 'На кружке [[/product/kruze-milu-tevi|«Mīlu tevi»]] мы можем напечатать имя или оба имени, например «JĀNIS & LĪGA». Впишите текст на странице товара перед заказом, доплаты нет. Проверьте буквы: мы напечатаем ровно то, что вы написали.', '/img/products/kruze-milu-tevi-4.jpg'],
        ['Открытка, которую хочется сохранить', 'Внутри [[/product/apsveikuma-kartite-milu-tevi|открытки «Mīlu tevi»]] может быть ваш текст, до 200 знаков. Если вы далеко друг от друга, укажите адрес получателя, и открытка поедет сразу к нему.', '/img/products/apsveikuma-kartite-milu-tevi-2.jpg'],
        ['Что-то тёплое для неё или для него', '[[/product/hudijs-milu-tevi|Худи «Mīlu tevi»]] подойдёт обоим, только размер у каждого свой. Вариант попроще: [[/product/t-krekls-milu-tevi|белая футболка]] с тем же сердцем. Надёжнее всего измерить вещь, которую человек уже носит, и сравнить с таблицей на странице товара.', '/img/products/hudijs-milu-tevi-2.jpg'],
        ['Подарок для дома', '[[/product/plakats-milu-tevi-30-40|Постер «Mīlu tevi»]] 30×40 см хорошо смотрится в спальне или над рабочим столом. Если вы вместе недавно, это более спокойный жест, чем большой подарок.', '/img/products/plakats-milu-tevi-30-40-2.jpg'],
        ['Сумка на каждый день', '[[/product/auduma-soma-milu-tevi|Сумка из ткани]] не будет пылиться на полке. С ней ходят на рынок, на работу и на пляж, и «Mīlu tevi» всегда рядом.', '/img/products/auduma-soma-milu-tevi-2.jpg'],
        ['Если хочется подарить больше', 'В [[/sets|подарочных наборах]] всё уже собрано: кружка и открытка, две кружки для пары или футболка с кружкой и открыткой. Размер футболки вы выбираете сами.'],
        ['Что написать в открытке по-латышски', 'Несколько фраз, которые можно переписать: «Mīlu tevi» (я тебя люблю). «Paldies, ka esi» (спасибо, что ты есть). «Ar tevi man ir mājas» (с тобой я дома). «Es izvēlētos tevi vēlreiz» (я бы выбрал тебя снова). «Man tevis pietrūkst» (мне тебя не хватает).'],
        ['Если вспомнили 13 февраля', '[[/gift-card|Подарочный сертификат]] приходит на e-mail после оплаты. Допишите от руки, что вы могли бы выбрать вместе, и он уже не будет выглядеть подарком в последний момент.'],
      ],
      shipTitle: 'Когда заказывать',
      ship: (s) => [
        `Каждый товар мы делаем под заказ: ${s.processing_days} рабочих дней на изготовление и обычно ${s.delivery_days} рабочих дней на доставку по ЕС.`,
        `Чтобы подарок успел прийти в Латвию или ЕС к 14 февраля, закажите до ${valentineDay(s, 'ru')} включительно. За пределы ЕС заказывайте раньше.`,
        'Все подарки «Mīlu tevi» на одной странице: [[/valentindiena|Подарки ко Дню святого Валентина]].',
      ],
    },
  },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Текст статьи → HTML: экранирование и ссылки [[адрес|слова]] */
function html(text) {
  return esc(text).replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (_, href, words) => {
    const m = href.match(/^\/product\/(.+)$/);
    const ok = !m || db.prepare('SELECT 1 FROM products WHERE slug = ? AND active = 1').get(m[1]);
    return ok ? `<a href="${href}">${words}</a>` : words;
  });
}

const view = (a, lang) => ({ slug: a.slug, date: a.date, image: a.image, path: `/raksti/${a.slug}`, ...(a[lang] || a.lv) });
const list = (lang) => LIST.map((a) => view(a, lang)).sort((x, y) => (x.date < y.date ? 1 : -1));
const get = (slug, lang) => { const a = LIST.find((x) => x.slug === slug); return a ? view(a, lang) : null; };
const paths = () => ['/raksti', ...LIST.map((a) => `/raksti/${a.slug}`)];

/** Разметка статьи для Google вместе с хлебными крошками */
function jsonLd(L, lang, a) {
  const url = (p) => `${L.baseUrl}${p}?lang=${lang}`;
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: a.title, description: a.desc, inLanguage: lang, datePublished: a.date, mainEntityOfPage: url(a.path),
      image: [`${L.siteUrl}${a.image}`], author: { '@type': 'Organization', name: L.s.store_name, url: `${L.baseUrl}/` },
      publisher: { '@type': 'Organization', name: L.s.store_name, logo: { '@type': 'ImageObject', url: `${L.siteUrl}/img/brand/apple-touch-icon.png` } } },
    { '@type': 'BreadcrumbList', itemListElement: [[L.t('Sākums'), '/'], [L.t('Raksti'), '/raksti'], [a.title, a.path]].map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url(p) })) },
  ] }).replace(/</g, '\\u003c');
}

module.exports = { list, get, paths, html, jsonLd };
