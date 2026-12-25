// The word lists of the masking (mask.ts), in small letters without accents. A word in one of them is sent where another
// word would be held back: with a capital, in a text without small letters, behind a title. So no list may hold a first
// name or a common surname; a word that is missing costs a translation, a wrong word costs a name.

const set = (...lists: string[]): ReadonlySet<string> => new Set(lists.join(' ').split(/\s+/).filter(Boolean));

/** Parts of a surname that are no name by themselves: "van der Berg". */
export const PARTICLES = set("van von de den der het ter ten te la le du di da dos del 't");
/** Parts of a name that can be a first name too: "Karim el Amrani", but also "Ben". Only between two names are they a part. */
export const MIDDLE = set('el al ben bin');

/** Words that join two names: "Lisa en Tom". */
export const JOINERS = set('en and und et of or');

/** In front of a person's name: a title, a relation, a profession, a role. The word is sent, what follows is held back. */
export const TITLES = set(
  'dhr mevr mevrouw meneer heer mw mej hr fam familie dr drs ir ing prof professor ds mr mrs ms miss sir madam herr frau mme monsieur madame tnv tav tbv',
  'juf juffrouw meester tante oom opa oma zoon zoontje dochter dochtertje broer broertje zus zusje neef neefje nicht nichtje kleinzoon kleindochter buurman buurvrouw vriend vriendin collega',
  'uncle aunt grandma grandpa son daughter brother sister friend teacher babysitter',
  'tandarts huisarts dokter arts kapper kapster oppas docent docente leraar lerares trainer trainster coach therapeut therapeute psycholoog psychologe notaris advocaat dentist doctor',
  'reiziger passagier passenger traveller traveler gast guest deelnemer deelneemster participant leerling student kind child patient verzekerde huurder verhuurder houder holder bewoner begunstigde ontvanger recipient besteller geadresseerde klant koper afnemer contactpersoon eigenaar medewerker kassier verkoper adviseur chauffeur bezorger monteur customer buyer owner employee attn',
);

/** Titles that are a surname as well ("J. Arts", "de Heer"): sent only with a name behind them, held back like one otherwise. */
export const ALSO_SURNAMES = set('arts koper meester heer vriend gast guest holder houder child kind advocaat notaris docent dokter kapper coach student friend broer neef zoon buurman oom');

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

/** In front of a street of two words, in small letters too: "oude gracht 12". */
export const STREET_WORDS = set('oude nieuwe grote kleine lange korte hoge lage eerste tweede derde noorder zuider ooster wester noord zuid oost west sint st prins prinses koning koningin burgemeester burg');

/** Letters with dots that are an abbreviation and nobody's initials: "i.v.m.", "a.u.b.". Written without the dots. */
export const ABBREVIATIONS = set('tav tnv tbv ivm ovv nav dmv twv aub svp zsm nvt mbt tov oa ea ed eo ev dd mi miv tm cq ipv iom iov tgv wo zgn bv nv vof cv btw nb zoz va ibv avg ca pm am as jl mv');

/** Everyday words of bank texts, order lines and agenda texts. Never a word that is also a first name or a common surname. */
export const EVERYDAY = set(
  // money
  'huur huurprijs huurtermijn huurbetaling kamerhuur servicekosten factuur factuurnummer factuurnr factuurdatum faktuur nota voorschotnota rekening rekeningnummer rekeningnr betaling betalingen betaald betaalt betaalverzoek betalingskenmerk terugbetaling terugbetaald terugbetalen overboeking overschrijving storting opname geldopname incasso incassokosten automatische automatisch periodieke periodiek maandelijkse maandelijks jaarlijkse jaarlijks wekelijkse wekelijks termijn termijnbetaling termijnbedrag maandbedrag maandpremie jaarpremie aflossing lening hypotheek hypotheekrente rente premie verzekering verzekeringspremie autoverzekering zorgverzekering basisverzekering reisverzekering woonverzekering inboedelverzekering aansprakelijkheidsverzekering polis polisnummer polisnr abonnement abonnementskosten contributie lidmaatschap bijdrage eigen risico ouderbijdrage donatie collecte salaris vakantiegeld toeslag huurtoeslag zorgtoeslag kinderbijslag uitkering belasting belastingen inkomstenbelasting wegenbelasting motorrijtuigenbelasting waterschapsbelasting gemeentelijke heffing heffingen aanslag boete bekeuring energie elektra gas stroom internet telefoon mobiel televisie kosten administratiekosten onkosten declaratie voorschot waarborgsom saldo restant restbedrag bedrag totaal korting kenmerk klant klantnummer klantnr ordernummer ordernr bestelnummer bestelnr nummer machtiging machtigingskenmerk contract overeenkomst spaargeld sparen zakgeld kleedgeld tikkie verrekening afrekening eindafrekening jaarafrekening naheffing deelbetaling achterstand contant contante pinnen pinbetaling opladen opwaarderen tegoed beltegoed euro',
  // periods
  'periode maand maanden kwartaal halfjaar jaar jaren week weken dagen datum uur',
  // what it was for
  'boodschappen eten lunch diner borrel etentje ontbijt koffie pizza cadeau cadeautje cadeaubon cadeaukaart waardebon kraamcadeau verjaardag verjaardagscadeau verjaardagsfeest kinderfeestje feest feestje kerst kerstcadeau sinterklaas pasen bruiloft uitje vakantie weekend hotel ticket tickets kaartje kaartjes concert bioscoop benzine parkeren parkeerkosten parkeerbon kenteken kentekenplaat nummerbord taxi trein lessen zwemles rijles muziekles school schoolgeld schoolreis opvang kinderopvang sport sportschool voetbal bestelling bestellingen order levering geleverd leveren bezorging bezorgen bezorgd bezorgkosten verzending verzonden verzendkosten retour aankoop verkoop kleding schoenen fiets auto onderhoud reparatie schoonmaak schilderwerk verhuizing afval boeken speelgoed meubels huis woning tuin bloemen',
  // appointments and to-dos
  'afspraak gesprek oudergesprek tienminutengesprek informatieavond ouderavond vergadering bezoek bezichtiging controle behandeling consult recept intake fysio fysiotherapie knippen ziekenhuis garage keuring apk paspoort rijbewijs formulier uitnodiging herinnering aanvraag inschrijving bevestiging afhalen ophalen brengen inleveren terugsturen verlengen betalen bellen terugbellen mailen regelen kopen verschuldigd',
  // labels
  'naam adres omschrijving mededeling betreft onderwerp reden',
  // who is paid, in general
  'gemeente stichting vereniging woningstichting bank waterschap provincie',
  // small words and the start of a sentence
  'de het een dit dat deze die er je jij u uw jouw jullie wij we ik hij zij ze mijn onze graag let kom komt neem breng vergeet vul stuur betaal maak meld kijk bekijk controleer bevestig zorg wacht niet geen nog voor na op in bij met om als wanneer daarna ook alle alles hier nu morgen vandaag beste geachte hallo hoi groet groeten bedankt dank alvast vriendelijke vriendelijk hartelijke tot van aan door naar uit over via zonder tijdens tussen is wordt zijn te',
  // English
  'rent invoice payment paid salary monthly yearly weekly subscription groceries birthday refund delivery shipping fee insurance tax mortgage loan deposit appointment meeting visit checkup check parents trip repair booking reservation hospital service the your you my our please bring call remember pay this that it if when for from to with at on by thanks thank dear hello regards',
);
