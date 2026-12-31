import { getLang } from '../../core/i18n';
import { countryOf } from './quiz';

/** Turkish names of the countries whose name differs from the English one */
const TABLE = `
ar|Arjantin
au|Avustralya
be|Belçika
br|Brezilya
ca|Kanada
cn|Çin
dk|Danimarka
fi|Finlandiya
fr|Fransa
de|Almanya
gr|Yunanistan
in|Hindistan
ie|İrlanda
it|İtalya
jp|Japonya
mx|Meksika
nl|Hollanda
no|Norveç
pl|Polonya
pt|Portekiz
ru|Rusya
za|Güney Afrika
kr|Güney Kore
es|İspanya
se|İsveç
ch|İsviçre
ua|Ukrayna
gb|Birleşik Krallık
us|Amerika Birleşik Devletleri
al|Arnavutluk
at|Avusturya
bg|Bulgaristan
cl|Şili
co|Kolombiya
hr|Hırvatistan
cu|Küba
cz|Çekya
eg|Mısır
hu|Macaristan
is|İzlanda
id|Endonezya
ir|İran
iq|Irak
il|İsrail
jm|Jamaika
lu|Lüksemburg
my|Malezya
mc|Monako
ma|Fas
nz|Yeni Zelanda
ng|Nijerya
kp|Kuzey Kore
ph|Filipinler
qa|Katar
ro|Romanya
sa|Suudi Arabistan
rs|Sırbistan
sg|Singapur
sk|Slovakya
si|Slovenya
th|Tayland
ae|Birleşik Arap Emirlikleri
va|Vatikan
dz|Cezayir
am|Ermenistan
az|Azerbaycan
bh|Bahreyn
bd|Bangladeş
bt|Butan
bo|Bolivya
ba|Bosna-Hersek
kh|Kamboçya
cm|Kamerun
cr|Kosta Rika
cd|Demokratik Kongo Cumhuriyeti
do|Dominik Cumhuriyeti
ec|Ekvador
ee|Estonya
et|Etiyopya
ge|Gürcistan
gh|Gana
ci|Fildişi Sahili
jo|Ürdün
kz|Kazakistan
kw|Kuveyt
lv|Letonya
lb|Lübnan
lt|Litvanya
mn|Moğolistan
om|Umman
ps|Filistin
so|Somali
sy|Suriye
tz|Tanzanya
tn|Tunus
uz|Özbekistan
zw|Zimbabve
af|Afganistan
bs|Bahamalar
bw|Botsvana
td|Çad
cy|Kıbrıs
dj|Cibuti
er|Eritre
gn|Gine
kg|Kırgızistan
lr|Liberya
mg|Madagaskar
mw|Malavi
mv|Maldivler
me|Karadağ
mz|Mozambik
na|Namibya
ni|Nikaragua
ne|Nijer
mk|Kuzey Makedonya
cg|Kongo Cumhuriyeti
rw|Ruanda
ss|Güney Sudan
tj|Tacikistan
tt|Trinidad ve Tobago
tm|Türkmenistan
zm|Zambiya
ag|Antigua ve Barbuda
cv|Yeşil Burun Adaları
cf|Orta Afrika Cumhuriyeti
km|Komorlar
dm|Dominika
gq|Ekvator Ginesi
sz|Esvatini
gm|Gambiya
gw|Gine-Bissau
mh|Marshall Adaları
mr|Moritanya
fm|Mikronezya
pg|Papua Yeni Gine
kn|Saint Kitts ve Nevis
vc|Saint Vincent ve Grenadinler
sc|Seyşeller
sb|Solomon Adaları
sr|Surinam
st|São Tomé ve Príncipe
tl|Doğu Timor
`;

export const COUNTRIES_TR: ReadonlyMap<string, string> = new Map(
  TABLE.trim()
    .split('\n')
    .map((line) => line.split('|') as [string, string])
);

/** The country's name in the current language */
export const countryName = (code: string): string =>
  (getLang() === 'tr' ? COUNTRIES_TR.get(code) : undefined) ?? countryOf(code).name;
