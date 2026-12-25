// The word lists of the masking (mask.ts), all in small letters without accents. A word that is missing here is kept back
// too often, never too little, except in TITLES and CALENDAR: a word in those is sent although it has a capital.

const set = (...lists: string[]): ReadonlySet<string> => new Set(lists.join(' ').split(/\s+/).filter(Boolean));

/** Parts of a surname: "van der Berg", "el Amrani". */
export const PARTICLES = set("van von de den der het ter ten te el al ben bin la le du di da dos del 't");

/** Words that join two names: "Lisa en Tom". */
export const JOINERS = set('en and und et of or');

/** In front of a name; the title itself is sent. */
export const TITLES = set('dhr mevr mevrouw meneer heer mw mej hr fam familie dr drs ir ing prof professor ds juf juffrouw meester tante oom opa oma mr mrs ms miss herr frau');

/**
 * Months and weekdays: sent with a capital too. Not here, because they are first names as well: Jan, Mar, May, Jun, June,
 * April, August. Those are kept back and come back as they were written.
 */
export const CALENDAR = set(
  'januari january februari february feb maart march mrt apr mei juni juli july jul aug augustus september sept sep oktober october okt oct november nov december dec',
  'maandag dinsdag woensdag donderdag vrijdag zaterdag zondag monday tuesday wednesday thursday friday saturday sunday',
);
/** The months that are first names. */
export const MONTH_NAMES_TOO = set('jan mar may jun june april august');

/**
 * Everyday words a bank text, an order line or an agenda text starts with. They are never held for being the first word
 * in front of a name ("Huur Jansen": the word stays, the name goes), at the start of a sentence, or as a part of a known
 * name ("Gemeente Veghel" does not hold back every "gemeente"). No word that is also a first name or a common surname.
 */
export const EVERYDAY = set(
  // money
  'huur huurprijs servicekosten factuur factuurnummer faktuur nota rekening rekeningnummer betaling betaald betaalverzoek terugbetaling terugbetaald overboeking overschrijving storting opname incasso automatische periodieke maandelijkse maandelijks jaarlijkse jaarlijks wekelijkse termijn termijnbetaling aflossing lening hypotheek rente premie verzekering autoverzekering zorgverzekering polis abonnement contributie lidmaatschap bijdrage eigen ouderbijdrage donatie collecte salaris vakantiegeld toeslag uitkering belasting belastingen aanslag boete energie gas stroom internet telefoon kosten onkosten declaratie voorschot waarborgsom saldo restant restbedrag korting kenmerk klant klantnummer ordernummer machtiging spaargeld sparen zakgeld kleedgeld tikkie verrekening afrekening eindafrekening naheffing',
  // what it was for
  'boodschappen eten lunch diner borrel etentje ontbijt koffie cadeau cadeautje cadeaubon kraamcadeau verjaardag verjaardagscadeau verjaardagsfeest kinderfeestje feest feestje kerst kerstcadeau sinterklaas pasen bruiloft uitje vakantie weekend hotel ticket tickets kaartje kaartjes concert bioscoop benzine parkeren parkeerkosten taxi trein lessen zwemles rijles muziekles school schoolgeld schoolreis opvang kinderopvang oppas sport sportschool voetbal bestelling order levering bezorging bezorgkosten verzending verzendkosten retour aankoop verkoop kleding schoenen fiets auto onderhoud reparatie schoonmaak afval boeken speelgoed meubels huis woning tuin',
  // appointments and to-dos
  'afspraak gesprek oudergesprek tienminutengesprek informatieavond ouderavond vergadering bezoek bezichtiging controle tandarts huisarts dokter ziekenhuis fysio fysiotherapie kapper garage keuring apk paspoort rijbewijs formulier uitnodiging herinnering aanvraag inschrijving bevestiging afhalen ophalen brengen inleveren terugsturen verlengen betalen bellen mailen regelen kopen',
  // who is paid, in general
  'gemeente stichting vereniging woningstichting bank waterschap provincie',
  // the start of a sentence
  'de het een dit dat deze die er je jij u uw jouw jullie wij we ik hij zij ze mijn onze graag let kom neem breng vergeet vul stuur betaal maak meld kijk bekijk controleer bevestig zorg wacht niet geen nog voor na op in bij met om als wanneer daarna ook alle alles hier nu morgen vandaag beste geachte hallo hoi groet groeten bedankt dank alvast vriendelijke vriendelijk hartelijke tot van aan door naar uit over per via zonder tijdens',
  // English
  'rent invoice payment paid salary monthly yearly weekly subscription groceries gift birthday refund delivery shipping fee insurance tax mortgage loan deposit appointment meeting visit checkup check parents trip repair booking reservation dentist doctor hospital the a an your you my our please bring call remember pay this that it if when for from to with at on by thanks thank dear hello regards',
);
