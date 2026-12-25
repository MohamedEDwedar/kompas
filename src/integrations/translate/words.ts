// The word lists of the masking. For a bank text they are an allowlist (bank.ts): a word that is in none of them never
// leaves the phone. So no list may hold a first name or a surname that is not needed: a word that is missing costs a
// translation, a wrong word costs a name. When in doubt it stays out. All in small letters without accents.

const set = (...lists: string[]): ReadonlySet<string> => new Set(lists.join(' ').split(/\s+/).filter(Boolean));

/** Parts of a surname that are no name by themselves: "van der Berg". */
export const PARTICLES = set("van von de den der het ter ten te la le du di da dos del 't");
/** Parts of a name that can be a first name too: "Karim el Amrani", but also "Ben". Only between two names are they a part. */
export const MIDDLE = set('el al ben bin');

/** Words that join two names: "Lisa en Tom". */
export const JOINERS = set('en and und et of or');
/** Small words inside the name of a shop or a club ("Vereniging voor …"): holding them would take them out of every text. */
export const BETWEEN = set('voor via bij in op aan met uit over onder to for from by with at the');

/** In front of a person's name: a title, a relation, a profession, a role. In a bank text the word is sent, what follows is not. */
export const TITLES = set(
  'dhr mevr mevrouw meneer heer mw mej hr fam familie dr drs ir ing prof professor ds mr mrs ms miss sir madam herr frau mme monsieur madame tnv tav',
  'juf juffrouw meester tante oom opa oma vader moeder papa mama zoon zoontje dochter dochtertje broer broertje zus zusje neef neefje nicht nichtje kleinzoon kleindochter buurman buurvrouw vriend vriendin collega',
  'uncle aunt grandma grandpa father mother son daughter brother sister friend teacher babysitter',
  'tandarts huisarts kinderarts dierenarts bedrijfsarts dokter arts fysiotherapeut therapeut therapeute logopedist dietist psycholoog psychologe kapper kapster oppas gastouder docent docente leraar lerares trainer trainster coach notaris advocaat dentist doctor',
  'reiziger passagier passenger traveller traveler gast guest deelnemer deelneemster participant leerling student kind child patient verzekerde huurder verhuurder houder holder bewoner begunstigde ontvanger recipient besteller geadresseerde klant koper afnemer contactpersoon eigenaar medewerker kassier verkoper adviseur chauffeur bezorger monteur customer buyer owner employee attn',
);

/** Titles that are a surname as well ("J. Arts", "de Heer"): held back when they touch something that is. */
export const ALSO_SURNAMES = set('arts koper meester heer vriend gast guest holder houder child kind advocaat notaris docent dokter kapper coach student friend broer neef zoon son vader buurman oom');

/**
 * Months and weekdays. Not here, because they are first names as well: Jan, Mar, May, Jun, June, April, August. Those are
 * kept back and come back as they were written.
 */
export const CALENDAR = set(
  'januari january februari february feb maart march mrt apr mei juni juli july jul aug augustus september sept sep oktober october okt oct november nov december dec',
  'maandag dinsdag woensdag donderdag vrijdag zaterdag zondag monday tuesday wednesday thursday friday saturday sunday',
);
/** The months that are first names. */
export const MONTH_NAMES_TOO = set('jan mar may jun june april august');

/** In front of a street of two words, in small letters too: "oude gracht 12" (agenda texts). */
export const STREET_WORDS = set('oude nieuwe grote kleine lange korte hoge lage eerste tweede derde noorder zuider ooster wester noord zuid oost west sint st prins prinses koning koningin burgemeester burg');

/** Letters with dots that are an abbreviation and nobody's initials: "i.v.m.", "a.u.b.". Written without the dots. */
export const ABBREVIATIONS = set('tav tnv tbv ivm ovv nav dmv twv aub svp zsm nvt mbt tov oa ea ed eo ev dd mi miv tm cq ipv iom iov tgv wo zgn bv nv vof cv btw nb zoz va ibv avg ca pm am as jl mv');

