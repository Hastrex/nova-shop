/**
 * Языки витрины: латышский (основной) и английский.
 * Ключ перевода — латышская фраза; если перевода нет, показывается латышский текст.
 * Админка не переводится и остаётся на русском.
 */
const { money } = require('./util');

const LANGS = ['lv', 'en', 'ru'];
const RU = require('./i18n-ru');
const RU_FEW = { preces: 'товара', varianti: 'варианта' };
const DEFAULT_LANG = 'lv';

const EN = {
  'Izmantojam tikai nepieciešamās sīkdatnes.': 'We only use necessary cookies.',
  'Labi': 'OK',
  'Dāvanas latviešiem ārzemēs': 'Gifts for Latvians abroad',
  'Krūzes, cepures un kartītes ar latvju zīmēm un vārdiem tiem, kas dzīvo tālu no Latvijas. Pasūtot ierakstiet saņēmēja adresi, un sūtījums aizceļos tieši pie viņa.': 'Mugs, hats and cards with Latvian folk signs and words for those who live far from Latvia. Enter the recipient’s address at checkout and the parcel goes straight to them.',
  'Cik maksā piegāde': 'Shipping prices',
  'Izgatavojam {a} darba dienās. Piegāde ES parasti aizņem {b} darba dienas, ārpus ES ilgāk.': 'Made in {a} business days. Delivery within the EU usually takes {b} business days, outside the EU longer.',
  'bez maksas no {sum}': 'free from {sum}',
  'Eiropas Savienība, arī Īrija un Vācija': 'European Union, including Ireland and Germany',
  'Norvēģija, Šveice, Islande': 'Norway, Switzerland, Iceland',
  'ASV': 'USA',
  'Kanāda': 'Canada',
  'Austrālija, Jaunzēlande, Japāna': 'Australia, New Zealand, Japan',
  'Citas valstis no mūsu saraksta': 'Other countries on our list',
  'Ārpus ES saņēmējam var prasīt ievedmuitu vai nodokli. Uz Lielbritāniju pagaidām nesūtām.': 'Outside the EU, the recipient may be asked to pay import tax or duty. We do not ship to the United Kingdom yet.',
  'Dzīvojat ārzemēs, bet dāvana jāsūta uz Latviju?': 'Living abroad and sending a gift to Latvia?',
  'Pasūtiet no jebkuras valsts un norādiet saņēmēja adresi Latvijā. Piegāde Latvijā maksā {sum}. Apmaksāt var ar Visa vai Mastercard karti, Apple Pay vai Google Pay.': 'Order from any country and enter the recipient’s address in Latvia. Delivery in Latvia costs {sum}. You can pay with Visa, Mastercard, Apple Pay or Google Pay.',
  'Vairāk ideju: ko dāvināt latvietim ārzemēs': 'More ideas: what to give a Latvian living abroad',
  'Latviskas dāvanas tuviniekiem ārzemēs: krūze ar vārdu, cepures, plakāti un kartītes ar latvju zīmēm. Piegāde uz Īriju, Vāciju, Norvēģiju, ASV un citām valstīm.': 'Latvian gifts for family abroad: a mug with a name, hats, posters and cards with Latvian folk signs. Shipping to Ireland, Germany, Norway, the US and more.',
  'Saņemsiet aptuveni {d}': 'Arrives around {d}',
  'Pasūtot šodien, Latvijā un ES. Izgatavosim {a} darba dienās, piegāde {b} darba dienās.': 'If you order today, in Latvia and the EU. Made in {a} business days, delivered in {b} business days.',
  'Dāvanas Valentīndienai': 'Valentine’s Day gifts',
  'Krūzes, krekli, somas un kartītes ar vārdiem «Mīlu tevi». Uz dažām precēm varat pievienot savu vārdu vai tekstu.': 'Mugs, t-shirts, tote bags and cards that say “Mīlu tevi”, “I love you” in Latvian. You can add your own name or text to some of them.',
  'Pasūtiet līdz {d},': 'Order by {d}',
  'un dāvanai Latvijā vai ES vajadzētu atnākt līdz 14. februārim.': 'and your gift should arrive in Latvia or the EU by 14 February.',
  'Līdz 14. februārim dāvana pa pastu var nepaspēt.': 'A gift sent by post may not arrive by 14 February.',
  'Dāvanu karte pienāk e-pastā uzreiz pēc apmaksas.': 'A gift card arrives by email right after payment.',
  'Izvēlēties dāvanu karti': 'Choose a gift card',
  'Pievienot savu tekstu': 'Add your own text',
  'Pievienot vārdu': 'Add a name',
  'Nevarat izvēlēties?': 'Can’t decide?',
  'pienāk e-pastā uzreiz pēc apmaksas.': 'arrives by email right after payment.',
  'Latviskas dāvanas Valentīndienai: krūzes ar vārdu, krekli, somas un kartītes «Mīlu tevi». Izgatavojam pēc pasūtījuma.': 'Latvian Valentine’s Day gifts: mugs with a name, t-shirts, tote bags and cards that say “Mīlu tevi”. Made to order.',
  'Dāvanas vārda dienā': 'Name day gifts',
  'Uz krūzes bez piemaksas uzdrukāsim vārdu. Draugam vai kolēģim der kartīte «Labdien» ar jūsu tekstu iekšpusē.': 'We print a name on the mug at no extra charge. For a friend or colleague, choose the “Labdien” (good day) card with your text inside.',
  'Kam ir vārda diena?': 'Whose name day is it?',
  'Piemēram, Zane': 'For example, Zane',
  'Uzzināt datumu': 'Find the date',
  'un dāvanai Latvijā vai ES vajadzētu atnākt laikus.': 'and your gift should arrive in Latvia or the EU in time.',
  'Pa pastu dāvana var nepaspēt.': 'A gift sent by post may not arrive in time.',
  'Šo vārdu kalendārā neatradām. Vārdus, kuru kalendārā nav, svin 22. maijā.': 'We could not find this name in the Latvian calendar. Names that are not in it are celebrated on 22 May. Try the Latvian spelling.',
  'Tuvākās vārda dienas': 'Upcoming name days',
  'Uz šīm dienām dāvana vēl var paspēt, ja sūtāt uz adresi Latvijā vai ES.': 'A gift sent to an address in Latvia or the EU can still arrive in time for these days.',
  'pasūtiet līdz {d}': 'order by {d}',
  'Mammai, tētim un omītei': 'For mum, dad and grandma',
  'Latviska dāvana vārda dienā: krūze ar vārdu un kartīte ar jūsu tekstu. Uzziniet, kad ir vārda diena un līdz kuram datumam pasūtīt.': 'A Latvian name day gift: a mug with a name and a card with your text. Find the name day date and when to order.',
  'Skatīt dāvanas': 'See the gifts',
  'Jūsu teksts kartītes iekšpusē': 'Your text inside the card',
  'Piemēram: Mīļā Anna! Paldies, ka esi. Tavs Jānis': 'For example: Dear Anna, thank you for being you. Yours, John',
  'Līdz {n} rakstzīmēm. Uzdrukāsim tieši tā, kā ierakstīts; ja lauku atstāsiet tukšu, iekšpuse būs balta. Kartīti ar tekstu 14 dienu laikā atgriezt nevar, bet bojātu nomainīsim.': 'Up to {n} characters. We print it exactly as typed; leave the field empty for a blank inside. A card with text can’t be returned within 14 days, but we will replace a damaged one.',
  'Priekšskatījums ar jūsu tekstu': 'Preview with your text',
  'Ierakstiet tekstu.': 'Enter your text.',
  'teksts': 'text',
  'Teksts': 'Text',
  'Pārbaudiet vārdu vai tekstu uz preces. Ja tajā ir kļūda, atbildiet uz šo e-pastu uzreiz, jo drīz sāksim ražošanu.': 'Please check the name or text on your item. If it is wrong, reply to this email right away, because production starts soon.',
  'Pievienojiet vārdu': 'Add a name',
  'bez piemaksas, pēc izvēles': 'no extra charge, optional',
  'obligāti, bez piemaksas': 'required, no extra charge',
  'Preci ar vārdu atgriezt nevar': 'Items with a name can’t be returned',
  'Ja krūze atnāks bojāta vai ar mūsu kļūdu, nomainīsim.': 'If the mug arrives damaged or with our mistake, we’ll replace it.',
  'Piemēram, Anna vai Jānis & Līga': 'For example, Anna or John & Lisa',
  'Priekšskatījums ar jūsu vārdu': 'Preview with your name',
  'Līdz {n} rakstzīmēm. Drukāsim tieši tā, kā ierakstīts, ar lielajiem burtiem. Preci ar vārdu 14 dienu laikā atgriezt nevar, bet bojātu nomainīsim.': 'Up to {n} characters. We print it exactly as typed, in capital letters. An item with a name can’t be returned within 14 days, but we will replace a damaged one.',
  'Preci ar jūsu vārdu vai tekstu 14 dienu laikā atgriezt nevar, jo tā ir izgatavota tieši jums. Pārbaudiet, vai viss ierakstīts pareizi.': 'An item with your name or text can’t be returned within 14 days because it is made just for you. Please check the spelling.',
  'vārds': 'name',
  'Ierakstiet vārdu.': 'Enter a name.',
  'Teksts ir pārāk garš.': 'The text is too long.',
  'Šai precei vārdu pievienot nevar.': 'A name can’t be added to this product.',
  'Izmantojiet tikai burtus, ciparus un vienkāršas pieturzīmes.': 'Use only letters, numbers and simple punctuation.',
  'Precēm ar jūsu tekstu 14 dienu atteikuma tiesības neattiecas. Ja prece ir bojāta vai tekstā ir mūsu kļūda, nomainīsim to vai atmaksāsim naudu.': 'The 14-day right of withdrawal does not apply to items with your text. If an item is damaged or we made a mistake in the text, we will replace it or refund you.',
  'Pārējām precēm:': 'For the other items:',
  'Dāvanu komplekti': 'Gift sets',
  'Piemēram: Daudz laimes vārda dienā!': 'For example: Happy name day!',
  'Preces ar vārdu vai jūsu tekstu atgriezt nevar, bet bojātas nomainīsim.': 'Items with a name or your text can’t be returned, but we will replace damaged ones.',
  'Krūze un kartīte kopā': 'Mug and card together',
  'Vārdu krūzei un tekstu kartītei ierakstiet šeit, grozā ieliksiet abus ar vienu pogu.': 'Enter the name for the mug and the text for the card here, then add both to the cart with one button.',
  'Piemēram: 12 krūzes ar vārdiem, līdz 1. martam, piegāde uz vienu adresi.': 'For example: 12 mugs with names, by 1 March, delivered to one address.',
  'Vairākas lietas kopā, ko grozā ieliksiet ar vienu pogu.': 'Several items together, added to your cart with one button.',
  'Pievienot komplektu grozam': 'Add set to cart',
  'Visi komplekti →': 'All sets →',
  'Dāvanu komplekti ar latviešu dizainu: krūzes, krekli, somas un kartītes. Izgatavojam pēc pasūtījuma.': 'Gift sets with Latvian designs: mugs, t-shirts, tote bags and cards. Made to order.',
  'Dāvana ar diviem klikšķiem': 'A present in two clicks',
  'Izmēru tabula': 'Size chart',
  'Izmērs': 'Size',
  'Mērīts pašam apģērbam, noliktam uz līdzenas virsmas. Salīdziniet ar līdzīgu apģērbu no sava skapja. Iespējama līdz 5 cm atšķirība.': 'Measured on the garment itself, laid flat. Compare with a similar piece from your wardrobe. Measurements may vary by up to 5 cm.',
  // Партнёрская витрина (/mode)
  'Mode': 'Fashion',
  'Apģērbi, apavi un aksesuāri no partneru veikaliem. Pirkums notiek partnera vietnē.': 'Clothing, shoes and accessories from partner stores. You buy on the partner’s website.',
  'Priekšskatījums: sadaļa vēl nav ieslēgta un pircējiem nav redzama.': 'Preview: this section is not switched on yet and customers can’t see it.',
  'Šīs preces pārdod mūsu partneri. Poga «Pirkt» atver partnera veikalu, kur notiek pasūtījums, apmaksa, piegāde un atgriešana. Par pirkumiem caur šīm saitēm mēs saņemam komisiju — jums cena nemainās.': 'These products are sold by our partners. The “Buy” button opens the partner’s store, which handles the order, payment, delivery and returns. We earn a commission on purchases made through these links; your price stays the same.',
  'Meklēt zīmolu vai preci…': 'Search brand or product…',
  'Atlaides': 'On sale',
  'Lielākās atlaides': 'Biggest discounts',
  'Zīmoli:': 'Brands:',
  'Pirkt partnera veikalā': 'Buy at partner store',
  'Cenas un pieejamība tiek atjauninātas reizi dienā; aktuālā cena ir redzama partnera vietnē.': 'Prices and availability are updated once a day; the current price is shown on the partner’s website.',
  // Шапка и подвал
  'Pieslēgties': 'Sign in',
  'Izvēlne': 'Menu',
  'Meklēt preces…': 'Search products…',
  'Meklēt': 'Search',
  'Konts': 'Account',
  'Grozs': 'Cart',
  'Katalogs': 'Shop',
  'Valoda': 'Language',
  'E-pasts atlaidēm un jaunumiem': 'Email for deals and new arrivals',
  'E-pasts': 'Email',
  'Pierakstīties': 'Subscribe',
  'Veikals': 'Shop',
  'Visas preces': 'All products',
  'Pārdotākās': 'Best sellers',
  'Jaunumi': 'New arrivals',
  'Pircējiem': 'Customer care',
  'Piegāde un apmaksa': 'Shipping & payment',
  'Atgriešana un maiņa': 'Returns & exchanges',
  'Mani pasūtījumi': 'My orders',
  'Kontakti': 'Contact',
  'Dokumenti': 'Legal',
  'Pārdošanas noteikumi': 'Terms of sale',
  'Privātuma politika': 'Privacy policy',
  'Rūpīgi atlasām preces un piegādājam tās tieši no partneru noliktavām.': 'We carefully select products and ship them directly from our partners’ warehouses.',
  'Mēs izmantojam tikai nepieciešamās sīkdatnes — pieslēgšanās kontam un groza darbībai.': 'We only use essential cookies — to keep you signed in and to run your cart.',
  'Uzzināt vairāk': 'Learn more',
  'Sapratu': 'Got it',

  // Карточка товара
  'Nav pieejams': 'Out of stock',
  'Grozā': 'Add to cart',
  'variants': 'variant',
  'varianti': 'variants',
  'no ': 'from ',
  'Hits': 'Best seller',
  'Izvēlēties': 'Choose',

  // Главная
  'prece': 'product',
  'preces': 'products',
  'Pārdotākās preces': 'Best sellers',
  'Mūsu preces': 'Our products',
  'To, ko pērk visbiežāk': 'What customers buy most',
  'Izvēlieties savu favorītu': 'Find your new favourite',
  'Jaunā kolekcija': 'New collection',
  'Gudras lietas': 'Smart things',
  'labākai': 'for a better',
  'dzīvei.': 'life.',
  'Sīkrīki, mājīgums un rūpes par sevi — pārbaudītas preces ar ātru piegādi un godīgu atgriešanu.': 'Gadgets, cosy home and self-care — tested products with fast delivery and fair returns.',
  'Latvju zīmes un vārdi': 'Latvian signs and words',
  'Latvija': 'Latvia',
  'ikdienas': 'in everyday',
  'lietās.': 'things.',
  'Pašu zīmēti dizaini ar latvju zīmēm un vārdiem uz krekliem, cepurēm, krūzēm, plakātiem un somām. Katru preci izgatavojam pēc pasūtījuma.': 'Our own designs with Latvian folk signs and words on t-shirts, hats, mugs, posters and bags. Every item is made to order.',
  'Par mums': 'About us',
  'Izceltās preces': 'Featured products',
  'Mūsu iecienītākie dizaini': 'Our favourite designs',
  'Pašu zīmēti dizaini, ko izgatavojam pēc pasūtījuma Eiropas Savienībā.': 'Our own designs, made to order in the European Union.',
  'Kas ir Topbaltic: neliels Latvijas interneta veikals ar pašu zīmētiem dizainiem, kurus izgatavojam pēc pasūtījuma.': 'About Topbaltic: a small Latvian online shop with our own designs, made to order.',
  'Skatīt katalogu': 'Browse the shop',
  'apmierināti klienti': 'happy customers',
  'vidējais vērtējums': 'average rating',
  '14 dienas': '14 days',
  'atgriešanai': 'to return',
  'Bezmaksas piegāde no': 'Free shipping from',
  'Droša apmaksa': 'Secure payment',
  'Atgriešana 14 dienu laikā': '14-day returns',
  'Atbalsts 7 dienas nedēļā': 'Support 7 days a week',
  'Jaunumi katru nedēļu': 'New arrivals every week',
  'Kategorijas': 'Categories',
  'Atrodiet vajadzīgo — ātri': 'Find what you need — fast',
  'Viss katalogs →': 'Shop all →',
  'Visi hiti →': 'All best sellers →',
  'Pirmajam pasūtījumam — atlaide': 'A discount on your first order',
  'Reģistrējieties, lai sekotu pasūtījumiem, saglabātu piegādes adresi un pirmie uzzinātu par izpārdošanām.': 'Sign up to track your orders, save your delivery address and be the first to hear about sales.',
  'Izveidot kontu': 'Create account',
  'Svaigi saņemtās preces': 'Just landed',
  'Skatīt visas →': 'View all →',
  'Ātra piegāde': 'Fast delivery',
  'Nosūtīšana no noliktavas 1–3 dienu laikā': 'Dispatched from the warehouse within 1–3 days',
  'Kartes, Apple Pay un Google Pay ar Stripe': 'Cards, Apple Pay and Google Pay via Stripe',
  'Bez liekiem jautājumiem un sarežģījumiem': 'No questions, no hassle',
  'Dzīvs atbalsts': 'Real human support',
  'Atbildam uz e-pastiem vienas dienas laikā': 'We answer emails within one day',

  // Каталог
  'Kārtošana': 'Sort by',
  'Sākums': 'Home',
  'Visas': 'All',
  'Jaunākās vispirms': 'Newest first',
  'Populārākās': 'Most popular',
  'Lētākās': 'Price: low to high',
  'Dārgākās': 'Price: high to low',
  'Nekas netika atrasts': 'Nothing found',
  'Mēģiniet mainīt meklējumu vai apskatiet visu katalogu.': 'Try a different search or browse the whole shop.',
  'Viss katalogs': 'Shop all',
  'Meklēšana': 'Search',

  // Страница товара
  ' dienās': ' days',
  'Atgriešanas adrese': 'Return address',
  'Naudu atmaksāsim ne vēlāk kā 14 dienu laikā, izmantojot to pašu maksājuma veidu.': 'We will refund you within 14 days at the latest, using the same payment method.',
  '5–12 dienās': '5–12 days',
  'Varianta izvēle': 'Choose a variant',
  'Mazāk': 'Less',
  'Daudzums': 'Quantity',
  'Vairāk': 'More',
  'Foto': 'Photo',
  '· pārbaudīta prece': '· verified product',
  'Ir noliktavā': 'In stock',
  'Var pasūtīt: izgatavosim {n} darba dienās': 'Available to order: made in {n} business days',
  '— atlikuši {n} gab.': '— only {n} left',
  'Ietaupījums': 'You save',
  'Variants:': 'Variant:',
  'Pievienot grozam': 'Add to cart',
  "Vēl domājat?": "Still thinking?",
  "Atstājiet e-pastu, un pēc dažām stundām nosūtīsim vienu atgādinājumu ar šo grozu.": "Leave your email and we’ll send one reminder with this cart in a few hours.",
  "Atgādināt": "Remind me",
  "Jaunumiem jūs netiksiet pierakstīts.": "This does not subscribe you to our newsletter.",
  "Pārāk daudz mēģinājumu. Pamēģiniet vēlāk.": "Too many attempts. Please try again later.",
  "Atgādinājumi izslēgti": "Reminders switched off",
  "Atgādinājumus par grozu vairs nesūtīsim.": "We won’t send you cart reminders any more.",
  "Jūs saņemat šo e-pastu, jo grozā lūdzāt atgādinājumu.": "You’re receiving this email because you asked for a reminder in your cart.",
  "Jūsu grozā palika preces. Mēs tās saglabājām, lai varat turpināt, kad ērti.": "You left something in your cart. We saved it so you can continue whenever it suits you.",
  "Preces grozā nav rezervētas, cena var mainīties.": "Items in the cart are not reserved and prices may change.",
  "jūsu grozs jūs gaida": "your cart is waiting",
  "Atvērt grozu": "Open my cart",
  "Vairs nesūtīt atgādinājumus par grozu": "Stop cart reminders",
  "Pierakstoties saņemsiet arī atgādinājumu, ja savā kontā atstāsiet preces grozā.": "As a subscriber you’ll also get a reminder if you leave items in the cart while signed in.",
  "Paldies, ka pierakstījāties.": "Thank you for subscribing.",
  "Jūsu atlaide pirmajam pasūtījumam": "Your discount on the first order",
  "Derīgs līdz": "Valid until",
  "Ievadiet to grozā laukā «Promokods».": "Enter it in the cart, in the “Promo code” field.",
  "jūsu pirmajam pasūtījumam": "on your first order",
  "Jūs sākāt pasūtījumu": "You started order",
  "bet apmaksa netika pabeigta.": "but the payment was not completed.",
  "Ceram, ka jums patīk pasūtījums": "We hope you're enjoying order",
  "Vai varat dalīties ar savām domām? Tas aizņem minūti un ļoti palīdz mazam veikalam.": "Could you share what you think? It takes a minute and really helps a small shop.",
  "Ja kaut kas nav kārtībā, lūdzu, atbildiet uz šo e-pastu — mēs to atrisināsim.": "If anything is not right, just reply to this email and we'll sort it out.",
  "Šis ir vienīgais šāds e-pasts par šo pasūtījumu.": "This is the only email like this about this order.",
  "kā jums patīk pirkums?": "how do you like your purchase?",
  "Pabeigt apmaksu": "Complete payment",
  "Ja pārdomājāt, vienkārši ignorējiet šo e-pastu — citu atgādinājumu nesūtīsim.": "If you changed your mind, just ignore this email — we will not send another reminder.",
  "Jautājumi?": "Questions?",
  "jūsu pasūtījums gaida apmaksu": "your order is waiting for payment",
  "promokods": "promo code",
  "derīgs līdz": "valid until",
  "Mēs to nosūtījām arī uz jūsu e-pastu.": "We have also sent it to your email.",
  "Pierakstieties jaunumiem un saņemiet": "Subscribe to our news and get",
  "pirmajam pasūtījumam.": "on your first order.",
  'Dalīties': 'Share',
  'Kopēt saiti': 'Copy link',
  'Saite nokopēta': 'Link copied',
  'Sekojiet mums': 'Follow us',
  'Piegāde': 'Shipping',
  'Bez maksas, pasūtot no': 'Free on orders over',
  'Izsekošanas numurs — jūsu kontā.': 'Tracking number in your account.',
  'Neder — atmaksāsim naudu.': 'Not right? We’ll refund you.',
  'Kartes datus apstrādā Stripe — mēs tos neglabājam.': 'Card details are processed by Stripe — we never store them.',
  'Apmaksa': 'Payment',
  'Pēc pasūtījuma sazināsimies ar jums par apmaksu.': 'After you order, we will contact you about payment.',
  'Jums varētu patikt arī': 'You may also like',

  // Корзина
  'Apmaksa tika atcelta. Preces palika grozā — varat mēģināt vēlreiz.': 'Payment was cancelled. Your items are still in the cart — you can try again.',
  'Grozs ir tukšs': 'Your cart is empty',
  'Īstais brīdis pievienot kaut ko patīkamu.': 'The perfect moment to add something nice.',
  'Uz katalogu': 'Go shopping',
  'Kopsavilkums': 'Summary',
  'Preces': 'Items',
  'Kopā apmaksai': 'Total',
  'Noformēt pasūtījumu': 'Checkout',
  '🔒 Droša apmaksa ar Stripe': '🔒 Secure payment with Stripe',

  // Оформление
  'Pāriet uz apmaksu': 'Continue to payment',
  'Apstiprināt pasūtījumu': 'Place order',
  '🔒 Apmaksa drošajā Stripe lapā': '🔒 Pay on Stripe’s secure page',
  'Mēs sazināsimies ar jums par apmaksu': 'We will contact you about payment',
  'Tikai ASV, Kanādai, Austrālijai': 'US, Canada, Australia only',
  'Noformēšana': 'Checkout',
  'Pasūtījuma noformēšana': 'Checkout',
  'Jau iepirkāties pie mums?': 'Shopped with us before?',
  'Pieslēdzieties': 'Sign in',
  ', lai pasūtījums parādītos jūsu kontā.': ' so the order shows up in your account.',
  'Kontaktinformācija': 'Contact details',
  'Tālrunis': 'Phone',
  'Piegādes adrese': 'Shipping address',
  'Vārds un uzvārds': 'Full name',
  'Iela, māja, dzīvoklis': 'Street, house, apartment',
  'Pilsēta': 'City',
  'Pasta indekss': 'Postal code',
  'Valsts': 'Country',
  'Izvēlieties valsti': 'Select country',
  'Štats / province': 'State / province',
  'Es piekrītu': 'I accept the',
  'pārdošanas noteikumiem': 'terms of sale',
  'un': 'and',
  'privātuma politikai': 'privacy policy',
  'un apstiprinu pasūtījumu ar pienākumu maksāt.': 'and confirm my order with an obligation to pay.',
  'Jūsu pasūtījums': 'Your order',
  'Uzgaidiet…': 'Please wait…',

  // Успешный заказ
  'Bez maksas': 'Free',
  'Paldies par pasūtījumu!': 'Thank you for your order!',
  'Pasūtījuma numurs': 'Order number',
  'Apstiprinājums nosūtīts uz': 'A confirmation has been sent to',
  'Mēs sazināsimies ar jums, lai apstiprinātu un apmaksātu pasūtījumu.': 'We will contact you to confirm your order and arrange payment.',
  'Kopā': 'Total',
  't.sk. PVN': 'incl. VAT',
  'Pasūtījuma izsekošana': 'Track your order',
  'Ievadiet pasūtījuma numuru un e-pastu, ar kuru pasūtījāt. Numurs ir apstiprinājuma e-pastā.': 'Enter your order number and the email you ordered with. The number is in your confirmation email.',
  'Atrast pasūtījumu': 'Find order',
  'Pasūtījums ar šādu numuru un e-pastu nav atrasts.': 'No order found with this number and email.',
  'Statuss': 'Status',
  'Izsekošanas numurs parādīsies, kad pasūtījums tiks nosūtīts.': 'The tracking number will appear once the order ships.',
  'Jautājums par pasūtījumu?': 'Question about your order?',
  'Atsauksmes': 'Reviews',
  'Atsauksmes var atstāt tikai pircēji: pārbaudām pasūtījuma numuru un e-pastu. Publicējam gan pozitīvas, gan negatīvas atsauksmes, nepublicējam tikai aizskarošas vai tādas, kas nav par preci.': 'Only customers who bought the product can leave a review: we check the order number and email. We publish both positive and negative reviews and only reject offensive ones or ones not about the product.',
  'Paldies! Atsauksme tiks publicēta pēc pārbaudes.': 'Thank you! Your review will appear after moderation.',
  'Neatradām apmaksātu pasūtījumu ar šo preci, numuru un e-pastu.': 'We could not find a paid order with this product, number and email.',
  'Jūs jau esat atstājis atsauksmi par šo preci.': 'You have already reviewed this product.',
  'Aizpildiet visus laukus (atsauksme vismaz 10 rakstzīmes).': 'Please fill in all fields (review at least 10 characters).',
  'Atsauksmju vēl nav. Esiet pirmais!': 'No reviews yet. Be the first!',
  'Pārbaudīts pirkums': 'Verified purchase',
  'Uzrakstīt atsauksmi': 'Write a review',
  'Vērtējums': 'Rating',
  'Vārds (tiks publicēts)': 'Name (will be shown)',
  'E-pasts, ar kuru pasūtījāt (netiks publicēts)': 'Email you ordered with (not shown)',
  'Atsauksme': 'Review',
  'Nosūtīt atsauksmi': 'Send review',
  'Pircēja foto': 'Customer photo',
  'Foto (nav obligāti)': 'Photo (optional)',
  'Noņemt foto': 'Remove photo',
  'Foto publicēsim kopā ar atsauksmi. Lūdzu, nepievienojiet citu cilvēku foto bez viņu piekrišanas.': 'We will publish the photo with your review. Please don’t add photos of other people without their consent.',
  'Foto neizdevās pievienot. Mēģiniet citu vai nosūtiet atsauksmi bez foto.': 'The photo could not be added. Try another one or send the review without it.',
  'Ja vēlaties, pievienojiet foto: citiem pircējiem būs vieglāk izvēlēties.': 'If you like, add a photo: it helps other customers choose.',
  'Rēķins (PDF)': 'Invoice (PDF)',
  'Lejupielādēt rēķinu (PDF)': 'Download invoice (PDF)',
  'Izveidot kontu un sekot': 'Create an account to track it',
  'Turpināt iepirkties': 'Continue shopping',

  // Вход и регистрация
  'Laipni lūdzam atpakaļ': 'Welcome back to',
  'Pasūtījumu vēsture un statusi': 'Order history and status',
  'Sūtījumu izsekošanas numuri': 'Parcel tracking numbers',
  'Ātra noformēšana': 'Faster checkout',
  'Prieks jūs atkal redzēt': 'Good to see you again',
  'Parole': 'Password',
  'Nav konta?': 'No account yet?',
  'Reģistrēties': 'Sign up',
  'Pievienojieties': 'Join',
  'Pasūtījumu izsekošana reāllaikā': 'Real-time order tracking',
  'Saglabāta piegādes adrese': 'Saved delivery address',
  'Slēgtas izpārdošanas dalībniekiem': 'Members-only sales',
  'Reģistrācija': 'Sign up',
  'Tas aizņems mazāk nekā minūti': 'It takes less than a minute',
  'Vārds': 'Name',
  'Atkārtojiet paroli': 'Repeat password',
  'Piekrītu': 'I agree to the',
  'Jau ir konts?': 'Already have an account?',

  // Кабинет
  ' · izsekošana ': ' · tracking ',
  'Mans konts': 'My account',
  'Sveiki,': 'Hi,',
  'Administrēšana': 'Admin',
  'Iziet': 'Sign out',
  'Pasūtījumu vēl nav': 'No orders yet',
  'Kad kaut ko pasūtīsiet, tas parādīsies šeit.': 'When you order something, it will appear here.',
  'Profils un adrese': 'Profile and address',
  'Adrese': 'Address',
  'Saglabāt': 'Save',
  'Mainīt paroli': 'Change password',
  'Pašreizējā parole': 'Current password',
  'Jaunā parole': 'New password',
  'Atjaunināt paroli': 'Update password',

  // Заказ
  'Apmaksāts': 'Paid',
  'Nodots noliktavai': 'Sent to warehouse',
  'Ceļā': 'On the way',
  'Piegādāts': 'Delivered',
  'Pasūtījums': 'Order',
  'Pasūtījums Nr.': 'Order #',
  'Izsekošanas numurs:': 'Tracking number:',
  'Izsekot sūtījumu': 'Track parcel',

  // Ошибки и страницы
  'Ups.': 'Oops.',
  'Uz sākumu': 'Back to home',
  'Lapa nav atrasta': 'Page not found',
  'Iespējams, tā ir pārvietota vai dzēsta.': 'It may have been moved or deleted.',
  'Kaut kas nogāja greizi': 'Something went wrong',
  'Mēs jau to risinām. Lūdzu, mēģiniet vēlreiz mazliet vēlāk.': 'We’re on it. Please try again a little later.',
  'Sesija ir novecojusi': 'Your session has expired',
  'Atsvaidziniet lapu un mēģiniet vēlreiz.': 'Refresh the page and try again.',
  'Nav piekļuves': 'Access denied',
  'Šī sadaļa ir pieejama tikai administratoriem.': 'This section is for administrators only.',

  // Сообщения форм
  'Grozs ir tukšs.': 'Your cart is empty.',
  'Norādiet derīgu e-pasta adresi.': 'Please enter a valid email address.',
  'Norādiet vārdu.': 'Please enter your name.',
  'Norādiet adresi.': 'Please enter your address.',
  'Norādiet pilsētu.': 'Please enter your city.',
  'Norādiet pasta indeksu.': 'Please enter your postal code.',
  'Norādiet valsti.': 'Please select your country.',
  'Norādiet štata/provinces kodu (piemēram, CA vai NY).': 'Please enter the state/province code (e.g. CA or NY).',
  'Nepieciešama piekrišana pārdošanas noteikumiem.': 'You need to accept the terms of sale.',
  'Nepareizs e-pasts vai parole.': 'Incorrect email or password.',
  'Parolei jābūt vismaz 8 rakstzīmes garai.': 'The password must be at least 8 characters long.',
  'Paroles nesakrīt.': 'The passwords don’t match.',
  'Nepieciešama piekrišana privātuma politikai.': 'You need to accept the privacy policy.',
  'Lietotājs ar šādu e-pastu jau ir reģistrēts.': 'An account with this email already exists.',
  'Pārāk daudz mēģinājumu. Lūdzu, mēģiniet vēlreiz pēc 15 minūtēm.': 'Too many attempts. Please try again in 15 minutes.',
  'Laipni lūdzam! Konts ir izveidots.': 'Welcome! Your account has been created.',
  'Izmaiņas saglabātas.': 'Changes saved.',
  'Vārds nevar būt tukšs': 'Name can’t be empty',
  'Pašreizējā parole nav pareiza': 'The current password is incorrect',
  'Jaunajai parolei jābūt vismaz 8 rakstzīmes garai': 'The new password must be at least 8 characters long',

  // Скрипты витрины
  'Pievienots grozam': 'Added to cart',
  'Noformēt →': 'Checkout →',
  'Pievienots': 'Added',
  'Pievienojiet vēl {sum}, lai piegāde būtu bez maksas': 'Add {sum} more for free shipping',
  '/ gab.': '/ pc.',
  'Dzēst': 'Remove',
  'Paldies! Jūs esat pierakstījies ✦': 'Thank you! You’re subscribed ✦',

  // Статусы заказа
  'Gaida apmaksu': 'Awaiting payment',
  'Tiek sagatavots': 'Being prepared',
  'Nosūtīts': 'Shipped',
  'Atcelts': 'Cancelled',
  'Atmaksāts': 'Refunded',

  // Правдивые тексты главной
  'darba dienas izgatavošanai': 'business days to make',
  'piegādes valstis': 'delivery countries',
  'Izveidojiet savu kontu': 'Create your account',
  'Sekojiet pasūtījumiem, saglabājiet piegādes adresi un noformējiet nākamos pirkumus ātrāk.': 'Track your orders, save your delivery address and check out faster next time.',
  'Atbilde 1 darba dienas laikā': 'Reply within 1 business day',
  'Izgatavots pēc pasūtījuma': 'Made to order',
  'Ražošana 2–5 darba dienās, pēc tam piegāde ar izsekošanu': 'Produced in 2–5 business days, then shipped with tracking',
  'Apmaksas veidu saskaņosim pēc pasūtījuma': 'We’ll agree on payment after you order',
  'Pasūtījumu statuss un izsekošana': 'Order status and tracking',
  'Visi pasūtījumi vienuviet': 'All your orders in one place',
  'E-pasts jaunumiem': 'Email for news',
  'Varat atrakstīties jebkurā laikā.': 'You can unsubscribe at any time.',
  'Mēs izmantojam tikai nepieciešamās sīkdatnes — pieslēgšanās kontam, groza darbībai un valodas izvēlei.': 'We only use essential cookies — to keep you signed in, run your cart and remember your language.',

  // Рассылка и отписка
  'Jūs saņemat šo e-pastu, jo pierakstījāties jaunumiem.': 'You are receiving this email because you subscribed to our news.',
  'Atrakstīties': 'Unsubscribe',
  'Paldies.': 'Thank you.',
  'Jūs esat atrakstījies': 'You have unsubscribed',
  'Jūs vairs nesaņemsiet mūsu jaunumus. Paldies, ka bijāt ar mums!': 'You will no longer receive our news. Thank you for being with us!',
  'Saite nav derīga': 'This link is not valid',
  'Lūdzu, rakstiet mums, un mēs jūs atrakstīsim manuāli.': 'Please write to us and we will unsubscribe you manually.',

  // Промокоды
  'Promokods': 'Promo code',
  'Piemērot': 'Apply',
  'Noņemt': 'Remove',
  'Atlaide': 'Discount',
  'Bezmaksas piegāde': 'Free shipping',
  'Promokods nav atrasts.': 'Promo code not found.',
  'Promokods vēl nav aktīvs.': 'This promo code is not active yet.',
  'Promokoda derīguma termiņš ir beidzies.': 'This promo code has expired.',
  'Promokoda lietošanas limits ir sasniegts.': 'This promo code has reached its usage limit.',
  'Šim promokodam minimālā pasūtījuma summa ir {sum}.': 'The minimum order for this promo code is {sum}.',
  'Šo promokodu jūs jau esat izmantojis.': 'You have already used this promo code.',

  // Окно согласия с политикой
  'Jūsu privātums': 'Your privacy',
  'Lūdzu, iepazīstieties ar mūsu': 'Please review our',
  'privātuma politiku': 'privacy policy',
  'Pieņemt': 'Accept',
  'Lasīt politiku': 'Read the policy',

  // Форма «Связаться с нами»
  'Rakstiet mums': 'Write to us',
  'Atbildēsim vienas darba dienas laikā.': 'We reply within one business day.',
  'Paldies! Jūsu ziņojums ir nosūtīts.': 'Thank you! Your message has been sent.',
  'Mēs drīzumā atbildēsim uz jūsu e-pastu.': 'We’ll get back to you by email shortly.',
  'Tēma': 'Subject',
  'Jautājums par preci': 'Question about a product',
  'Pasūtījums un piegāde': 'Order and delivery',
  'Atgriešana': 'Returns',
  'Sadarbība': 'Partnership',
  'Cits': 'Other',
  'Pasūtījuma numurs (ja ir)': 'Order number (if any)',
  'Ziņojums': 'Message',
  'Nosūtīt ziņojumu': 'Send message',
  'Ziņojumam jābūt vismaz 10 rakstzīmes garam.': 'The message must be at least 10 characters long.',
  'Pārāk daudz ziņojumu. Lūdzu, mēģiniet vēlreiz pēc stundas.': 'Too many messages. Please try again in an hour.',
  'Sazināties ar mums': 'Contact us',

  // Отказ от договора (кнопка отказа)
  'Atteikties no līguma': 'Withdraw from contract',
  'Atteikties no līguma šeit': 'Withdraw from contract here',
  'Jums ir tiesības atteikties no pirkuma 14 dienu laikā no preces saņemšanas dienas, nenorādot iemeslu. Aizpildiet formu — apstiprinājumu nosūtīsim uz jūsu e-pastu.': 'You may withdraw from your purchase within 14 days of receiving the goods, without giving any reason. Fill in the form and we will email you a confirmation.',
  'Jums ir tiesības atteikties no pirkuma 14 dienu laikā no preces saņemšanas dienas, nenorādot iemeslu.': 'You may withdraw from your purchase within 14 days of receiving the goods, without giving any reason.',
  'Vārds, uzvārds': 'Full name',
  'E-pasts apstiprinājumam': 'Email for confirmation',
  'Preces, no kurām atsakāties (atstājiet tukšu, ja no visa pasūtījuma)': 'Items you are withdrawing from (leave empty for the whole order)',
  'Turpināt': 'Continue',
  'Pārbaudiet datus un apstipriniet atteikumu.': 'Check the details and confirm your withdrawal.',
  'Viss pasūtījums': 'Whole order',
  'Apstiprināt atteikumu': 'Confirm withdrawal',
  'Labot': 'Edit',
  'Jūsu atteikums ir saņemts.': 'Your withdrawal has been received.',
  'Apstiprinājumu nosūtījām uz': 'We have sent a confirmation to',
  'Lūdzu, saglabājiet vai izdrukājiet šo lapu kā apstiprinājumu.': 'Please save or print this page as your confirmation.',
  'Paziņojuma Nr.': 'Notice no.',
  'Saņemts': 'Received',
  'Rīgas laiks': 'Riga time',
  'Mēs esam saņēmuši jūsu paziņojumu par atteikšanos no līguma.': 'We have received your notice of withdrawal from the contract.',
  'Mēs atsūtīsim norādījumus preces atgriešanai. Naudu atmaksāsim ne vēlāk kā 14 dienu laikā, izmantojot to pašu maksājuma veidu.': 'We will send you instructions for returning the goods. We will refund you within 14 days at the latest, using the same payment method.',
  'atteikuma apstiprinājums': 'withdrawal confirmation',
  'Norādiet pasūtījuma numuru.': 'Please enter the order number.',
  'Pārāk daudz mēģinājumu. Lūdzu, mēģiniet vēlreiz pēc stundas.': 'Too many attempts. Please try again in an hour.',
  'Pasūtīt un apmaksāt': 'Order and pay',
  'Dāvanas uzņēmumiem': 'Corporate gifts',
  'Latvju zīmju nozīme': 'Meaning of Latvian symbols',
  'Raksti': 'Articles',
  'Raksti par latviskām dāvanām un tradīcijām': 'Articles on Latvian gifts and traditions',
  'Padomi, ko dāvināt, un stāsti par latvju zīmēm un tradīcijām.': 'Gift ideas and stories about Latvian signs and traditions.',
  'Ko nozīmē latvju zīmes: Auseklis, Jumis, Māras zīme, Saule, Ūsiņš un citas. Kuras ir aizsardzības zīmes, kuras nes laimi un veiksmi, ar attēliem.': 'What Latvian signs mean: Auseklis, Jumis, Māra, Saule, Ūsiņš and others. Which ones protect, which bring luck and plenty, with pictures.',
  'Latvju zīmes un to nozīme: aizsardzības zīmes, Auseklis, Jumis, Māra': 'Latvian symbols and their meanings: Auseklis, Jumis, Māra',
  'Piegādei ārpus ES cena ir bez Latvijas PVN. Saņēmēja valstī var būt jāmaksā importa nodokļi un muitas maksas.': 'For delivery outside the EU the price excludes Latvian VAT. Import taxes and customs fees may be due in the destination country.',
  'Pasūtīt ar pienākumu maksāt': 'Order with obligation to pay',
  // Безопасность и данные (GDPR)
  'Divpakāpju pārbaude': 'Two-step verification',
  'Atveriet autentifikatora lietotni tālrunī': 'Open the authenticator app on your phone',
  'Ievadiet 6 ciparu kodu': 'Enter the 6-digit code',
  'Ievadiet kodu': 'Enter code',
  'Kods no autentifikatora lietotnes': 'Code from your authenticator app',
  'Kods': 'Code',
  'Apstiprināt': 'Confirm',
  'Atpakaļ': 'Back',
  'Nepareizs kods. Mēģiniet vēlreiz.': 'Wrong code. Please try again.',
  'Drošība un dati': 'Security & data',
  'Iziet visās ierīcēs': 'Sign out on all devices',
  'Lejupielādēt manus datus': 'Download my data',
  'Dzēst kontu': 'Delete account',
  'Konts tiks dzēsts neatgriezeniski. Pasūtījumu dati tiek glabāti tikai tik ilgi, cik to prasa grāmatvedības likumi.': 'Your account will be deleted permanently. Order records are kept only as long as accounting law requires.',
  'Dzēst kontu neatgriezeniski': 'Delete account permanently',
  'Administratora kontu nevar dzēst šeit.': 'An administrator account cannot be deleted here.',
  'Jūsu konts ir dzēsts': 'Your account has been deleted',
  'Pasūtījumu dati tiek glabāti tikai tik ilgi, cik to prasa grāmatvedības likumi.': 'Order records are kept only as long as accounting law requires.',
  'apstipriniet pierakstīšanos': 'please confirm your subscription',
  'Lai saņemtu mūsu jaunumus un atlaides, apstipriniet savu e-pastu:': 'To receive our news and offers, please confirm your email:',
  'Ja jūs nepierakstījāties, vienkārši ignorējiet šo e-pastu.': 'If you did not sign up, simply ignore this email.',
  'Pierakstīšanās apstiprināta': 'Subscription confirmed',
  'Tagad jūs saņemsiet mūsu jaunumus. Atrakstīties varat jebkurā laikā.': 'You will now receive our news. You can unsubscribe at any time.',
  'Lūdzu, pierakstieties vēlreiz.': 'Please subscribe again.',
  // Письма
  'Labdien': 'Hello',
  'Pasūtījuma statuss': 'Order status',
  'Summa': 'Amount',
  'Izsekošanas numurs': 'Tracking number',
  'Sekot pasūtījumam': 'Track your order',
  'Ar cieņu': 'Kind regards',
  'pasūtījums': 'order',
  // Состав и безопасность (GPSR)
  'Sastāvs un drošības informācija': 'Composition and safety information',
  'Sastāvs': 'Composition',
  'Drošības informācija un brīdinājumi': 'Safety information and warnings',
  'Ražotājs': 'Manufacturer',
  'Izgatavots': 'Made by',
  'Atbildīgā persona ES (produktu drošība)': 'EU responsible person (product safety)',
  'Ja precei ir drošības problēma, rakstiet mums:': 'If a product has a safety issue, write to us:',
  // Условия в PDF
  'Pielikumā: pārdošanas noteikumi, informācija par atteikuma tiesībām un atteikuma veidlapa (PDF).': 'Attached: terms of sale, information on the right of withdrawal and the withdrawal form (PDF).',
  'Lejupielādēt PDF': 'Download PDF',
  // Подарочный сертификат
  'Dāvanu karte': 'Gift card',
  'Dāvanu kartes': 'Gift cards',
  'atlikums': 'balance',
  'Kods': 'Code',
  'Derīga līdz': 'Valid until',
  'Dāvanu karte nav derīga.': 'This gift card is not valid.',
  'Dāvanu kartes derīguma termiņš ir beidzies.': 'This gift card has expired.',
  'Dāvanu kartes atlikums ir izlietots.': 'This gift card has been fully used.',
  'Apmaksāts ar dāvanu karti': 'Paid with gift card',
  'Apmaksāts ar karti': 'Paid by card',
  'Topbaltic dāvanu karte 20, 30 vai 50 € apmērā. Kods atnāk e-pastā uzreiz pēc apmaksas, derīga 12 mēnešus.': 'A Topbaltic gift card for €20, €30 or €50. The code arrives by email right after payment and is valid for 12 months.',
  'Tiešsaistes apmaksa pašlaik nav pieejama.': 'Online payment is not available right now.',
  'Izvēlieties summu.': 'Choose an amount.',
  'Saņēmēja e-pasta adrese nav derīga.': 'The recipient’s email address is not valid.',
  'Ja nezināt izmēru vai gaumi, uzdāviniet izvēli. Kods atnāk e-pastā uzreiz pēc apmaksas, un to var izmantot jebkurai precei mūsu veikalā.': 'Not sure about size or taste? Give them the choice. The code arrives by email right after payment and works for anything in our shop.',
  'Apmaksa netika pabeigta. Varat mēģināt vēlreiz.': 'Payment was not completed. You can try again.',
  'Pircējs': 'Buyer',
  'Jūsu vārds': 'Your name',
  'Jūsu e-pasts': 'Your email',
  'Kam dāvināt': 'Who is it for',
  'nav obligāti': 'optional',
  'Saņēmēja vārds': 'Recipient’s name',
  'Saņēmēja e-pasts': 'Recipient’s email',
  'Ja saņēmēja e-pastu neaizpildīsiet, karti nosūtīsim jums, un varēsiet to pārsūtīt vai izdrukāt.': 'If you leave the recipient’s email empty, we’ll send the card to you so you can forward or print it.',
  'Apsveikums': 'Message',
  'Kā tas darbojas': 'How it works',
  'Izvēlieties summu un apmaksājiet ar karti.': 'Choose an amount and pay by card.',
  'Kods atnāk e-pastā uzreiz pēc apmaksas (jums vai saņēmējam).': 'The code arrives by email right after payment (to you or the recipient).',
  'Noformējot pasūtījumu, kodu ievada laukā «Promokods».': 'At checkout, enter the code in the “Promo code” field.',
  'Karte derīga': 'The card is valid for',
  'mēnešus. Ja pirkums ir lētāks, atlikums paliek kartē. Ja dārgāks, starpību piemaksā ar karti. Karti nevar apmainīt pret naudu.': 'months. If you spend less, the rest stays on the card. If you spend more, you pay the difference by card. The card cannot be exchanged for cash.',
  'Pirkt dāvanu karti': 'Buy gift card',
  'Paldies par pirkumu!': 'Thank you for your purchase!',
  'Kodu nosūtījām saņēmējam uz': 'We sent the code to the recipient at',
  'kopiju jums.': 'with a copy to you.',
  'Kodu nosūtījām arī uz jūsu e-pastu.': 'We also sent the code to your email.',
  'Gaidām apstiprinājumu no bankas. Kods atnāks e-pastā, tiklīdz apmaksa būs apstiprināta.': 'We are waiting for the bank to confirm. The code will arrive by email as soon as the payment is confirmed.',
  'Uz katalogu': 'Go to shop',
  'Kā izmantot: izvēlieties preces': 'How to use it: pick your items at',
  'un noformēšanas laikā ievadiet kodu laukā «Promokods». Ja pirkums ir lētāks, atlikums paliek kartē nākamajai reizei.': 'and enter the code in the “Promo code” field at checkout. If you spend less, the rest stays on the card for next time.',
  'jums ir dāvanu karte': 'you have a gift card',
  'Kāds': 'Someone',
  'jums uzdāvināja Topbaltic dāvanu karti.': 'has given you a Topbaltic gift card.',
  'dāvanu karte nosūtīta': 'gift card sent',
  'Dāvanu karte nosūtīta uz': 'The gift card was sent to',
  'jūsu dāvanu karte': 'your gift card',
  'Pārsūtiet šo e-pastu vai kodu tam, kam karte paredzēta.': 'Forward this email or the code to the person it is for.',
};

