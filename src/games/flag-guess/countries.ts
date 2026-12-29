export interface Country {
  /** ISO 3166 code; also the name of the flag file */
  code: string;
  name: string;
  /** How well known the flag is, from 1 (almost everyone) to 5 (rarely seen) */
  tier: number;
  /** The flags that look most like this one, closest first */
  similar: readonly string[];
}

/**
 * The 193 United Nations members and its two observer states: code | tier | name | similar flags.
 * The similar flags were measured from the images, by layout and colour.
 */
const TABLE = `
// Known almost everywhere
ar|1|Argentina|dj bw uz lu ni sl il sm
au|1|Australia|nz nr la is mh cv no tv
be|1|Belgium|td ro md tl ad fr ml af
br|1|Brazil|tm zm mr bf ga az bo sr
ca|1|Canada|pe mc id sg pl om mt ge
cn|1|China|tr vn kg tn ma ch al to
dk|1|Denmark|at tr tn to vn ch pe ma
fi|1|Finland|th sk rs jp uy cy ge dz
fr|1|France|td mx it pe ro ad md lr
de|1|Germany|mw ag jo ke ps ug ss be
gr|1|Greece|ni nl us ar sv fi se sl
in|1|India|ne ie ci tj hu ir mg ls
ie|1|Ireland|it ci in ng mx sn gt pe
it|1|Italy|mx ie sn pe fr cg ml ng
jp|1|Japan|cy kr ge sg mc va pl sm
mx|1|Mexico|it fr pe sn ro md ca ml
nl|1|Netherlands|py hu at hr hn tj sv ni
no|1|Norway|at ma dk la to tr mv tn
pl|1|Poland|cl bg cz sk ru mt ca ge
pt|1|Portugal|kg cn vn tr tn me ch ws
ru|1|Russia|si sk bg ve cl cz pl lt
za|1|South Africa|gy hu gd vu gm cm dm sd
kr|1|South Korea|jp cy ge il sm uy va sg
es|1|Spain|gh lk tg gd bt mr cm nl
se|1|Sweden|ga is ro vc kp gr nl rw
ch|1|Switzerland|kg tn cn tr vn al dk pe
tr|1|Türkiye|tn cn vn ma kg ch to al
ua|1|Ukraine|am mu sb rw ht ph bb md
gb|1|United Kingdom|lr us ge no kp bh ca my
us|1|United States|my lr ki rs gb do cz na
// Well known
al|2|Albania|cn kg tr ma ch tn vn to
at|2|Austria|dk hu lb py lu tj ir tn
bg|2|Bulgaria|ru sk pl si cz cl mm lt
cl|2|Chile|pl cz ru bg sk om lr pe
co|2|Colombia|ve ec lt mm bt bj gw km
hr|2|Croatia|py hu lu ye eg iq tj at
cu|2|Cuba|cr kh is ht kp hr py mh
cz|2|Czechia|cl sk pl bg ru si us om
eg|2|Egypt|iq ye sd sy py ae hu hr
hu|2|Hungary|tj at lu py nl hr eg bo
is|2|Iceland|hn kh sv mh bz cu ht bb
id|2|Indonesia|sg rs ca mt ki lb ge lu
ir|2|Iran|gq at lb et hu tj sl in
iq|2|Iraq|eg ye sd sy ae py hu hr
il|2|Israel|uy kr sv cy ls ar hn py
jm|2|Jamaica|gy gd gn vu ly cm za bs
ke|2|Kenya|mw jo ss dm de ps ag sr
lu|2|Luxembourg|hu py tj at hr sl lb ki
my|2|Malaysia|us lr cl gb cz ki ca rs
mc|2|Monaco|sg rs ca ki mt lb ge lu
ma|2|Morocco|vn tr cn to tn me ws al
nz|2|New Zealand|au nr la is bz mh cv no
ng|2|Nigeria|it ie ci gt mx gy gn bg
kp|2|North Korea|ki cr tn tr kh ws ch cn
pk|2|Pakistan|sa bd qa sb mg bh ph tg
pe|2|Peru|ca tn dk ch it mx vn fr
ph|2|Philippines|ht bh mt cr kh li ir at
qa|2|Qatar|bh lv mt mg pk ph to gb
ro|2|Romania|md ad be ml fr vc mx sn
sa|2|Saudi Arabia|bd sb pk dm tg tm gh dz
rs|2|Serbia|id sg mc ki us am lr fi
sg|2|Singapore|mc id ge rs mt ki ca lb
sk|2|Slovakia|ru bg si cz pl cl ve om
si|2|Slovenia|ru sk bg cz ve pl cl lt
th|2|Thailand|fi sr us rs sk ru cr cz
ae|2|United Arab Emirates|sy eg iq ye sd gq kw ir
uy|2|Uruguay|il kr cy ru sm jp ge fi
va|2|Vatican City|cy jp ge sm kr bt sg mc
ve|2|Venezuela|lt co ru am mm si ec sk
vn|2|Vietnam|tn cn tr kg ma ch me al
// Familiar
dz|3|Algeria|mx fi cz kr jp us my va
am|3|Armenia|ve gm md rs gd mu ru ua
az|3|Azerbaijan|om bf by sr gw fj mw na
bh|3|Bahrain|mt to mg tr at dk qa cn
bd|3|Bangladesh|sa tg dm sb gh tm lt mx
by|3|Belarus|bf mv gm ma om me tr to
bt|3|Bhutan|mm cg ml co gd bj pl lt
bo|3|Bolivia|gh bf gm by hu mr sn tj
ba|3|Bosnia and Herzegovina|bb md bz co ve mh km is
kh|3|Cambodia|is ht cu cr kp mh hn bz
cm|3|Cameroon|bj gd cg lt gy gh gn gw
cr|3|Costa Rica|cu kh kp gb ph lr us cl
cd|3|DR Congo|ni fm er so na tv fj gy
do|3|Dominican Republic|us lr ki at dk ws sc kp
ec|3|Ecuador|co ve lt mm ru bg pl mk
ee|3|Estonia|mz rs th bw fi ly jm my
et|3|Ethiopia|ir bj gq cg mr ga mv co
ge|3|Georgia|jp sg cy mc kr pl id ca
gh|3|Ghana|bo tg hu gm tj by bf py
gt|3|Guatemala|tv kz ng ie uz fm rw ar
ci|3|Ivory Coast|ie in ng it pe gt ir om
jo|3|Jordan|ps mw ss ke by ag de na
kz|3|Kazakhstan|tv gt rw pw uz fm so fj
kw|3|Kuwait|gq ae ir tl af sy bs et
la|3|Laos|no mv ma vn tn tl ws fr
lv|3|Latvia|qa dk at nl hu do ma no
lb|3|Lebanon|at tj ir lu mc sg hu id
ly|3|Libya|vu ao pg mu gm bf by jm
lt|3|Lithuania|ve mm co gd bj bg tg gw
mn|3|Mongolia|ma tr mv vn cn tn me al
mm|3|Myanmar|bt lt ml co bi bj ve cg
np|3|Nepal|ao ly jo ke ag ps mw de
om|3|Oman|by cl ca az pl pe gw bf
ps|3|Palestine|jo mw ss de ae ls ke ag
pa|3|Panama|fr sg id mc gb ge mt ca
py|3|Paraguay|hr hu lu nl at sv hn eg
sn|3|Senegal|it cg bj ml ad mx bo ro
so|3|Somalia|pw lc fj fm sm gt kz tv
lk|3|Sri Lanka|lt me es bt gh cm cg co
sy|3|Syria|ae eg iq ye sd ir kw gq
tz|3|Tanzania|kn bs sl kz tv er st dm
tn|3|Tunisia|tr vn kg ch cn ma al dk
ug|3|Uganda|ag mz de mk gd sn cr mw
uz|3|Uzbekistan|sl ne dj lu ar ls in tj
ye|3|Yemen|eg iq sd sy py ae hr hu
zw|3|Zimbabwe|dm tg sr tj bt bh mg st
// Less familiar
af|4|Afghanistan|kw be pg tl vu bs ao mw
ad|4|Andorra|md ro td sn fr mx be ml
ao|4|Angola|pg iq eg sd ye tl vu ly
bs|4|Bahamas|kw af tz pg vu rw tv be
bb|4|Barbados|md bz ba ro is td ad mh
bj|4|Benin|cg sn cm gw km mm it ml
bw|4|Botswana|ar fm tv fj so kz dj pw
bn|4|Brunei|bt co mm gw lk km lt bj
bf|4|Burkina Faso|by mr bo gm mv vu gw mg
bi|4|Burundi|mm lb dj lr mr ir gb tj
td|4|Chad|fr md be ad ml mx sn gn
cy|4|Cyprus|jp kr ge va sm sg il mc
dj|4|Djibouti|uz ar ne bi sl mg in sm
sv|4|El Salvador|hn ni py is ls mh hr nl
er|4|Eritrea|mn st ki kp me cn gn om
ga|4|Gabon|et cg bj sl br ir se bo
gn|4|Guinea|gw gy gd st tg mm ro ml
ht|4|Haiti|li kh ph bz ws is cl cu
hn|4|Honduras|sv is py mh ni ls nl hr
kg|4|Kyrgyzstan|ch tn vn cn tr al ma me
lr|4|Liberia|us my gb cl dk lb ki ca
li|4|Liechtenstein|ws ht ma kp ag na mv me
mg|4|Madagascar|bh mt bf by in bo gm sg
mw|4|Malawi|jo ps de ke ss by vu bf
mv|4|Maldives|ma vn tr tn by me cn mr
ml|4|Mali|cg ro sn mm td md it bj
mt|4|Malta|bh sg mg id mc pl dk ca
mu|4|Mauritius|bf vu bo am by gm mr tg
md|4|Moldova|ad ro td ml bb be fr mx
me|4|Montenegro|ma vn tn cn tr to kg mv
mz|4|Mozambique|ug ee tg bd rs am zw gy
na|4|Namibia|sc us vu bf gm ws by gw
ni|4|Nicaragua|sv hn sl nl ar py ls uz
ne|4|Niger|uz in tj hu lu dj sl lb
mk|4|North Macedonia|vn kg me cn tn tr ch ma
cg|4|Republic of the Congo|bj ml sn it bt mr mm gd
rw|4|Rwanda|kz tv tg gt uz gh sb ga
sm|4|San Marino|fj cy lc pw so jp kr pl
ss|4|South Sudan|mw jo ps ke az ls ag by
sd|4|Sudan|iq eg ye ae sy tj ao py
tj|4|Tajikistan|hu lu at py lb hr ne nl
tg|4|Togo|gh bd lt gn st rw gd gy
tt|4|Trinidad and Tobago|al ma tr tn ws vn cn mv
tm|4|Turkmenistan|zm br mr bf na sr gm gw
zm|4|Zambia|tm br mr bj cg bf sn sr
// Rarely seen
ag|5|Antigua and Barbuda|tt li mw ws tl ma ht de
bz|5|Belize|is ht bb kh mh la hn sv
cv|5|Cape Verde|nr kh is li ht cu au mh
cf|5|Central African Republic|na sc ls us ir mr cm cg
km|5|Comoros|bj cg co gw et mm bt ga
dm|5|Dominica|bd pt zw sa tm ke gy tg
gq|5|Equatorial Guinea|ir kw at et cg bj ae it
sz|5|Eswatini|sr mn fm kp gy er ga es
fj|5|Fiji|so pw lc tv sm ki az fm
gm|5|Gambia|by bo bf vu mv am na mr
gd|5|Grenada|gn lt mv ml mr cm cg gy
gw|5|Guinea-Bissau|gn bj bf om cg st mm mr
gy|5|Guyana|gn st gd gw tg ng cm er
ki|5|Kiribati|kp mc us sg id lu rs lr
ls|5|Lesotho|sv hn il in uz ni ir tj
mh|5|Marshall Islands|is hn sv kh bz sb cu bb
mr|5|Mauritania|bf mv tm bo cg bj gd gm
fm|5|Micronesia|so tv gt kz pw bw fj sz
nr|5|Nauru|au nz cv mh la is bb kh
pw|5|Palau|so lc fj kz sm fm ar gt
pg|5|Papua New Guinea|ao tl vu sd af iq eg be
kn|5|Saint Kitts and Nevis|tz cg et bj vu tl mv zm
lc|5|Saint Lucia|so pw fj sm ar az fm kz
vc|5|Saint Vincent and the Grenadines|ro gw td gn se sc bj na
ws|5|Samoa|ma li to tr vn cn me mv
sc|5|Seychelles|na ki us do by ro kp bf
sl|5|Sierra Leone|uz lu ni ir ar ne nl py
sb|5|Solomon Islands|sa bd mh tg rw ht is bz
sr|5|Suriname|az tm th sz om by bf br
st|5|São Tomé and Príncipe|gy gw er gn ml tg mm gd
tl|5|Timor-Leste|ma ws vn tr pg mv me tn
to|5|Tonga|ma tr tn dk vn cn bh me
tv|5|Tuvalu|kz gt fj rw fm lu so uz
vu|5|Vanuatu|gm bf ly by tl na mw mv
`;

