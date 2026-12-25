/**
 * Русский перевод состава и предупреждений товаров. Ключ — латышский текст из карточки.
 * При запуске db.js заполняет composition_ru и safety_info_ru, только если они пусты:
 * то, что введено в админке, не меняется.
 */
module.exports = {
  composition: {
    'Balta keramikas krūze, 330 ml (11 oz), glancēta, apdruka ar sublimāciju. Augstums 9,6 cm, diametrs 8,2 cm. Sagatave ražota Ķīnā.': 'Белая керамическая кружка, 330 мл (11 oz), глянцевая, сублимационная печать. Высота 9,6 см, диаметр 8,2 см. Заготовка произведена в Китае.',
    'Biezs matēts papīrs 324 g/m² (14 pt), aploksne komplektā. Izmērs 13 × 18 cm (5″ × 7″), iekšpuse tukša.': 'Плотная матовая бумага 324 г/м² (14 pt), конверт в комплекте. Размер 13 × 18 см (5″ × 7″), внутри чистая.',
    'Vinils ar glancētu virsmu, izturīgs pret ūdeni un skrāpējumiem. Kiss-cut izgriezums ar baltu malu.': 'Винил с глянцевой поверхностью, устойчив к воде и царапинам. Контурная вырубка (kiss-cut) с белым краем.',
    '100% akrils, divkārša adījuma cepure ar atlocījumu un bumbuli. Izšūts dizains. Viens izmērs (Beechfield B426).': '100% акрил, шапка двойной вязки с отворотом и помпоном. Вышитый дизайн. Один размер (Beechfield B426).',
    '100% kokvilnas tvils (chino). Nestrukturēta 6 paneļu cepure ar nagu, regulējama siksniņa ar metāla sprādzi. Izšūts dizains. Viens izmērs (Yupoong 6245CM).': '100% хлопковый твил (chino). Мягкая 6-панельная бейсболка, регулируемый ремешок с металлической пряжкой. Вышитый дизайн. Один размер (Yupoong 6245CM).',
    '100% sertificēta organiskā kokvilna (GOTS), 3/1 tvīls, 272 g/m². Izmērs 40,6 × 36,8 × 12,7 cm, slodze līdz 13,6 kg. Sagatave Econscious EC8000.': '100% сертифицированный органический хлопок (GOTS), твил 3/1, 272 г/м². Размер 40,6 × 36,8 × 12,7 см, нагрузка до 13,6 кг. Заготовка Econscious EC8000.',
    '100% kokvilna (Airlume ķemmēta, ring-spun). Audums 142 g/m². Sagatave Bella+Canvas 3001.': '100% хлопок (Airlume, гребенной, кольцевого прядения). Плотность ткани 142 г/м². Заготовка Bella+Canvas 3001.',
    '65% kokvilna (ring-spun), 35% poliesters; ārējā virsma 100% kokvilna. Audums 288 g/m², iekšpusē mīksta flīsa. Sagatave ražota Pakistānā (Cotton Heritage M2580).': '65% хлопок (кольцевого прядения), 35% полиэстер; внешняя сторона 100% хлопок. Плотность ткани 288 г/м², внутри мягкий флис. Заготовка произведена в Пакистане (Cotton Heritage M2580).',
    '60% kokvilna, 40% akrils. Izšūts dizains. Viens izmērs. Sagatave ražota Ķīnā (Otto Cap 82-480).': '60% хлопок, 40% акрил. Вышитый дизайн. Один размер. Заготовка произведена в Китае (Otto Cap 82-480).',
    'Matēts plakātu papīrs, 170–189 g/m², izmērs 30×40 cm. Rāmis nav iekļauts.': 'Матовая постерная бумага, 170–189 г/м², размер 30×40 см. Рамка не входит в комплект.',
    '52% kokvilna (Airlume ķemmēta, ring-spun), 48% poliesters. Audums 142 g/m². Sagatave Bella+Canvas 6682.': '52% хлопок (Airlume, гребенной, кольцевого прядения), 48% полиэстер. Плотность ткани 142 г/м². Заготовка Bella+Canvas 6682.',
  },
  safety_info: {
    'Drīkst mazgāt trauku mazgājamajā mašīnā un lietot mikroviļņu krāsnī. Karsts saturs: uzmanīgi, lai neapdedzinātos.': 'Можно мыть в посудомоечной машине и использовать в микроволновой печи. Горячее содержимое: осторожно, не обожгитесь.',
    'Līmēt uz tīras, sausas, gludas virsmas. Nav paredzēts bērniem līdz 3 gadu vecumam (sīkas daļas).': 'Клеить на чистую, сухую, гладкую поверхность. Не предназначено для детей до 3 лет (мелкие детали).',
    'Mazgāt ar rokām aukstā ūdenī, nelietot balinātāju, žāvēt izklātu, negludināt izšuvumu.': 'Стирать вручную в холодной воде, не отбеливать, сушить в расправленном виде на плоскости, не гладить вышивку.',
    'Mazgāt ar rokām aukstā ūdenī, nelietot balinātāju, žāvēt gaisā, negludināt izšuvumu.': 'Стирать вручную в холодной воде, не отбеливать, сушить на воздухе, не гладить вышивку.',
    'Mazgāt ar rokām aukstā ūdenī, žāvēt izklātu, negludināt apdruku, nelietot balinātāju.': 'Стирать вручную в холодной воде, сушить в расправленном виде на плоскости, не гладить рисунок, не отбеливать.',
    'Mazgāt aukstā ūdenī, izgriežot uz kreiso pusi. Nelietot balinātāju, žāvēt zemā temperatūrā vai izklātu, negludināt apdruku, neķīmiski tīrīt.': 'Стирать в холодной воде, вывернув наизнанку. Не отбеливать, сушить при низкой температуре или в расправленном виде, не гладить рисунок, не подвергать химчистке.',
    'Mazgāt aukstā ūdenī, izgriežot uz kreiso pusi. Nelietot balinātāju, žāvēt veļas žāvētājā zemā temperatūrā vai izklātu, negludināt apdruku, neķīmiski tīrīt.': 'Стирать в холодной воде, вывернув наизнанку. Не отбеливать, сушить в сушильной машине при низкой температуре или в расправленном виде, не гладить рисунок, не подвергать химчистке.',
    'Mazgāt 30 °C, izgriežot uz kreiso pusi. Negludināt apdruku, nelietot balinātāju, nežāvēt veļas žāvētājā. Kapuces auklas — nav paredzēts maziem bērniem.': 'Стирать при 30 °C, вывернув наизнанку. Не гладить рисунок, не отбеливать, не сушить в сушильной машине. Шнурки в капюшоне — не предназначено для маленьких детей.',
    'Sargāt no mitruma un tiešiem saules stariem. Nelocīt.': 'Беречь от влаги и прямых солнечных лучей. Не сгибать.',
  },
};