// Статусы заказа для покупателя
const STATUS = {
  lv: { pending: 'Gaida apmaksu', paid: 'Apmaksāts', processing: 'Tiek sagatavots', shipped: 'Nosūtīts', delivered: 'Piegādāts', cancelled: 'Atcelts', refunded: 'Atmaksāts' },
};
STATUS.en = Object.fromEntries(Object.entries(STATUS.lv).map(([k, v]) => [k, EN[v] || v]));
STATUS.ru = Object.fromEntries(Object.entries(STATUS.lv).map(([k, v]) => [k, RU[v] || v]));

// Названия стран на английском
const COUNTRY_EN = {
  LV: 'Latvia', LT: 'Lithuania', EE: 'Estonia', FI: 'Finland', PL: 'Poland', DE: 'Germany', AT: 'Austria', BE: 'Belgium',
  BG: 'Bulgaria', HR: 'Croatia', CY: 'Cyprus', CZ: 'Czechia', DK: 'Denmark', FR: 'France', GR: 'Greece', HU: 'Hungary',
  IE: 'Ireland', IT: 'Italy', LU: 'Luxembourg', MT: 'Malta', NL: 'Netherlands', PT: 'Portugal', RO: 'Romania',
  SK: 'Slovakia', SI: 'Slovenia', ES: 'Spain', SE: 'Sweden', NO: 'Norway', IS: 'Iceland', CH: 'Switzerland',
  GB: 'United Kingdom', UA: 'Ukraine', MD: 'Moldova', GE: 'Georgia', AM: 'Armenia', KZ: 'Kazakhstan', RS: 'Serbia',
  ME: 'Montenegro', TR: 'Türkiye', IL: 'Israel', AE: 'United Arab Emirates', US: 'United States', CA: 'Canada',
  AU: 'Australia', NZ: 'New Zealand', JP: 'Japan',
};

