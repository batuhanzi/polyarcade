/** Turkish texts of the game list. Same order and number of parts as in registry.ts. */
export interface GameTexts {
  /** Only where the name is translated; made-up names stay as they are */
  title?: string;
  tagline: string;
  controls: string;
  touchControls: string;
  rules?: readonly string[];
  scoreLabel: string;
  sessionLength: string;
  controlHints: readonly (readonly [keys: string, action: string])[];
}

const PAUSE = ['P / Esc', 'Duraklat / Devam et'] as const;

export const GAMES_TR: Readonly<Record<string, GameTexts>> = {
  'orbit-swarm': {
    tagline: 'Kendi ateş eden silahlar, 3 kartlık seçimler ve silah evrimleriyle bitmeyen bir hayatta kalma oyunu.',
    controls:
      'Hareket için WASD / Oklar · Fareyi takip özelliği ekranda · Silahlar kendi ateş eder · Silahı son seviyeye, pasifini Sv.3 yap: silah evrim geçirir',
    touchControls:
      'Yönlendirmek için basılı tutup sürükle · Silahlar kendi ateş eder · Her seviyede bir kart seç, oyun başına bir kez kartları değiştir · Silahı son seviyeye, pasifini Sv.3 yap: silah evrim geçirir',
    scoreLabel: 'Puan',
    sessionLength: '5+ dk',
    controlHints: [
      ['W A S D / ↑↓←→', 'Gemiyi sürünün arasından geçir'],
      ['Fareyi Takip', 'Tek elle yönlendirmeyi aç'],
      ['1 / 2 / 3', 'Seviye atlayınca kart seç'],
      ['4', 'Kartları değiştir, oyun başına bir kez'],
      PAUSE,
    ],
  },
  'ricochet-dash': {
    tagline: 'Ağır çekimde nişan al, hedefleri zincirle: 60 saniyelik sapan atılışı.',
    controls: 'Ağır çekimde nişan için basılı tutup sürükle · Atılmak için bırak · Ek süre için hedefleri zincirle',
    touchControls:
      'Ağır çekimde nişan için basılı tutup sürükle · Atılmak için bırak · Ek süre için bir atılışta birkaç hedef vur',
    scoreLabel: 'Puan',
    sessionLength: '60 sn',
    controlHints: [
      ['Basılı Tut ve Sürükle', 'Ağır çekimde nişan al (en çok 1,5 sn)'],
      ['Bırak', 'Hızla atıl ve duvarlardan sek'],
      ['×3+ Zincir', 'Bir atılışta birkaç hedef kes, süre kazan'],
      ['R / Esc', 'Yeniden başlat / Duraklat'],
    ],
  },
  'prism-breaker': {
    tagline: 'Çoklu top, delici ve lazer güçleriyle dalga dalga gelen dayanıklı prizmaları kır.',
    controls: 'Raket için fare, A/D ya da oklar · Nişan için sürükle, fırlatmak için bırak (ya da Boşluk) · Güçleri yakala',
    touchControls:
      'Raketi kaydırarak hareket ettir · Nişan için üstüne dokun, fırlatmak için bırak · Lazer için dokun · Güçleri yakala',
    scoreLabel: 'Puan',
    sessionLength: '3–5 dk',
    controlHints: [
      ['Fare / A D', 'Raketi hareket ettir'],
      ['Tıkla / Boşluk', 'Topu fırlat / Lazer at'],
      ['Kapsüller', 'Düşen güçleri yakala'],
      PAUSE,
    ],
  },
  'car-park': {
    title: 'Otopark',
    tagline: 'Sür, geri git ve işaretli yere park et: minibüs, römork, trafik ve buzla 60 otopark.',
    controls: 'Gaz ve geri için ↑ ↓ / W S · Direksiyon için ← → / A D · El freni için Boşluk · Seviye listesi için L',
    touchControls: 'Gaz ve geri için ▲ ya da ▼ basılı tut · Direksiyon için ◀ ya da ▶ basılı tut · İşaretli yerin içinde dur',
    scoreLabel: 'Yıldız',
    sessionLength: '1–2 dk',
    controlHints: [
      ['↑ ↓ / W S', 'Gaz, fren ve geri'],
      ['← → / A D', 'Direksiyon'],
      ['Boşluk', 'El freni: daha çabuk dur'],
      ['L', 'Seviye listesi'],
      ['Enter', 'Sonraki seviye ya da tekrar dene'],
      ['R', 'Seviyeyi yeniden başlat'],
      PAUSE,
    ],
  },
  'vector-putt': {
    tagline: 'Tamponlar, kum tuzakları ve ışınlanma kapılarıyla 9 delikli geometrik mini golf.',
    controls:
      'Nişan alıp vurmak için sürükle · İptal için başlangıca dön ya da sağ tıkla · R turu, antrenmanda deliği yeniden başlatır',
    touchControls:
      'Nişan için geriye sürükle · Vurmak için bırak · İptal için başlangıca dön · Tek bir delik için Antrenman’a dokun',
    scoreLabel: 'Vuruş',
    sessionLength: '3–5 dk',
    controlHints: [
      ['Sürükle', 'Nişan al ve vur'],
      ['Sağ Tık', 'Vuruşu iptal et (ya da başlangıca sürükle)'],
      ['R', 'Turu 1. delikten başlat (antrenmanda: deliği)'],
      PAUSE,
    ],
  },
  'geo-merge': {
    tagline: 'Noktadan Yıldıza 8 şekli bırak ve birleştir, zincirlerle puanını katla.',
    controls: 'Nişan için fare ya da A/D · Bırakmak için tıkla ya da Boşluk',
    touchControls: 'Nişan için sürükle · Bırakmak için parmağını kaldır · Aynı iki şekli birleştir',
    rules: [
      'Bir şekli aynısının üstüne bırak: birleşip bir büyük şekle dönüşürler.',
      'Yeni şekil hemen kendi aynısına değerse zincir olur: ×2, ×3, en çok ×6 puan.',
      'Büyük şekiller küçüklerden çok daha değerlidir. Nerede büyüyeceklerini planla.',
      'Bir şekil üstteki çizginin üzerinde 2 saniye kalırsa oyun biter.',
    ],
    scoreLabel: 'Puan',
    sessionLength: '3–8 dk',
    controlHints: [
      ['Fare / A D', 'Bırakma yerini ayarla'],
      ['Tıkla / Boşluk', 'Sıradaki şekli bırak'],
      ['R', 'Yeniden başlat'],
      PAUSE,
    ],
  },
  'gravity-flip': {
    tagline: 'Yerçekimini ters çevirerek 12 zorlu odayı geç ve en iyi turunun hayaletiyle yarış.',
    controls: 'Koşmak için A/D ya da oklar · Yerçekimi için Boşluk / W / Tık · Oda antrenmanı için L · Yeniden başlatmak için R',
    touchControls: 'Koşmak için ◀ ya da ▶ basılı tut · Yerçekimini çevirmek için odaya dokun · Antrenman tek bir odayı tekrarlar',
    scoreLabel: 'Süre',
    sessionLength: '2–5 dk',
    controlHints: [
      ['A D / ← →', 'Yerde ya da tavanda koş'],
      ['Boşluk / W / Tık', 'Yerçekimini çevir (ya da küreleri kullan)'],
      ['L', 'Ulaştığın bir odada antrenman yap'],
      ['R', 'Turu yeniden başlat (antrenmanda: odayı)'],
      PAUSE,
    ],
  },
  'circuit-pulse': {
    tagline: 'Renkli lazer ışınlarını aynalar, ayırıcılar ve filtrelerle sonsuz bölümde yönlendir.',
    controls: 'Dönen taşları 90° çevirmek için tıkla · Her hedefi kendi renginde ışınla yak',
    touchControls: 'Taşı 90° çevirmek için dokun · Her hedefi kendi renginde ışınla yak',
    scoreLabel: 'Geçilen',
    sessionLength: '2–5 dk',
    controlHints: [
      ['Taşa Tıkla', 'Aynayı ya da ayırıcıyı 90° çevir'],
      ['Renkleri Eşleştir', 'Işınları aynı renkteki hedeflere götür'],
      ['Sağ Tık', 'Ters yöne çevir'],
      ['Z / R', 'Geri al (hamle yine sayılır) / Bölümü sıfırla'],
      ['[ / ]', 'Önceki / sonraki bölüm'],
      PAUSE,
    ],
  },
  'hex-shift': {
    tagline: 'Petek üzerinde taşları altı yönde kaydır, birleştir ve 2048’e ulaş.',
    controls: 'Kaydırmak için Q W E / A S D ya da kenardaki oklar · Geri almak için Z',
    touchControls: 'Kaydırmak için parmağını sürükle ya da bir oka dokun · Aynı taşlar birleşir',
    scoreLabel: 'Puan',
    sessionLength: '3–8 dk',
    controlHints: [
      ['Q W E / A S D', 'Peteği altı yönde kaydır'],
      ['Sürükle / Oklar', 'Sürükle ya da kenardaki oklara tıkla'],
      ['Z / R', 'Son hamleyi geri al / Yeni oyun'],
      PAUSE,
    ],
  },
  'tile-tactics': {
    tagline: '5×5 alanda düşmanların saldırısını önceden gör; onları çukurlara ve birbirine it.',
    controls: 'Bir Muhafız seç · Mavi kareyle ilerle, turuncu kareyle it ya da yer değiştir · Turu Bitir',
    touchControls:
      'Seçmek için bir Muhafıza dokun · İlerlemek için mavi kareye dokun · Turuncu kareye bir kez dokun: sonucu gör, bir daha dokun: yap · İşin bitince Turu Bitir',
    rules: [
      'En alt sıradaki çekirdekleri koru. Oklar her düşmanın sonraki vuruşunu gösterir.',
      'Her turda her Muhafız bir kez ilerler ve yeteneğini bir kez kullanır.',
      'Vurucu düşmanı iter ve hasar verir. Kalkan düşmanı iter ya da bir dostu korur. Takasçı aynı hizadaki biriyle yer değiştirir.',
      'Çukura itilen düşman hemen yenilir. Duvara ya da başka bir düşmana itilen hasar alır.',
      'Düşmanı oynatınca oku da oynar; böylece düşmanları birbirine vurdurabilirsin.',
    ],
    scoreLabel: 'Dalga',
    sessionLength: '4–6 dk',
    controlHints: [
      ['Muhafıza Tıkla', 'Vurucu, Kalkan ya da Takasçı’yı seç'],
      ['Renkli Kareye Tıkla', 'İlerle, çukura it ya da yer değiştir'],
      ['1 / 2 / 3', 'Bir Muhafız ya da geliştirme seç'],
      ['Z / Boşluk', 'Turu geri al / Turu bitir'],
      PAUSE,
    ],
  },
  polyhand: {
    tagline: 'Şekil ve renk serileriyle, kuralları değiştiren kartlarla 36 kartlık geometrik deste oyunu.',
    controls: 'Bir el için en çok 5 karta tıkla · Eli Oyna ya da At · Kalan kartlar için deste sayısına tıkla · Tur aralarında dükkân',
    touchControls:
      'Bir el için en çok 5 karta dokun · Eli Oyna ya da At · Ne işe yaradığını görmek için güçlendiriciye dokun · Kalan kartlar için deste sayısına dokun',
    rules: [
      'En çok 5 kartı bir el olarak oyna. Elin fişi ile çarpanının çarpımı tur puanına eklenir.',
      'Ellerin bitmeden hedefe ulaş. İstemediğin kartları atıp yenilerini çekebilirsin.',
      'Tur aralarında puanını artıran güçlendiriciler al.',
      '4. ve 8. turlar patron turudur ve bir ek kuralları vardır. Dükkân sıradaki patronu gösterir.',
    ],
    scoreLabel: 'Puan',
    sessionLength: '5–10 dk',
    controlHints: [
      ['Kartlara Tıkla', 'Puanlamak için en çok 5 kart seç'],
      ['Oyna / At', 'Seçili eli oyna ya da kartları değiştir'],
      ['1–8 / Enter / D', 'Kart seç / Oyna / At'],
      ['V', 'Destede kalan kartları gör'],
      ['Sırala', 'Eli değere, şekle ya da renge göre sırala'],
      PAUSE,
    ],
  },
  'grid-duel': {
    tagline: '5 maçlık seride, Eşit ve Artı kombolarıyla kart çevirdiğin 3×3 kart düellosu.',
    controls: 'Elinden bir karta tıkla · Sonucu görmek için karenin üstüne gel · Koymak için tıkla',
    touchControls:
      'Elinden bir karta dokun · Sonucu görmek için boş kareye, koymak için yine ona dokun · Değen yüksek sayı kartı ele geçirir',
    rules: [
      'Her kartta dört sayı var. Kartı koyunca sayıları yanındaki kartların sayılarıyla karşılaşır.',
      'Yüksek sayı, değdiği rakip kartı ele geçirir.',
      'Eşit: iki ya da daha çok komşuyla sayıların aynıysa hepsini ele geçirirsin.',
      'Artı: iki ya da daha çok komşuyla toplamın aynıysa hepsini ele geçirirsin.',
      'Eşit ya da Artı ile alınan kartlar başkalarını da ele geçirir: Kombo. Sonda en çok kartı olan kazanır.',
    ],
    scoreLabel: 'Puan',
    sessionLength: '2–4 dk',
    controlHints: [
      ['Karta Tıkla / 1–5', 'Elinden kart seç'],
      ['Karenin Üstüne Gel', 'Karşılaşmaları ve komboları önceden gör'],
      ['Kareye Tıkla', 'Kartı koy, komşu rakipleri ele geçir'],
      PAUSE,
    ],
  },
  'pyramid-pulse': {
    tagline: 'Toplamı 10 olan açık kartları eşleştirerek 28 kartlık piramidi temizle.',
    controls: 'Toplamı 10 olan iki açık karta tıkla (10 tek başına gider) · Çekmek için desteye tıkla · H İpucu · Z Geri al',
    touchControls: 'Toplamı 10 olan iki açık karta dokun · 10’a tek başına dokun · Çekmek için desteye dokun',
    scoreLabel: 'Puan',
    sessionLength: '2–5 dk',
    controlHints: [
      ['Kartlara Tıkla', 'Toplamı 10 olan açık kartları eşleştir'],
      ['Tek 10', 'Açık bir 10’a tek tıkla, kalksın'],
      ['Boşluk / D', 'Desteden çek'],
      ['H / Z', 'Geçerli bir çift göster / Geri al'],
      PAUSE,
    ],
  },
  chess: {
    title: 'Satranç',
    tagline: 'Bilgisayara karşı klasik satranç: başlangıçtan ustaya beş seviye.',
    controls: 'Taşı oynatmak için dokun ya da sürükle · Hamlelere bakmak için ← → · Geri almak için Z',
    touchControls:
      'Önce taşa, sonra kareye dokun ya da taşı sürükle · Hamlelere bakmak için okları kullan · Geri Al hamleni geri alır · Bayrak oyunu terk eder',
    scoreLabel: 'Rakip',
    sessionLength: '10–30 dk',
    controlHints: [
      ['Dokun / Sürükle', 'Taşı, sonra gideceği kareyi seç'],
      ['← / →', 'Hamlelerde ileri geri git'],
      ['Z', 'Hamleni geri al (oyun antrenman sayılır)'],
      ['Tab, oklar, Enter', 'Klavyeyle oyna'],
      ['R', 'Yeni oyun: seviye ve renk seç'],
      PAUSE,
    ],
  },
  reversi: {
    tagline: 'Rakip pulları kıstır, çevir ve tahtayı ele geçir. Beş bilgisayar seviyesi var.',
    controls: 'Pul koymak için işaretli kareye dokun · Neleri çevireceğini görmek için üstüne gel · Hamlelere bakmak için ← →',
    touchControls:
      'Hangi pulların döneceğini görmek için işaretli kareye, koymak için yine ona dokun · Hamlelere bakmak için okları kullan',
    scoreLabel: 'Rakip',
    sessionLength: '5–10 dk',
    controlHints: [
      ['Dokun', 'İşaretli kareye pul koy'],
      ['Üstüne Gel', 'Hamlenin çevireceği pulları gör'],
      ['← / →', 'Hamlelerde ileri geri git'],
      ['Tab, oklar, Enter', 'Klavyeyle oyna'],
      ['R', 'Yeni oyun: seviye, renk, tek oyun ya da iki galibiyet'],
      PAUSE,
    ],
  },
  'four-drop': {
    tagline: 'Pulları bırak, bilgisayardan önce dördünü yan yana getir. Beş seviye var.',
    controls: 'Pul bırakmak için sütuna dokun · 1–7 de olur · Hamlelere bakmak için ← →',
    touchControls: 'Pul bırakmak için sütuna dokun · Vazgeçmek için tahtanın dışına kaydır · Hamlelere bakmak için okları kullan',
    scoreLabel: 'Rakip',
    sessionLength: '2–5 dk',
    controlHints: [
      ['Dokun / 1–7', 'Sütuna pul bırak'],
      ['← / →', 'Hamlelerde ileri geri git'],
      ['Tab, oklar, Enter', 'Klavyeyle oyna'],
      ['R', 'Yeni oyun: seviye, renk, tek oyun ya da iki galibiyet'],
      PAUSE,
    ],
  },
  'flag-guess': {
    title: 'Bayrak Tahmini',
    tagline: 'En ünlülerinden en zorlarına, 195 ülkenin bayrağını tanı.',
    controls: 'Bir cevaba dokun ya da 1–4’e bas · Üç can · Klasik, Ters ve Antrenman modları',
    touchControls: 'Bir cevaba dokun · Üç can · Klasik, Ters ve Antrenman modları',
    scoreLabel: 'Bayrak',
    sessionLength: '2–10 dk',
    controlHints: [
      ['Dokun / 1–4', 'Bir cevap seç'],
      ['Enter / Boşluk', 'Sonraki bayrak'],
      ['R', 'Yeni oyun: Klasik, Ters ya da Antrenman'],
      PAUSE,
    ],
  },
  'node-flow': {
    tagline: 'Yükselticiler, ayırıcılar, sözleşmeler ve prestij ile sade bir otomasyon fabrikası.',
    controls: 'Yerleştirmek için bir düğüm seç · Bağlamak için düğümleri sürükle ya da tıkla · İade için sağ tık ya da Silgi',
    touchControls: 'Bir düğüm seç, yerleştirmek için alana dokun · Bağlamak için düğümden düğüme sürükle · Silgi tam iade verir',
    rules: [
      'Üreteçler atım üretir, Yükselticiler çoğaltır, Toplayıcılar toplar.',
      'Sözleşmeler belli bir ağ ile belli bir akış ister. Kaldırılan düğümün parası tam geri gelir, rahatça yeniden kur.',
      'Sözleşmeden gelen atımlar harcanabilir ama Prestij için sayılmaz.',
    ],
    scoreLabel: 'Akış',
    sessionLength: 'Sürekli',
    controlHints: [
      ['Alana Tıkla', 'Seçili düğümü yerleştir'],
      ['Sürükle / Tıkla→Tıkla', 'Tek yönlü bağlantı kur (döngü olmaz)'],
      ['Sağ Tık / Del', 'Düğümü ya da bağlantıyı kaldır (tam iade)'],
      PAUSE,
    ],
  },
  'micro-ledger': {
    tagline: 'Canlı grafik, teknoloji ağacı ve prestij ile şık bir büyüme oyunu.',
    controls: 'Çekirdeğe tıkla · Üreteç (×1/×10/Maks) ve teknoloji al · Çarpan ve dükkân Mührü için Prestij yap',
    touchControls: 'Çekirdeğe dokun · Üreteç ve teknoloji al · Çarpan ve dükkân Mührü için Prestij yap',
    scoreLabel: 'Hız',
    sessionLength: 'Sürekli',
    controlHints: [
      ['Çekirdeğe Tıkla', 'Elle atım üret'],
      ['×1 / ×10 / Maks', 'Üreteçleri toplu al'],
      ['Araştırma', 'Teknoloji aç (dükkân korumuyorsa prestijde silinir)'],
      ['Prestij', 'Kalıcı çarpan ve Mühür için sıfırla'],
      ['Dükkân', 'Mühürle, sıfırlansa da kalan geliştirmeler al'],
    ],
  },
  'orbit-miner': {
    tagline: 'Kendi çalışan maden dronlarını yönet, altın kuyruklu yıldızları yakala, her biri farklı sektörlere atla.',
    controls: 'Dronlar kendi toplar · Ek kristal için altın kuyruklu yıldızlara tıkla · Alttan geliştirme al',
    touchControls: 'Dronlar kendi toplar · Ek kristal için altın kuyruklu yıldızlara dokun · Geliştirme al',
    rules: [
      'Dronlar kendi çalışır, sen yokken de (en çok 8 saat). Oyunu elle duraklatırsan kazanç olmaz.',
      'Sektör bitince atla: kristaller ve geliştirmeler sıfırlanır, çarpan yüksek kalır.',
      '2. sektörden sonra her sektörün bir özelliği var. En değerli geliştirme buna göre değişir.',
    ],
    scoreLabel: 'Hız',
    sessionLength: 'Sürekli',
    controlHints: [
      ['Yıldızlara Tıkla', 'Altın kuyruklu yıldızı yakala, ek kristal al'],
      ['Geliştirmeler', 'Dron, lazer gücü ve kargo al'],
      ['Sektör Atla', 'Kendi özelliği olan daha zengin sektöre geç'],
      PAUSE,
    ],
  },
};
