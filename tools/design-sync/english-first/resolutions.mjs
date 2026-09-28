// English first: the human decisions for the items convert.mjs reports (report.md). convert.mjs reads this file.
//   rules    old Dutch-anchored rule (its regex as a string) → the hand-written English-anchored NL and AR rules
//   keep       an untranslated string → why it stays exactly as written (in every language, as today)
//   keepFiles  the same decision for every untranslated string of one part
//   resolved   a string of report §5 → how it is solved (a patch below)
//   jsSkip     top-level JS statements (by a name on their first line) the conversion must not touch
//   patches    exact edits on the converted parts (each must match once)
const MONTHS = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
const CATS = 'Groceries|Eating out|Delivery|Coffee & snacks|Transport|Clothing|Other|Income|Outstanding|Subscriptions|Housing';
const only = (why, texts) => Object.fromEntries(texts.map(t => [t, why]));

export default {
  rules: {
    // The PaceRuler / CategoryTile aria-label: category and status words come from the maps, the rest from the rule.
    // The numbers also take a decimal ("22.7"): the Dutch rule matched whole numbers only, so the one decimal label
    // (Overig, spent 22.7) read "Other, 22.7 van 80 euro, op schema" in English and Arabic. Dutch is unchanged;
    // English and Arabic now read the label in their own words (report: deviation).
    [String(/^(.+), (\d+) van (\d+) euro, (.+)$/)]: {
      nl: "[/^(.+), (\\d+(?:\\.\\d+)?) of (\\d+(?:\\.\\d+)?) euro, (.+)$/, (m,a,b,c,d)=>`${NL_CATS[a]||a}, ${b} van ${c} euro, ${{ 'on track':'op schema','ahead of pace':'voor op schema','over':'over' }[d]||d}`]",
      ar: "[/^(.+), (\\d+(?:\\.\\d+)?) of (\\d+(?:\\.\\d+)?) euro, (.+)$/, (m,a,b,c,d)=>`${AR_CATS[a]||a}، ${b} من ${c} يورو، ${{ 'on track':'على المسار','ahead of pace':'متقدّم','over':'تجاوز' }[d]||d}`]",
    },
    // "24 Sep" / "Sep '26": the month names now come from NL_MONTHS / AR_MONTHS, keyed by the English abbreviation.
    [String(/\b(\d{1,2}) (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)\b/g)]: {
      nl: `[/\\b(\\d{1,2}) (${MONTHS})\\b/g, (m,d,mo)=>\`\${d} \${NL_MONTHS[mo]}\`]`,
      ar: `[/\\b(\\d{1,2}) (${MONTHS})\\b/g, (m,d,mo)=>\`\${d} \${AR_MONTHS[mo]}\`]`,
    },
    [String(/\b(jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec) '(\d\d)\b/g)]: {
      nl: `[/\\b(${MONTHS}) '(\\d\\d)\\b/g, (m,mo,y)=>\`\${NL_MONTHS[mo]} '\${y}\`]`,
      ar: `[/\\b(${MONTHS}) '(\\d\\d)\\b/g, (m,mo,y)=>\`\${AR_MONTHS[mo]} '\${y}\`]`,
    },
    // Category names inside composed sentences.
    [String(/\b(Boodschappen|Uit eten|Bezorgd|Koffie & snacks|Vervoer|Kleding|Overig|Inkomen|Openstaand|Abonnementen|Wonen)\b/g)]: {
      nl: `[/\\b(${CATS})\\b/g, m=>NL_CATS[m]]`,
      ar: `[/\\b(${CATS})\\b/g, m=>AR_CATS[m]]`,
    },
  },
  // Review Focus 1: every untranslated string stays exactly as written (nothing is guessed). English showed each of
  // them as written today, so the source keeps them; Dutch and Arabic show them as written, as before.
  keep: {
    ...only('brand, merchant, bank, product or service name', ['Albert Heijn', 'AH', 'Ziggo', 'Odido', 'Netflix', 'Spotify', 'Lidl', 'Jumbo', 'DeepSeek', 'Telegram', 'ABN AMRO', 'Lidl Plus', 'bol.com', 'Zalando', 'bunq', 'Revolut', 'Triodos', 'ASN Bank', 'Coolblue', 'Tikkie', 'Disney+', 'Eneco', 'Q-Park', 'Etos', 'Gemini', 'OpenAI', 'Gmail', 'Outlook / Microsoft 365', 'Klarna · Zalando € 103 · Coolblue € 309', 'AI', 'CAMT']),
    ...only('a proper name in the demo data (employer, place)', ['Werkgever B.V.', 'Veghel', 'Coffee Company']),
    ...only('avatar initials', ['L', 'J', 'HW', 'BC', 'WB', 'VG', 'KL', 'ZA', 'TB', 'CB', 'NF', 'TK', 'CC', 'ZI', 'D']),
    ...only("the bank's own description, as the bank sends it", ['BEA, Betaalpas · ALBERT HEIJN 1633 VEGHEL,PAS123 · NR:8H2K3L 12.09.26/14:31', 'SEPA Overboeking · IBAN: NL•• •••• 9876 · Naam: Woningstichting · Omschrijving: Huur september']),
    ...only('technical value (handle, model id, path, URL, key, version, command)', ['@kompas_mo_bot', 'DeepSeek · deepseek-chat', 'gemini-2.5-flash', 'deepseek-chat', 'Downloads/Kompas', 'https://kompas.tail4f2a.ts.net', 'kp_••••••••••••••••7c1e', '7301••••••••••••:AAH••••••••••', '/check, /wish, /cash, /review', '0.1 (build 42)', 'Kompas.Api 0.8', 'https://', 'https://…', 'sk-••••••••••••••••4f2a', 'Gmail · m•••••@gmail.com']),
    ...only('log line (machine output; the LogViewer is translate="no", see patches)', ['14:02:11 bank.sync abnamro ok inserted=3 skipped=41 359ms', '14:02:10 bank.sync abnamro balance=•••• accounts=2', '13:58:40 receipts.lidl ok new=1 380ms', '13:58:39 receipts.ah ok new=0 512ms', '13:58:20 mail.sync gmail headers=18 parsed=4 skipped=14', '13:58:22 ai.extract deepseek tokens=1.2k 2.1s conf=0.91', '13:40:02 alerts.eval fired=recurring_candidate(Disney+)', '08:00:31 bank.sync abnamro ERROR timeout after 30s', '08:00:00 scheduler tick jobs=4']),
    ...only('a number with a unit', ['2×', '4,2 MB', '4,1 MB', '3 × € 34,33', '/kg', '${…} px']),
  },
  // The design-system page (outside the phone) is English developer copy with a few Dutch component samples; both were
  // shown as written in every language today.
  keepFiles: { '6-ds.html': 'design-system page: English developer copy, or a Dutch component sample shown as written in every language today' },
  // Items of report §5 (strings left as they are whose Dutch or Arabic the new rules would change) and how each is solved.
  resolved: {
    '13:58:40 receipts.lidl ok new=1 380ms': 'the LogViewer is translate="no" (patch), so every language shows the log as written, as before',
    '13:58:39 receipts.ah ok new=0 512ms': 'the LogViewer is translate="no" (patch), so every language shows the log as written, as before',
    'First run (27 Sep 2026): a setup checklist on the sky. The ring counts the steps done; the next step opens with the one primary button; done steps show their value. After the first import Today switches to the data layout and unfinished back-up / bank steps return as banners.': 'the date in this developer note is wrapped in translate="no" (patch)',
  },
  jsSkip: [
    'SCREENS', // the prototype's screen list feeds the side nav outside the phone, which is never translated
  ],
  patches: [
    { file: '7-js.html', why: "CATKEY's values are CSS keys (--cat-inkomen), not copy: the dictionary's 'inkomen' → 'income' must not touch them",
      find: "'Income':'income'", replace: "'Income':'inkomen'" },
    { file: '7-js.html', why: "KINDKEY maps a receipt line's kind (now English, like the data) to its CSS key: keys follow the data, values stay CSS keys",
      find: "const KINDKEY = { staple:'boodschappen', vers:'fresh', snack:'uiteten', drank:'vervoer', 'ready-made':'kleding', huishouden:'household', verzorging:'sparen', 'non-food':'overig' };",
      replace: "const KINDKEY = { staple:'boodschappen', fresh:'vers', snack:'uiteten', drink:'vervoer', 'ready-made':'kleding', household:'huishouden', 'personal care':'sparen', 'non-food':'overig' };" },
    // Composed sentences that showed a Dutch name inside the English (and Arabic) today: the rules copy a captured
    // name as it is. The name stays Dutch there, so every language keeps its words (a gap to fix as a copy change).
    { file: '7-js.html', why: '"fixed cost Autoverzekering": the commit name inside the sentence was Dutch in every language',
      find: "{ m:'Car insurance', commit:'Car insurance', amt:68.00 }", replace: "{ m:'Car insurance', commit:'Autoverzekering', amt:68.00 }" },
    { file: '7-js.html', why: '"fixed cost Huur": the commit name inside the sentence was Dutch in every language',
      find: "{ m:'Rent · Housing association', commit:'Rent', amt:1150.00 }", replace: "{ m:'Rent · Housing association', commit:'Huur', amt:1150.00 }" },
    { file: '7-js.html', why: 'the "Edit: …" toast named the receipt line in Dutch in every language',
      find: 'toast(`Edit: ${RECEIPT[i].n}`)', replace: 'toast(`Edit: ${NL[RECEIPT[i].n] || RECEIPT[i].n}`)' },
    { file: '7-js.html', why: "the candidate sheet's name field (set by script, never translated) showed the Dutch name in every language",
      find: "$('#cand-name').value = c.n;", replace: "$('#cand-name').value = NL[c.n] || c.n;" },
    { file: '5-sheets.html', why: 'the category toast named a category outside CATS in Dutch in every language',
      find: "pickCategory('Savings')", replace: "pickCategory('Sparen')" },
    { file: '5-sheets.html', why: 'the category toast named a category outside CATS in Dutch in every language',
      find: "pickCategory('Transfer')", replace: "pickCategory('Overboeking')" },
    // Avatar initials are computed from the name; the names are English now, the initials stay as they were.
    { file: '7-js.html', why: 'avatar initials: the Dutch names\' initials, for the names whose English starts differently',
      find: 'const initials = m => m.replace(',
      replace: "/* Avatar initials as the prototype showed them (from the Dutch names) where the English name starts differently. */\nconst INITIALS = { 'Car insurance':'A', 'Rent · Housing association':'H', 'Municipality of Veghel':'GV', 'Gym BasicFit':'SB', 'Water board':'W', 'Grapes':'DR', 'Strawberries':'AA' };\nconst initials = m => INITIALS[m] || m.replace(" },
    { file: '7b-extra-js.html', why: 'product avatar initials: the Dutch names\' first two letters',
      find: '${p[0].slice(0,2).toUpperCase()}', replace: '${(INITIALS[p[0]] || p[0].slice(0,2)).toUpperCase()}' },
    // English design-system copy that the English-anchored rules would now translate in Dutch / Arabic.
    { file: '7-js.html', why: 'design-system swatch notes are English and were shown as written in every language ("income" would become "inkomen")',
      find: '<br><span>${c[3]}</span>', replace: '<br><span translate="no">${c[3]}</span>' },
    { file: '7-js.html', why: 'the first-run note\'s date was shown as written in every language; the month rule would now translate it',
      find: "'today-setup':'First run (27 Sep 2026):", replace: "'today-setup':'First run (<span translate=\"no\">27 Sep 2026</span>):" },
    { file: '4c-extra-screens.html', why: 'The log lines are machine output, shown as written in every language today; the English-anchored rules would read "receipts.lidl" as "bonnen.lidl" in Dutch',
      find: 'data-component="LogViewer">', replace: 'data-component="LogViewer" translate="no">' },
    // The language switch: English is the source and the default; Dutch and Arabic come from NL / AR and the rules.
    { file: '9-i18n.html', why: 'header: English is the source language',
      find: '/* ===== Language: Dutch (default) / English. Numbers and dates keep Dutch formatting (spec §9). ===== */',
      replace: '/* ===== Language: English (the source and the default) / Dutch / Arabic. NL and AR are keyed by the English source text; RULES and AR_RULES\n   match English composed sentences and produce Dutch and Arabic. A key "<English>@2" is a second translation of the same English\n   (English first collision rule); English shows it without the marker. Numbers and dates keep Dutch formatting (spec §9). ===== */' },
    { file: '9-i18n.html', why: 'the dictionaries per display language',
      find: 'const DICTS = { en: EN, ar: AR }, RULESETS = { en: RULES, ar: AR_RULES };',
      replace: 'const DICTS = { nl: NL, ar: AR }, RULESETS = { nl: RULES, ar: AR_RULES };' },
    { file: '9-i18n.html', why: 'English shows the source text, without a collision marker',
      find: "function t(s){\n  const m = s.match(",
      replace: "function t(s){\n  if (lang === 'en') return s.replace(/@\\d+(?=\\s*$)/, '');\n  const m = s.match(" },
    { file: '9-i18n.html', why: 'the default language is English', find: "let lang = 'nl';", replace: "let lang = 'en';" },
    { file: '9-i18n.html', why: 'text nodes: every language goes through t() (English only drops a collision marker)',
      find: "const v = lang !== 'nl' ? t(origText.get(n)) : origText.get(n);", replace: 'const v = t(origText.get(n));' },
    { file: '9-i18n.html', why: 'attributes: every language goes through t()',
      find: "n.setAttribute(a, lang !== 'nl' ? t(attrs[a]) : attrs[a]);", replace: 'n.setAttribute(a, t(attrs[a]));' },
    { file: '9-i18n.html', why: "a text input's value: NL instead of EN",
      find: "if (n.value === attrs.value || n.value === EN[attrs.value] || n.value === AR[attrs.value]) n.value = lang !== 'nl' ? t(attrs.value) : attrs.value;",
      // attrs.shown: the value this function last showed. A value the rules translate ("1 Mar 2027" → "1 mrt 2027") is in
      // neither dictionary, so without it a language switch left it in the previous language. The references switch
      // en → nl → ar → en and shoot the sheets in English: before, the English source-language value stuck from the
      // first English pass; now it follows the language, so the English sheets show the same English.
      replace: 'if (n.value === attrs.value || n.value === attrs.shown || n.value === NL[attrs.value] || n.value === AR[attrs.value]) n.value = attrs.shown = t(attrs.value);' },
    { file: '9-i18n.html', why: 'new nodes are translated in every language (English drops collision markers)',
      find: "new MutationObserver(muts => { if (lang === 'nl') return; for", replace: 'new MutationObserver(muts => { for' },
    // The anchor lines where new strings and rules are appended from now on (AGENTS.md §3, tools/design-sync/README.md).
    { file: '10-extra-i18n.html', why: 'anchor: new NL entries',
      find: '/* English first: strings that had only an Arabic entry;',
      replace: "/* NL anchor (English first): add a new string's 'English':'Dutch' entry above this line. */\n/* English first: strings that had only an Arabic entry;" },
    { file: '10-extra-i18n.html', why: 'anchor: new AR entries',
      find: '});\nAR_RULES.push(',
      replace: "/* AR anchor (English first): add a new string's 'English':'Arabic' entry above this line. */\n});\nAR_RULES.push(" },
    { file: '10-extra-i18n.html', why: 'anchor: new NL rules',
      find: "[/^(\\d+) active$/, '$1 actief']);",
      replace: "[/^(\\d+) active$/, '$1 actief'],\n  /* RULES anchor (English first): add a new English-anchored rule that produces Dutch above this line, and its Arabic partner at the\n     same place above the AR_RULES anchor (extract.mjs pairs RULES[i] with AR_RULES[i]). */\n);" },
    { file: '10-extra-i18n.html', why: 'anchor: new AR rules',
      find: "[/^(\\d+) active$/, '$1 نشطًا']);",
      replace: "[/^(\\d+) active$/, '$1 نشطًا'],\n  /* AR_RULES anchor (English first): add the Arabic partner of a new rule above this line, at the same index as in RULES. */\n);" },
    { file: '8-ar.html', why: 'header: AR is keyed by English',
      find: '/* ===== Arabic string set (keys are the Dutch source strings, same as EN). Western digits, Dutch money format. ===== */',
      replace: '/* ===== Arabic string set (keys are the English source strings, same as NL). Western digits, Dutch money format. ===== */' },
  ],
};