let ruRegions;
function countryRu(code) {
  try {
    if (!ruRegions) ruRegions = new Intl.DisplayNames(['ru'], { type: 'region' });
    return ruRegions.of(code);
  } catch { return null; }
}

function translator(lang) {
  return (s, params) => {
    const dict = lang === 'en' ? EN : lang === 'ru' ? RU : null;
    let out = dict && Object.prototype.hasOwnProperty.call(dict, s) ? dict[s] : s;
    if (params) for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(String(v));
    return out;
  };
}

function pickLang(req) {
  const q = String(req.query.lang || '').toLowerCase();
  if (LANGS.includes(q)) return q;
  const c = String((req.cookies && req.cookies.lang) || '').toLowerCase();
  if (LANGS.includes(c)) return c;
  // Первый визит: по языку браузера (русский — ru, английский — en), иначе латышский
  const al = String(req.get('accept-language') || '').toLowerCase();
  if (/^ru/.test(al)) return 'ru';
  if (al && !/^lv/.test(al) && /^en/.test(al)) return 'en';
  return DEFAULT_LANG;
}

/** Локализованное поле записи (товар, категория): title_en / description_en / name_en */
function field(lang, row, name) {
  if (!row) return '';
  if (lang === 'en' && row[`${name}_en`]) return row[`${name}_en`];
  // Русский: своё поле, если заполнено, иначе латышское
  if (lang === 'ru' && row[`${name}_ru`]) return row[`${name}_ru`];
  return row[name];
}