export const COUNTRIES: readonly Country[] = TABLE.split('\n')
  .filter((line) => line.includes('|'))
  .map((line) => {
    const [code, tier, name, similar] = line.split('|');
    return { code, name, tier: Number(tier), similar: similar.split(' ') };
  });

/** Pairs too alike to tell apart in a picture, so they are never offered in the same question */
export const TWINS: readonly (readonly [string, string])[] = [
  ['td', 'ro'],
  ['id', 'mc'],
  ['lu', 'nl'],
];

/**
 * Flags people commonly mix up. Offered together before the measured look-alikes, because the
 * measurement misses pairs that differ by a small emblem, one colour, or being upside down.
 */
export const CONFUSED: readonly (readonly string[])[] = [
  ['gb', 'au', 'nz', 'fj', 'tv'],
  ['no', 'is', 'dk', 'fi', 'se'],
  ['nl', 'ru', 'lu', 'fr', 'hr', 'py'],
  ['si', 'sk', 'rs', 'ru'],
  ['jp', 'bd', 'pw'],
  ['id', 'pl', 'sg'],
  ['mc', 'pl', 'mt'],
  ['ie', 'ci', 'it'],
  ['in', 'ne'],
  ['it', 'mx', 'hu', 'bg'],
  ['ml', 'gn', 'sn', 'cm'],
  ['ro', 'md', 'ad'],
  ['td', 'md', 'ad'],
  ['be', 'de'],
  ['qa', 'bh'],
  ['ve', 'ec', 'co'],
  ['jo', 'ps', 'sd', 'kw', 'ae'],
  ['eg', 'iq', 'ye', 'sy'],
  ['sv', 'ni', 'hn', 'ar', 'gt'],
  ['tr', 'tn'],
  ['us', 'lr', 'my'],
  ['cn', 'vn'],
  ['gh', 'bo', 'et'],
  ['ee', 'bw'],
  ['lv', 'at'],
  ['th', 'cr', 'kp'],
  ['kn', 'tz'],
];
