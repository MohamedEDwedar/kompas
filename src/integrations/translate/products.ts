import { SUBCATEGORIES } from'@/data/seed/subcategories';
import taxonomy from'@/data/seed/taxonomy.json';
import { ABBREVIATIONS as TILL } from'@/normalise/item';
import { CALENDAR, EVERYDAY, inLists, JOINERS, PARTICLES, SMALL_WORDS, TITLES } from'./words';

// Which word with a capital may stand on an order or receipt line that is sent (ruling S-21): the words of words.ts, the
// product words the app has (its categories and what a till shortens) and the list below. The app's dictionary is no source:
// its small words are those of the screens, and some are names (jan, dan, wil, jong, kan). A word that is missing costs a
// translation of that word; the rest of the line goes and it comes back as it was printed.
//
// No first names, also when they are a product as well: roos, jasmijn, linde, iris, olive, ginger, basil, rosemary, honey,
// candy, cherry, berry, amber, ruby, pearl, sky, max, junior, jack, mat, dik, tea, mais, deo, case, mini; nor surnames a
// line can do without: appel, zalm, spiegel, wekker, bril, peper, staal, kool. Known misses, because a line needs them:
// jas, zak, slim and rok, and Mei, Juli, Sep, Door, To and Om of the other lists. Colours and "groot" are surnames too:
// behind "de" or "van" a word with a capital is held whatever list it is in (line.ts), and "Mok Lisa Groen" is a known miss.

const set = (...lists: string[]): ReadonlySet<string> => new Set(lists.join(' ').split(/\s+/).filter(Boolean));

const OWN = set(...[...SUBCATEGORIES, ...taxonomy].map((c) => c.name.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, ' ')), ...Object.entries(TILL).flat());