function middleware(req, res, next) {
  const lang = pickLang(req);
  if (req.query.lang && LANGS.includes(String(req.query.lang).toLowerCase())) {
    res.cookie('lang', lang, { maxAge: 365 * 24 * 3600 * 1000, sameSite: 'lax' });
  }
  const t = translator(lang);
  req.lang = lang;
  req.t = t;
  res.locals.lang = lang;
  res.locals.t = t;
  res.locals.tf = (row, name) => field(lang, row, name);
  // Настройки магазина с английской версией (store_tagline_en, announcement_en)
  res.locals.ts = (key) => field(lang, res.locals.s, key);
  // Формат цен: lv — «36,00 €», en — «€36.00»
  if (lang === 'en' && res.locals.s) res.locals.fmt = (c) => money(c, res.locals.s.currency, 'en-IE');
  res.locals.STATUS_C = STATUS[lang];
  // Множественное число: lv — 1/21/31… «prece», иначе «preces»; en — 1 «product», иначе «products»
  res.locals.plural = (n, one, many) => {
    const isOne = lang === 'en' ? Number(n) === 1 : (n % 10 === 1 && n % 100 !== 11);
    // Русский: 2–4 (кроме 12–14) — отдельная форма: «3 товара», «2 варианта»
    if (lang === 'ru' && !isOne && [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) && RU_FEW[many]) return RU_FEW[many];
    return t(isOne ? one : many);
  };
  res.locals.countryName = (code, fallback) => (lang === 'en' ? COUNTRY_EN[code] : lang === 'ru' ? countryRu(code) : null) || fallback;
  // Канонический адрес страницы для поисковиков: путь + только значимые параметры + язык.
  // Служебные параметры (v, sort, review, sent, cancelled…) отбрасываются, чтобы не плодить дубли.
  res.locals.canonPath = (l) => {
    const u = new URL(req.originalUrl, 'http://x');
    const out = new URLSearchParams();
    for (const k of ['cat', 'brand', 'page']) {
      const v = u.searchParams.get(k);
      if (v && !(k === 'page' && v === '1')) out.set(k, v);
    }
    out.set('lang', l || lang);
    return `${u.pathname}?${out.toString()}`;
  };
  // URL текущей страницы на другом языке
  res.locals.langUrl = (l) => {
    const u = new URL(req.originalUrl, 'http://x');
    u.searchParams.set('lang', l);
    return u.pathname + u.search;
  };
  next();
}

module.exports = { LANGS, DEFAULT_LANG, EN, RU, STATUS, COUNTRY_EN, translator, field, middleware };
