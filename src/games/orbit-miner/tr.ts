import { createText } from '../../core/i18n';

/** Turkish texts of this game */
export const t = createText({
  'Rich ore': 'Zengin maden',
  'Ore is worth 25% more, but drones fly half as fast.': 'Maden %25 daha değerli, ama dronlar yarı hızda uçar.',
  'Comet shower': 'Yıldız yağmuru',
  'Comets come twice as often but pay 25% less, and ore is worth 10% less.':
    'Kuyruklu yıldızlar iki kat sık gelir ama %25 az verir; maden de %10 daha değersiz.',
  'Drone sale': 'Dron indirimi',
  'Drones cost a third, but other upgrades cost 50% more.':
    'Dronlar üçte bir fiyatına, ama diğer geliştirmeler %50 pahalı.',
  'Hard rock': 'Sert kaya',
  'Ore is worth twice as much, but beams cut 60% slower.':
    'Maden iki kat değerli, ama ışınlar %60 yavaş keser.',
  'Solar wind': 'Güneş rüzgârı',
  'Thrusters cost 90% less, but drones carry 40% less.': 'İticiler %90 ucuz, ama dronlar %40 az taşır.',
  'Drone shortage': 'Dron kıtlığı',
  'Drones cost three times as much, but other upgrades cost a third less.':
    'Dronlar üç kat pahalı, ama diğer geliştirmeler üçte bir ucuz.',
  'Slow dock': 'Yavaş liman',
  'Ore is worth 2.5 times as much, but unloading takes 4 seconds.':
    'Maden 2,5 kat değerli, ama boşaltma 4 saniye sürer.',
  'Add Drone': 'Dron Ekle',
  'Beam Power': 'Işın Gücü',
  Thrusters: 'İticiler',
  'Cargo Bay': 'Kargo',
  'Comet Scan': 'Yıldız Tarama',
  '{n} active': '{n} dron',
  '{n} u/s': '{n} br/sn',
  '{n} cap': '{n} yük',
  '{n}/s': '{n}/sn',
  'Drones harvest automatically · Tap golden comets for bonus bursts':
    'Dronlar kendi toplar · Ek kristal için altın yıldızlara dokun',
  'Drones harvest automatically · Click golden comets for bonus bursts':
    'Dronlar kendi toplar · Ek kristal için altın yıldızlara tıkla',
  Crystals: 'Kristal',
  Rate: 'Hız',
  'Sector Jump': 'Sektör Atla',
  'New: sector twists. Here: {name}': 'Yeni: sektör özellikleri. Burada: {name}',
  'Sector {n} · {drones} drone': 'Sektör {n} · {drones} dron',
  'Sector {n} · {drones} drones': 'Sektör {n} · {drones} dron',
  'Sector {n}': 'Sektör {n}',
  'Fleet T{n} (×{mult})': 'Filo K{n} (×{mult})',
  '{n} / 16 Drones': '{n} / 16 Dron',
  'S{n}': 'S{n}',
  'WARP READY': 'ATLAMAYA HAZIR',
  'Warp to Sector {n}?': '{n}. sektöre atlansın mı?',
  'Your crystals and upgrades start over. The higher multiplier is permanent.':
    'Kristallerin ve geliştirmelerin sıfırlanır. Yükselen çarpan kalıcıdır.',
  'Current Multiplier': 'Şu Anki Çarpan',
  'Next Sector': 'Sonraki Sektör',
  'Jump to Sector {n}': '{n}. Sektöre Atla',
  'Warped to Sector {n} (×{mult} yield)': '{n}. sektöre atladın (×{mult} kazanç)',
  Cancel: 'Vazgeç',
  'Twist there': 'Oradaki özellik',
  'Reset Orbit Miner?': 'Orbit Miner sıfırlansın mı?',
  'Choose Reset Sector to restart your current fleet while keeping your Sector Multiplier, or Full Wipe to start fresh from Sector 1.':
    'Sektörü Sıfırla filonu yeniden başlatır, sektör çarpanın kalır. Hepsini Sil 1. sektörden yeniden başlatır.',
  'Reset Sector': 'Sektörü Sıfırla',
  'Sector {n} fleet reset': '{n}. sektörün filosu sıfırlandı',
  'Full Wipe': 'Hepsini Sil',
  'Full save wiped · Sector 1 initialized': 'Kayıt silindi · 1. sektörden başlıyorsun',
  '+{n} COMET!': '+{n} YILDIZ!',
  '(8h max)': '(en çok 8 saat)',
  '+{n} crystals while away ({time})': 'Sen yokken +{n} kristal ({time})',
  '{h}h {m}m': '{h} sa {m} dk',
  '{m}m {s}s': '{m} dk {s} sn',
  '{s}s': '{s} sn',
  'Lv.{n}': 'Sv.{n}',
});

export type Text = Parameters<typeof t>[0];
