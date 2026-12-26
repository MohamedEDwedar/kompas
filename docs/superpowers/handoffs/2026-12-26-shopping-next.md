# Shopping (Clarity C11): where it stands, and what comes next

26 December 2026. Work on the app stops here for now. This note is for whoever goes on: it needs no memory of the work before it.

- **Steps 1 to 3** (honest prices) are in main (#74).
- **Steps 4 to 8** (the whole list per shop) are built and reviewed. They go to the owner as one update, together with `clarity-c7` and `known-problems-3`: branch `closing-dec26`.
- **Not started:** step 8b (weekly offers from PrijsProfeet) and steps 9 to 11.

The plan is `docs/superpowers/plans/2026-10-05-clarity-C11-shopping.md`. Its arithmetic, its price file rulings, its migration and its tests were corrected later; where it differs from this note, this note holds. Current texts and behaviour: `kompas-ui-spec.md` 5.58. Sources: `docs/stores.md` (Prices). The classifier: `docs/classifier.md`.

## How it works now

| Part | Where |
|---|---|
| Which shops are asked, and in what order | `src/services/shopping/priceCheck.ts`, `config/prices.json` |
| Is a found product the one on the list | `equivalence.ts` (rules, then the classifier; the owner's answer goes before both) |
| Which packs are compared, and at what size | `packs.ts` |
| Prices, doubts, totals, plans, claims | `prices.ts` (`buildPriceModel`), `src/engine/{basketTotals,plans,estimate}.ts` |
| What a check came to, also after a restart | `listBest.ts`, the setting `list.check.<id>` |
| "This is it" and "Not this" | `answers.ts`, rows in `price_verdicts` with `prompt_version` "owner" |
| Page, card, sheets | `src/screens/ListDetail.tsx`, `src/components/ShopTotals.tsx`, `src/components/sheets/{ItemPrices,PlanChooser}.tsx` |
| The demo | `src/data/demo/listPrices.ts`, through the same model as real prices |

Three tests guard what is said:
- `wholeListProperty.test.ts`: 6 000 made-up lists, held against a truth that knows nothing of the model.
- `badgeShare.test.ts`: how often something is named, and how often that is wrong. It prints the shares.
- `wholeList.test.ts`: cases worked by hand.

A change in prices, packs or totals has to be read in all three.

**What was measured** (3 000 made-up lists): a cheapest shop on 8,7 % of the lists, 8,1 % of those really dearer, by € 2,33 on average; two shops called cheaper on 4,7 %, 4,3 % wrong; a cheapest shop for 43,2 % of the items with a price at two shops, 2,4 % wrong.

## Step 8b: weekly offers from PrijsProfeet

The owner wished this on 26 December 2026. It may be built; merging it needs the owner's own yes.

**Why.** The open price file has stood still since 12 December 2026, so from 27 December it gives no price at all (`fileMaxAgeDays` 14). Plus, Dirk, Hoogvliet, DekaMarkt, Vomar and Aldi then have only the owner's receipts.

**What their terms say**: version 1.22 of 25 December 2026. Their site refuses automatic readers, but a copy with its history is on GitHub (the site's version is the one that binds). They change often, so **read them again before building**:

    gh api repos/PrijsProfeet/supermarkt-api/contents/voorwaarden/api-voorwaarden.md -q .content | base64 -d

- **Article 6, fetching.** Allowed: fetching all offers that run now or start soon, regularly and whole, through the list endpoints (`/api/v1/products` and `/api/v1/search`), page by page, per chain or all at once. Their data changes once a night, "a few times a day is ample". Not allowed: walking the catalogue product by product, or passing their data on as it is.
- **Article 6, the name.** Free use needs "PrijsProfeet" as the source, with a link to `prijsprofeet.nl`, on every screen where their data stands. Nothing may suggest that a shop is behind it.
- **Article 7, keeping.** A price that is shown as current is at most 24 hours old. When the use ends, what is stored goes within 14 days. Kompas is stricter: everything goes after 24 hours (S-70).
- **Articles 6 and 7, this repository.** No row of theirs in a public repository. Fixtures are made up.
- **Article 4, a key** may not be in an app that is given to others, nor in a public repository. So Kompas uses none; the limits are then 30 to 120 requests a minute per endpoint and IP address (article 3).
- **Article 9:** prices can differ from the shop's, so the page says where they come from.
- **Article 15:** the phone asks them directly, so they see its IP address. That belongs in the network table of `README.md`.

**What was seen on 26 December 2026**, without a key: `/api/v1/retailers`, `/api/v1/products/promotional/all` and `/api/v1/search` answered; 15.800 current offers of about 1,2 kB each, so about 19 MB for all shops together. Fetch only the shops on the owner's lists, and measure it on mobile data. Some rows are nonsense, such as a price of € 0,01. Article 6 names `/products` and `/search` as the list endpoints, not `/products/promotional/all`: use those two, or ask.

**How to build it** (S-70 to S-73)
1. A price source of its own, `offers`, behind the registry (`src/integrations/prices/providers/`, `config/prices.json`), with a kind of its own beside `app`, `file` and `receipt`. `PriceKind` is text in the database, so no migration. `SOURCE` in `priceText.ts` needs its icon and words; every place that draws a source reads that one map.
2. It fetches a shop's lists whole, for the shops on the owner's lists, at most twice a day, and searches them on the phone. **No word of a list ever leaves the phone.** `/search` is there with a word as well: ask it for a shop only. No key. A User-Agent without the owner's name or address. A new row in the network table of `README.md`.
3. Only offers of now and of the coming week. An offer is a price of that shop with its days, read by `src/engine/offers.ts` like every other offer.
4. `original_price` is the shop's ordinary price only when it is higher than the offer and the row was read in the last 24 hours. `historical` never counts. A row without a size or an end day, or with a price like € 0,01, is a doubt or is left out.
5. A shop known only from offers stays "without a price" for the rest of the list. So it is no rival, and all rules about doubts stand as they are.
6. Three uses: a line under the product, how many of the list's products are on offer per shop, and "starts on Monday". Prototype first, in three languages.
7. Rows older than 24 hours are deleted, not only ignored. "Reset shops" removes them too.

**What it may bring.** For a made-up list of 12 products on 26 December: on offer at Hoogvliet 9, Jumbo and Plus 7, Albert Heijn and Vomar 6, Poiesz 5, Aldi and Dirk 4, Lidl, DekaMarkt and SPAR 2.

**Look out for**
- The matching: an offer's title goes through `equivalence.ts`, so more questions compete for the same 120 a check. Offers with a doubt come last in value, so measure the shares again.
- `fetchedAt` is the day the row is from, `cachedAt` when it was asked. The two limits (24 hours and `quoteTtlHours`, 6) are different things.
- The emulator has no key: there an offer counts only with exactly the same name.

## Step 9: near words in the open price file

**Only when the file moves again.** Look first at the commits of `supermarkt/checkjebon`, `data/supermarkets.json`: without one after 12 December 2026, leave this out and say so in `docs/stores.md`.

- The plan's fuzzy match (letters in order) is nonsense on the real file: "tahin" finds sanitary towels, "eieren" interdental brushes. Do not build it.
- Build near words over the words already in the index: the same word, a part of a Dutch compound, or its plural.

```ts
/** "brood" ~ "volkorenbrood", "komkommers" ~ "komkommer". */
export const near = (q: string, w: string): boolean =>
  w === q || (q.length >= 4 && (w.startsWith(q) || w.endsWith(q))) || (w.length >= 4 && q.startsWith(w) && q.length - w.length <= 2);
```

- Files: `providers/checkjebon/{parse,index}.ts`. A product counts when every word of the question hits. Exact rows first, in today's order; then near rows by number of words and price; `MAX_QUOTES` (10) together. Near rows are added to exact ones, not only when there is none.
- It also finds "Boterhamworst" for "boter". That is what the equivalence question is for.
- Size: small.

## Step 10: the cheaper shop in "Can I afford it?"

**After C7 is in main.** Until then it has no caller, and nothing shows.

- New `src/services/shopping/cheapest.ts`: `cheapestShopFor(db, { name, unit? }, now, { sources? })` gives the best **real** price or null. The product's name gives its unit and usual size; then cached quotes and receipts, `readVerdicts`, `buildPriceModel`.
- It follows the rule for one item: name a shop only when `ItemPrice.named` is true. A product the classifier doubted or rejected must not count.
- One read for the receipts of all shops: an optional `searchAll` on `PriceSource`, answered by the `receipts` adapter from the same `paidLines` call. Asking 14 shops in turn would be 14 statements on a tap.
- `src/services/afford/cheaper.ts` calls it. If C7 has a version of its own there, replace it.
- Expect little: the cache holds only words of shopping lists, for 6 hours, and receipts know groceries. For "sneakers" there is no price anywhere.
- Size: small.

## Step 11: documents, the About row, the last checks

- **The row "Price data" in Settings → About** (S-55): where prices come from, with the MIT notice of Checkjebon (`docs/licences/checkjebon-MIT.txt`), and PrijsProfeet's name and link once step 8b is in. It waited for C7 and C8, which change those pages. Prototype first.
- `docs/DECISIONS.md` has no entry for steps 4 to 8 yet. The rulings below are the material for it.
- `docs/STATUS.md`, `docs/stores.md`, `README.md`.
- By hand on a phone: a list of ten products at Albert Heijn, Lidl and Jumbo with the owner's key; a Lidl price with the receipt icon and its day; mobile data without a price file does not say "No connection"; the shop on the Shopping page is the one in the list, and goes when a quantity changes; flight mode keeps the prices of the last 6 hours.

## Left open, on purpose

- **A shop that misses a product is no rival** (P-7). In the made-up world Lidl sells everything 10 % cheaper and is known only from receipts; then 82 % of the named shops are not the cheapest of all. The page says "1 item without a price" beside such a shop. Counting it leaves almost no named shop.
- **The question to the classifier still asks for the size too.** Asking for the product alone brought nothing on made-up lists, and only a new recording with the owner's key can say more.
- **At most three products a shop** stand under "Is this it?" at a time.
- Sizes Kompas cannot read or compare: `docs/STATUS.md`, "Known and left as it is (C11)".
- **"Without an AI key" on a list means the TypeSafe key.** With only an AI model set up it stands there too, and the page behind its button says that the model then does the sorting. The words need a ruling, in three languages.
- **Never tried:** a real phone, real shop prices, a key together with the shops' apps. Nobody who reads Arabic has read the Arabic texts.

## The rulings, one sentence each

Struck ones were replaced later; the newer one is named.

### On the plan (P)

| | |
|---|---|
| P-1 | Of the open price file only shops whose prices still change count: Jumbo, SPAR, Poiesz (`config/prices.json`). |
| P-2 | Lidl's rows in that file are left out: a third site's data, mostly without a size. |
| P-3 | A price of the file counts for 14 days since that shop's prices last changed, a receipt for 90 days. |
| P-4 | The file's date is asked from GitHub with one small request; without an answer the moment of the download counts. |
| P-5 | Near words, not letters in order, and only when the file moves again (step 9). |
| P-6 | A price is guessed only for a shop with real prices for 70 % of the list, from ordinary prices; a guess is never a reason to go to a shop and never a saving. |
| P-7 | A shop is named only when another one has the whole list too, and it stays cheapest with its guesses at their dearest. |
| P-8 | Two shops are worth a word, or a second stop, from € 2. |
| P-9 | A receipt line without a size is shown and not counted when the usual size is known. |
| P-10 | The cheapest shop of a list is kept in a setting, not in a column, as long as the list has its prices. |
| P-11 | No "Cheapest now" in the sheet of a list's product. |
| P-12 | "Cheapest now" on a product's page looks back 90 days. |
| P-13 | The cheaper shop in "Can I afford it?" comes with C11, not with C7 (step 10). |
| P-14 | Steps 1 to 3 went to main early. |
| P-15 | No other price source for now; since 26 December step 8b is one, because it fetches lists whole and sends no word. |
| P-16 | Packs are compared between half and twice the usual size, or the middle one; for kilos and litres see S-50. |

### Steps 1 to 3 (S-1 to S-13)

| | |
|---|---|
| S-1, S-12 | A list without any current price says so; one message per situation. |
| S-2 | Texts are generated before a merge, never after it. |
| S-3 | A receipt line Kompas doubts, one of a receipt that does not add up, or of a day to come is no price. |
| S-4 | Prices are compared before the discount, on the list and on the product's page. |
| S-5 | Without a usual size the size in the words decides ("Cola 1,5 L" is not "COLA 0,5L"). |
| S-6 | The small findings of the first review were built. |
| S-7, S-11 | No Lidl rows of the third site in the fixtures; those in the git history stay. |
| S-10 | A doubted line stays in a product's history and never decides "Cheapest now". |
| S-13 | A chosen plan keeps its prices and says their day. |

(S-8 and S-9 are not in the ledger.)

### Steps 4 and 5: totals and what is named (S-14 to S-48)

| | |
|---|---|
| S-14, S-18 | Every price is worked out three ways: as shown, at the till in whole packs, and for as much as the list asks for; a claim holds in all three. |
| S-15 | Prices for 70 % of the list have to be known before a shop is named. |
| S-16 | Shops are ordered with guesses at their dearest, and what a shop lacks counts at the cheapest price elsewhere. |
| S-17 | A chosen plan without a day for its prices is dropped, with "Check again before you go to the shop." |
| S-19 | A guess from one other price lies between 0,6 and 1,4 times that price. |
| S-20 | What a guess can cost comes off what a plan saves. |
| S-21 | A question that failed is asked once more; after that nothing is named, and list and Shopping page follow the same kept outcome. |
| S-22, S-36 | A product nobody judged counts at a rival when it is cheaper at the till and can be for as much; questions that can change something go first. |
| S-23 | Offers are judged on the shopping day, or on today when that is later. |
| S-24 | The small findings of that review; two shops are offered first when they have a real price that no single shop has. |
| S-25, S-34 | A saving is counted from the least the usual shop can ask, in all three ways. |
| S-26 | When a shop is named, its plan is offered first, unless two shops are surely € 2 cheaper. |
| S-27 | Ended by S-42. |
| S-28 | No name beside a shop that did not answer. |
| S-29 | Another list's check can leave the Shopping page's shop older, for at most six hours. |
| S-30 | The list's signature is taken before the first question; a list that changed during a check names nothing until the next one. |
| S-31 | A question whose time is up no longer blocks a later one. |
| S-32 | One piece beside packs by weight is a pack without a size when it costs between half and twice as much; otherwise it is not compared. |
| S-33 | Rolls, washes, tablets, bags, slices and the like are read as pieces. |
| S-35 | A pack without a size holds between half and twice the usual one; not for kilos and litres (S-68). |
| S-37, S-41 | Known limits stand in `docs/STATUS.md`: "10 st" of eggs is ten packs, bread "per stuk" everywhere, "12 plakjes" beside grams, size words on receipts. |
| S-38 | How often a shop is named is measured by a test with a floor. |
| S-39 | A shop is priced on its own right pack that is cheaper at the till and for as much. |
| S-40 | The builder's choices of that round stand. |
| S-42, S-43 | Where the owner's own size is usual, or in the words, and the shop has it within 5 %, another size is no doubt; not for kilos and litres, and a product chosen by hand chooses no size. |
| S-44 | Tests and measurements judge by a truth of their own (`src/test-utils/shoppingTruth.ts`), never by the model. |
| S-45 | The stored price file is version 3. |
| S-46 | The words are "Cheapest found", never "best". |
| S-47 | For kilos and litres a product without a size counts as so many packs of the usual size. |
| S-48 | A cent that is off is explained and repaired, not tolerated. |

### Steps 6 to 8: words, screens, answers (S-49 to S-69, S-74)

| | |
|---|---|
| S-49 | A product the classifier calls "perhaps" is a doubt. |
| S-50 | For an item in kilos or litres packs of every size are compared. |
| ~~S-51~~ | Amounts only without any doubt; replaced by S-53. |
| S-52 | The owner can say "This is it" or "Not this"; that holds for the product on every list. |
| S-53 | No amounts for what is cheaper, only words, from € 2; the totals per shop stay. |
| S-54 | Arabic: shops are "متاجر", not "محطات". |
| S-55 | The row "Price data" in About comes with step 11. |
| S-56 | The classifier is still asked about the size too. |
| S-57 | P-7 stays: a shop that misses a product is no rival. |
| S-58 | "Three stops" is gone. |
| S-59 | "Reset plan" removes the owner's answers with the lists; "Reset shops" keeps them. |
| S-60 | The builder's other choices of step 8 stand. |
| S-61 | One item's cheapest shop follows the rules of the whole list, with its doubts worked out in one place. |
| S-62 | "This is it" is offered only where a yes makes the product its shop's price; no size is made up from a yes. |
| S-63 | Answered products stay visible, with "Change". |
| S-64 | The kept outcome is of the list that was asked about, and the page gives the true reason. |
| S-65 | Every shop of the list has a row; one without any price says so. |
| S-66 | The words in the list card never push the list's name away. |
| S-67 | "1 item without a price", not "1 item missing": the shop may well sell it. |
| S-68 | For kilos and litres nothing that is said may lean on a pack of unknown content: not for an item, a list, two shops or a plan. |
| S-69 | The same product from two sources is one question, and a yes holds for both. |
| S-74 | An order that is cancelled, goes on after all, or turns out to be refunded takes the kept receipt prices and check outcomes along. |

### Step 8b, not built (S-70 to S-73)

| | |
|---|---|
| S-70 | A source of its own, only offers of now and next week, for the owner's shops; lists fetched whole at most twice a day, kept 24 hours at most, searched on the phone; no word leaves, no key, no name in the User-Agent. |
| S-71 | Their name with a link on every page that shows such a price; no row of theirs in this repository. |
| S-72 | An offer is a price with its days; `original_price` counts only when higher and read within 24 hours; a shop known only from offers stays without a price for the rest; `historical` never counts. |
| S-73 | Three uses: a line under the product, the number of products on offer per shop, and "starts on Monday"; prototype first. |

## Working on it

- Tests, pictures and the emulator run on GitHub: "Design drift" on every push, "Capture references" and "Android smoke" by hand. The capture renews every picture: keep those of the frames you changed and put the others back.
- **Do not let an emulator run touch the time between midnight in Amsterdam and midnight UTC.** The app is a day further then than the machine that made the data, and a check's outcome ends at midnight in Amsterdam.
- The walk (`tools/emulator-smoke/smoke.py`) really asks Albert Heijn about five products.
- React Native's own test mock says 200 % text. A test about the usual size has to set `PixelRatio.getFontScale` to 1.
- Never compare a rendered element inside an array in `toEqual`: when it fails, the test process crashes on it and the whole file is lost.