const PRODUCTS = set(
  // sizes, units and kinds
  'maat maten size small medium large extra xs xl xxl xxxl kg gr gram liter liters ltr ml cl cm mm meter inch watt volt stuks stuk st pak pakken pack pakje doos dozen zak zakken zakje zakjes fles flessen blik blikje rol rollen laags paar pcs pieces pair set sets box bundel rond ronde vierkant vierkante hoog hoge laag lage lang lange kort korte breed brede smal smalle dun dunne dikke klein kleine groot grote compact plus pro light zero classic original smart slim fit regular oversized basic premium standaard universeel universele draagbaar draagbare draadloos draadloze wireless elektrisch elektrische oplaadbaar oplaadbare digitaal digitale verstelbaar verstelbare opvouwbaar opvouwbare waterdicht waterdichte zacht zachte harde droog droge warm warme koud koude vers verse nieuw nieuwe',
  // who it is for
  'heren dames kinder kids kinderen meisjes jongens unisex men women boys girls baby peuter volwassenen hond honden katten huisdier',
  // colours and materials
  'zwart zwarte wit witte grijs grijze blauw blauwe donkerblauw lichtblauw rood rode groen groene geel gele oranje bruin bruine paars paarse roze beige goud gouden zilver zilveren transparant gekleurd gekleurde gestreept gestreepte effen black white grey gray blue navy red green yellow orange brown purple pink color colour kleur kleuren',
  'leer leren lederen katoen katoenen wol wollen linnen zijde zijden polyester fleece denim spijkerstof houten bamboe stalen rvs metaal metalen aluminium plastic kunststof glazen keramiek keramische porselein rubber siliconen papier papieren karton kartonnen cotton leather wool glass',
  // clothes
  'kleding jas jassen winterjas regenjas zomerjas bodywarmer trui truien sweater hoodie vest shirt shirts poloshirt overhemd overhemden blouse top topje hemd hemden broek broeken spijkerbroek joggingbroek korte jeans legging rok rokje jurk jurken jurkje rompertje pyjama badjas ondergoed boxershort boxershorts onderbroek onderbroeken bh slip sokken sok panty badpak bikini zwembroek schoen schoenen sneaker sneakers laars laarzen regenlaarzen sandalen slippers pantoffels sjaal muts pet handschoenen riem tas tassen rugzak schooltas handtas koffer portemonnee horloge ketting armband oorbellen zonnebril paraplu jacket coat pants dress skirt socks shoes boots bag backpack watch',
  // home
  'lamp lampen led bureaulamp hanglamp tafellamp kaars kaarsen vaas kussen kussens kussensloop dekbed dekbedovertrek hoeslaken laken lakens dekens plaid matras gordijn gordijnen vloerkleed kleed tapijt deurmat bed tafel tafels tafelkleed stoel stoelen bureau bureaustoel kast kastje plank planken rek kapstok mand opbergbox opbergdoos plant planten bloempot boeket fotolijst poster canvas fotoboek fotoalbum',
  'keuken mok mokken beker bekers kop kopje bord borden kommen bestek messen vork vorken lepel lepels pannen koekenpan braadpan ovenschaal bakvorm snijplank waterkoker koffiezetapparaat koffiemachine broodrooster blender mixer magnetron oven airfryer tosti ijzer theepot thermosfles drinkfles lunchbox broodtrommel theedoek theedoeken handdoek handdoeken washand douchegordijn cup mug plate knife towel',
  'wasmiddel wasverzachter wasbeurten afwasmiddel vaatwastabletten vaatwasser allesreiniger schoonmaakmiddel schoonmaakdoekjes bleek toiletpapier toiletblok keukenpapier keukenrol tissues zakdoekjes vuilniszakken spons sponzen emmer bezem dweil stofzuiger strijkijzer strijkplank wasmachine droger koelkast vriezer batterij batterijen aa aaa',
  'gereedschap schroevendraaier schroeven schroef boor boormachine accuboormachine accu zaag verf muurverf latexverf roller lijm tape plakband ladder slang tuinslang gieter schep zaden potgrond matte glans',
  // electronics
  'telefoon telefoonhoesje telefoonhouder hoes hoesje screenprotector laptop laptophoes laptoptas tablet computer pc monitor beeldscherm toetsenbord muis muismat koptelefoon oordopjes headset speaker luidspreker microfoon camera printer inkt cartridge cartridges toner kabel kabels oplader opladers oplaadkabel adapter powerbank stekker stekkerdoos verlengsnoer schakelaar usb hdmi bluetooth wifi tv televisie hd uhd uv dvd cd ssd geheugenkaart simkaart phone charger cable cover screen protector keyboard mouse headphones earbuds battery',
  // toys, books, paper, tickets
  'boek boeken kookboek kinderboek leesboek stripboek woordenboek prentenboek kleurboek schrift schriften notitieboek agenda kalender pen pennen potlood potloden stiften stift gum liniaal map mappen ordner envelop enveloppen kaart kaarten kaartje kaartjes geboortekaartjes trouwkaart rouwkaart pasfoto sticker stickers cadeaupapier speelgoed speelgoedauto knuffel puzzel spel spelletje bordspel kaartspel blokken bouwset bal fiets kinderfiets fietshelm fietsslot step helm game games book toy ticket tickets kaartverkoop dagkaart treinkaart giftcard cadeaukaart cadeaubon folie film engels engelse nederlands nederlandse arabisch arabische duits duitse spaans spaanse italiaans italiaanse turks turkse grieks griekse chinees chinese',
  // care and health
  'shampoo conditioner zeep handzeep douchegel bodylotion handcreme dagcreme nachtcreme creme cream gel zonnebrand tandpasta tandenborstel mondwater flosdraad deodorant parfum eau toilette scheermes scheermesjes scheerschuim scheerapparaat haarborstel haarlak fohn make up mascara nagellak luier luiers billendoekjes speen fopspeen maandverband tampons watten wattenstaafjes pleister pleisters verband thermometer paracetamol ibuprofen vitamine vitamines tabletten capsules druppels zalf neusspray hoestdrank soap toothpaste',
  // food and drink
  'melk halfvol halfvolle volle magere karnemelk yoghurt kwark vla pudding room slagroom boter roomboter margarine kaas geraspte plakken jong jonge belegen oud oude ei eieren scharreleieren brood broodje broodjes bolletjes stokbrood volkoren beschuit crackers croissant croissants ontbijtkoek muesli havermout cornflakes pindakaas jam hagelslag honing stroop',
  'vlees kip kipfilet kippenpoten gehakt rundergehakt rund runder kalkoen lamsvlees varkens biefstuk worst rookworst salami tonijn kabeljauw garnalen vissticks rijst basmati pasta spaghetti macaroni penne noedels couscous bulgur linzen kikkererwten bonen erwten aardappel aardappelen friet frites patat chips nootjes noten pinda amandelen cashewnoten walnoten dadels rozijnen',
  'koekjes cake taart gebak chocolade chocola reep repen drop snoep snoepjes kauwgom ijs ijsjes wafels stroopwafels popcorn appels banaan bananen sinaasappel sinaasappels mandarijn mandarijnen citroen citroenen limoen druiven aardbeien frambozen bessen peren perziken pruimen kiwi mango ananas meloen watermeloen avocado fruit groente groenten tomaat tomaten komkommer komkommers sla paprika ui uien knoflook wortel wortels wortelen broccoli bloemkool spinazie sperziebonen champignons courgette aubergine prei andijvie witlof rucola radijs gember',
  'soep saus tomatensaus ketchup mayonaise mosterd azijn olie olijfolie zonnebloemolie olijven zout suiker meel tarwebloem bakpoeder gist kruiden kaneel komijn curry sambal bouillon tofu hummus falafel pizza lasagne wraps tortilla maaltijdsalade salade kant klaar water bruiswater cola sap appelsap sinaasappelsap limonade siroop frisdrank ice thee koffie koffiebonen koffiepads capsule espresso cappuccino cacao bier wijn biologisch biologische bio naturel natuur gesneden gerookt gerookte gebakken diepvries suikervrij suikervrije glutenvrij glutenvrije lactosevrij lactosevrije vegan vegetarisch vegetarische pittig pittige zoet zoete milk bread cheese eggs chicken beef coffee juice sugar salt fresh organic whole low fat free',
  'hondenvoer kattenvoer kattenbakvulling brokken voer',
  // the order itself
  'bestelnr bestelnummer ordernr ordernummer retour korting kortingscode actie aanbieding gratis verzendkosten bezorgkosten statiegeld toeslag voucher code gravure opdruk naam tekst model type versie serie inhoud gewicht aantal prijs per',
);

const ALL = [PRODUCTS, OWN, EVERYDAY, SMALL_WORDS, CALENDAR, JOINERS, PARTICLES, TITLES];
/** Whether a word with a capital (given in small letters, accents included) may go with its line. A letter by itself is a size or a type. */
export const inProductLists = (low: string): boolean => low.replace(/'s$/, '').split(/['&-]/).every((w) => w.length < 2 || inLists(w, ALL));