/**
 * Ordinary words of bank texts, of companies and authorities first. Left out on purpose, because they are names as well:
 * water, loon, schade, korting, eten, boeken, loten, winkel, markt, kamer, zaal, pas, borg, bus, reis, brand, opstal,
 * dekking, tuin, keuken, zomer, winter, goede, doel, bonus, post, diesel, tol, bel, pin, per, na, bill, price, gift, iban.
 */
export const EVERYDAY = set(
  // paying
  'betaling betalingen betaald betaalt betalen betaalverzoek betaalverzoeken betalingskenmerk betaalkenmerk betaaldatum betaalpas betaalpakket betalingsregeling betalingsherinnering aanbetaling restbetaling slotbetaling vooruitbetaling nabetaling deelbetaling termijnbetaling uitbetaling uitbetalingen terugbetaling terugbetaald terugbetalen terug',
  'overboeking overboekingen overschrijving overschrijvingen storting stortingen gestort inleg opname opnames geldopname afschrijving afschrijvingen bijschrijving bijschrijvingen afgeschreven bijgeschreven overgemaakt ontvangen ontvangst verwerkt verwerking verrekening verrekend afrekening eindafrekening jaarafrekening',
  'incasso incassant incassobureau incassodatum sepa machtiging machtigingen machtigingskenmerk machtigingsnummer mandaat mandaatnummer automatische automatisch doorlopende doorlopend eenmalige eenmalig periodieke periodiek dagelijkse dagelijks wekelijkse wekelijks tweewekelijks maandelijkse maandelijks halfjaarlijkse halfjaarlijks jaarlijkse jaarlijks',
  'factuur facturen factuurnummer factuurnr factuurdatum faktuur nota rekening rekeningen rekeningnummer rekeningnr termijn termijnen voorschot voorschotten correctie herziening restitutie teruggave teruggaaf vergoeding vergoedingen onkosten onkostenvergoeding reiskostenvergoeding kilometervergoeding thuiswerkvergoeding schadevergoeding declaratie declaraties',
  'bedrag bedragen totaal saldo restant kosten tarief tarieven btw incl excl inclusief exclusief netto bruto openstaand openstaande verschuldigd verschuldigde resterend resterende achterstand achterstallig achterstallige contant contante pinnen pinbetaling opladen opwaarderen tegoed beltegoed waarborgsom borgsom euro euros tikkie verhoging verlaging',
  // numbers and labels
  'id code codes wachtwoord nummer nr kenmerk referentie referentienummer dossier dossiernummer zaaknummer klant klantnummer klantnr debiteur debiteurnummer debiteurennummer relatienummer ordernummer ordernr bestelnummer bestelnr polis polisnummer polisnr polisblad contract contractnummer overeenkomst lidnummer boekingsnummer reserveringsnummer aanslagnummer aanvraagnummer',
  'naam adres omschrijving mededeling betreft betreffende inzake onderwerp reden specificatie overzicht jaaroverzicht maandoverzicht mail',
  // home
  'huur huurprijs huurbetaling huurverhoging huurachterstand huurovereenkomst huurcontract huurwoning koopwoning kamerhuur zaalhuur woning huis appartement garage garagebox berging parkeerplaats servicekosten stookkosten erfpacht verhuizing onderhoud onderhoudscontract onderhoudsbeurt tuinonderhoud reparatie reparaties lekkage ontstopping installatie isolatie zonnepanelen badkamer schilderwerk schoonmaak vve vereniging eigenaren woningstichting woningcorporatie',
  'energie energienota energieverbruik energielevering elektra elektriciteit gas gasverbruik stroom stroomverbruik waterverbruik waterlevering drinkwater leidingwater warmte stadsverwarming verwarming verbruik netbeheer netbeheerder meterstand meterstanden',
  'internet internetabonnement glasvezel televisie telefoon telefonie telefoonabonnement mobiel mobiele bundel databundel simkaart abonnement abonnementen licentie licenties website domeinnaam hosting software',
  // bank and insurance
  'bank betaalrekening spaarrekening spaargeld spaarrente spaaropdracht sparen lening leningen aflossing aflossingen hypotheek hypotheekrente hypotheeklasten rente rentebetaling debetrente krediet kredietrente roodstand creditcard creditcardafrekening belegging beleggingen beleggen dividend',
  'verzekering verzekeringen premie premies premiebetaling eigen risico basis basispakket aanvullend aanvullende inboedel aansprakelijkheid rechtsbijstand pechhulp wegenhulp uitvaart zorgverzekeraar medicijnen apotheek brillen lenzen ziekenhuis fysio fysiotherapie behandeling behandelingen consult controle intake recept',
  // tax and authorities
  'belasting belastingen belastingdienst belastingaanslag gemeentebelastingen aanslag aanslagen aangifte voorlopige definitieve naheffing naheffingsaanslag heffing heffingen heffingskorting loonheffing loonheffingen rioolheffing afvalstoffenheffing reinigingsheffing waterschapsheffing watersysteemheffing zuiveringsheffing ozb woz leges boete boetes bekeuring verkeersboete parkeerboete verkeersovertreding snelheidsovertreding dwangsom aanmaning dwangbevel deurwaarder invordering invorderingsrente griffierecht kwijtschelding uittreksel vergunning vergunningen subsidie subsidies',
  'gemeente gemeentelijke provincie provinciale waterschap rijksoverheid overheid rijksbijdrage kadaster rechtbank toeslag toeslagen huurtoeslag zorgtoeslag kinderopvangtoeslag kindgebonden budget kinderbijslag uitkering uitkeringen bijstand bijstandsuitkering werkloosheidsuitkering arbeidsongeschiktheid pensioen pensioenen pensioenfonds ouderdomspensioen aow studiefinanciering studieschuld',
  // work
  'salaris salarissen salarisbetaling nettosalaris vakantiegeld vakantietoeslag eindejaarsuitkering dertiende overuren uren opdracht opdrachten stage stagevergoeding vrijwilligersvergoeding',
  // school and care for children
  'school schoolgeld schooljaar schoolreis schoolreisje schoolkamp schoolfonds schoolfoto schoolboeken schoolbijdrage ouderbijdrage opvang kinderopvang peuteropvang peuterspeelzaal kinderdagverblijf buitenschoolse naschoolse tussenschoolse opvanguren gastouderopvang gastouderbureau overblijven kinderen lessen zwemles zwemlessen zwembad rijles rijlessen rijexamen muziekles muziekschool bijles cursus cursussen opleiding studie examen lesmateriaal leermiddelen zakgeld kleedgeld',
  // clubs, giving, going out
  'contributie contributies lidmaatschap lid leden bijdrage bijdragen jaarbijdrage maandbijdrage ledenbijdrage kerkbijdrage kerkbalans vrijwillige vrijwillig donatie donaties giften collecte loterij stichting sportvereniging voetbalvereniging tennisvereniging hockeyvereniging zwemvereniging muziekvereniging speeltuinvereniging sport sportschool sportclub voetbalclub voetbal tennis hockey turnen judo fitness training trainingen toernooi competitie seizoen seizoenkaart',
  'museum museumkaart theater bioscoop concert festival evenement voorstelling dierentuin speeltuin pretpark uitje ticket tickets kaartje kaartjes entree toegang camping hotel vakantie weekend vakantiehuis vakantiewoning vakantiepark verblijf overnachting overnachtingen reservering reserveringen boeking boekingen annulering reissom vliegticket vliegtickets treinkaartje trein taxi vervoer',
  // buying
  'boodschappen supermarkt drogisterij bakkerij slagerij restaurant lunchroom lunch diner borrel etentje ontbijt koffie pizza maaltijd maaltijden maaltijdbox catering kantine bestelling bestellingen order aankoop aankopen verkoop webshop webwinkel online artikel artikelen product producten garantie klantenservice klantenkaart levering geleverd leveren bezorging bezorgen bezorgd verzending verzonden retour retouren kleding schoenen meubels speelgoed elektronica laptop computer wasmachine koelkast',
  'cadeau cadeautje cadeaubon cadeaubonnen cadeaukaart waardebon kraamcadeau verjaardag verjaardagscadeau verjaardagsfeest kinderfeestje feest feestje kerst kerstcadeau kerstmarkt sinterklaas pasen bruiloft',
  'benzine brandstof tanken tankbeurt parkeren parkeerbon parkeergarage parkeerticket laadpaal kenteken kentekenplaat nummerbord auto autohuur huurauto leaseauto lease leasecontract fiets fietsen apk keuring banden bandenwissel afval',
  // appointments and papers
  'afspraak gesprek oudergesprek tienminutengesprek informatieavond ouderavond vergadering bezoek bezichtiging paspoort rijbewijs identiteitskaart formulier uitnodiging herinnering aanvraag inschrijving bevestiging verlenging verlengen opzegging wijziging wijzigingen aanpassing terugbellen',
  // time
  'periode tijdvak maand maanden kwartaal halfjaar jaar jaren week weken dagen datum uur ingangsdatum startdatum einddatum vervaldatum looptijd lopende lopend volgende vorige vorig huidige afgelopen vanaf eerste tweede derde vierde laatste',
  // small words
  'de het een dit dat deze die er uw is wordt worden werd zijn heeft hebt hebben niet geen voor op in bij met om als wanneer daarna ook alle alles tot van aan door naar uit over via zonder tijdens tussen te volgens conform wegens vanwege namens tbv ivm ovv mbt aub svp',
  // English
  'rent invoice payment paid salary monthly yearly weekly subscription groceries birthday refund delivery shipping insurance tax mortgage deposit appointment meeting visit checkup check parents repair booking reservation hospital service electricity parking membership contribution tuition transfer transaction installment installments account purchase purchases orders expenses costs charges reimbursement benefits pension allowance amount number date month months year',
  'the your this that it if when for from to with at on by',
);

/** Words only an agenda text needs, mostly the start of a sentence. Some are rare surnames, so a bank text does without them. */
export const AGENDA = set(
  'bellen mailen regelen kopen knippen afhalen ophalen brengen inleveren terugsturen graag let kom komt neem breng vergeet vul stuur betaal maak meld kijk bekijk controleer bevestig zorg wacht nog hier nu morgen vandaag geachte hallo hoi groet groeten bedankt dank alvast vriendelijke vriendelijk hartelijke',
  'je jij jouw jullie wij we ik hij zij ze mijn onze my our you please bring call remember pay thanks thank dear hello regards',
);

/** Money, insurance and tax: a compound that ends in one of these says what it is about ("zorgpremie", "parkeervergunning"). */
const MONEY_WORD = /(?:premie|kosten|bedrag|termijn|geld|nota|verzekering|belasting|vergunning|rekening)$/;

const inLists = (low: string, sets: readonly ReadonlySet<string>[]): boolean =>
  low.replace(/'s$/, '').split(/['&-]/).every((w) => sets.some((s) => s.has(w)) || (w.length >= 7 && MONEY_WORD.test(w)));

const BANK = [EVERYDAY, CALENDAR, JOINERS, PARTICLES, TITLES, ALSO_SURNAMES];
/** Whether a bank text may send a word (in small letters); "foto's" counts as "foto", a word with a hyphen as its parts. */
export const inBankLists = (low: string): boolean => inLists(low, BANK);

/** Whether an agenda text sends a word where another word would be held back as a name. */
export const listed = (low: string): boolean =>
  inLists(low, [EVERYDAY, AGENDA, CALENDAR, JOINERS, PARTICLES]) || (TITLES.has(low) && !ALSO_SURNAMES.has(low));
