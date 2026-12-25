# The joint account in Kompas (P-13)

**Status, 26 Dec 2026: work has stopped here. J-1 to J-3 and the sums and the reader of J-5 are built on `clarity-c8-joint`; no page shows any of it. See `docs/superpowers/handoffs/2026-12-26-joint-account.md`.** The reviews that are named below are not in the repository; what they changed is worked in, with its number.

Design. Read at f5e12dc8 (clarity-c8), 8be619f4 (clarity-c7), f26ad85c (known-problems-2). Every amount is worked out by hand. Names, amounts and accounts are made up. "me" = this phone (Sam, on the partner's), "Sara" = the partner, "J" = the joint account, "the pot" = what is on it.
**Reviewed three times (`review-joint-design.md`, `review-joint-1-2.md`, `review-joint-3.md`): D-1 to D-10, R-1 to R-5, M-1 to M-7, E-1 to E-9, P-1 to P-12 and the rulings J-13 to J-22 are worked in here, marked with their number.**
The main case is **(b)**: own accounts and salaries, and each puts an amount on J for shared costs every month. (b) is the default, and it wins where a choice costs clarity.
Decided on 25 Dec 2026: a private payment from J is shown on both phones until it is back: **section 11**, and the lines marked (11).

## 1. The rule

1. **J is a pot of its own. What is paid from it is nobody's debt and is in nobody's own Left to spend.** It counts once, in the pot, whole. What is on it and what went off it are the same on both phones; the forecast may differ, when only one of us knows a bill or an agreed amount (D-2).
2. **What I put on J is a fixed cost of mine:** the agreed amount of each month, from the first day of the period its due day belongs to, whether it is there yet or not. In detail (D-1, D-3, J-13), all in one pure function, `engine/putIn.ts`:
   - **Which period a due day belongs to** goes by the payday itself, not by the day the salary came, and by the number of the month: a due day at or after the payday belongs to the period that starts in its month, else to the one before (E-4). So every period has exactly one, also when the salary of Saturday 24 Oct comes on Friday the 23rd (R-2), and in February with a payday on the 30th and a due day on the 29th. What counts on its own day goes by the real period, as every payment does.
   - **Which month a transfer fills:** the one whose days it falls in, from seven days before the due day until the days of the next begin (C8's `billOpens`). Two halves fill it together. (`debitsOfBills` itself gives one debit per bill, so it cannot be called here.)
   - **What a transfer has left after that,** when all that is missing there is in it, fills the month **before**, when that is still open; else the **next** one, when it came in the ten days before its days begin (`EARLY_DAYS`, one constant with a salary that comes early) (R-1). 950 on 15 Dec: 900 for the 25th, and the 50 goes back for something or counts on its day (E-1).
   - **The due day stands with each amount** (E-2). From the 25th to the 20th, said on 10 Nov: the 900 of 25 Oct stays where it is. The new day begins more than half a month after the last of the old ones. A day that Kompas found itself moves in the same way, from the next due day on.
   - **After an unmark nothing more is waited for** (E-3): the month that is running counts what is in. What I move to my former J later is my own money.
   - **The first month** is the first one in which something was put in, or the first with its due day on or after the day of the mark, whichever comes first (R-3). A month before J was there never counts.
   - Only what is still left, **above** the agreed amounts, counts on the day it came. What I **take out** comes off on its day.
   - What I take out and put back, the same amount within one period, drops out on both sides, and so does an extra that I take out again. **Never the month's own transfer:** one of the agreed amount while nothing is in for its month yet (M-4). 900 in on 25 Sep and 900 back to me on 28 Sep, for a sofa I paid myself: 900 − 900 + the sofa.
   - A monthly transfer from J to me is income (pocket money), and then never also "taken out".
   - Only transfers between J and accounts of mine **that count**. From or to savings is a move of savings, as today; the pot sees it, Left to spend does not.
   Sara's part is hers, on her phone. None of it is income, a settle-up or a debt.
3. **The pot answers one question: is there enough until we put in again?** What is on it, less the bills until the next transfers and what is kept for yearly bills, against what goes off it per day.
4. **What one of us buys only for themselves from J is theirs (11):** their own spending, once, and the pot shows on both phones that it has to go back, until it is back. Still no debt between us.

One choice, for who lives otherwise: the **Count** switch every account has already. Off (the default for J) is the rule above. On: J is like an account of my own, and Left to spend is for both of us together.

**Household or personal:** Left to spend, Balance, Due with Left after, Can I afford it = **mine**. The pot = **ours**. Money and Budgets = everything the phone can see, J whole: "Groceries € 450" on both phones (Money → Mine leaves J out).

**Where I contradict what I was given**
- *"Me plus partner is what left all accounts, once"* holds only while the pot stays level. Exact: **what counted for me + what counted for Sara − what the pot gained (+ other income straight onto J) = what left all accounts to the outside.** What still has to go back is the pot's, so it counts in what the pot gained (11).
- *The reviewer's "50 / 50 of every payment from J"*: no. We put in 900 and 700, so in the month below half each gives me 1.480 left while my own account keeps 1.380, and Sara 1.030 while hers keeps 1.130. It also cannot show a transfer that is late or less.
- *The Count switch of today is not enough:* off takes only the **balance** out; the account's payments still count in Left to spend. In known-problems-2 and C7 an account that is off even passes for savings (section 7, conflicts).

## 2. (b), the main case: a month

Period 24 Sep – 23 Oct (30 days). My salary 2.600, Sara's 2.100, on own accounts. On 25 Sep I put 900 on J, Sara 700. From J: rent 990 (1 Oct), energy 160 (5 Oct), groceries 450 (15 a day). Mine alone: 50 fixed (28 Sep), 270 other. Sara alone: 40 fixed, 230 other. On J before: 200. No savings.

| | My phone | Sara's phone |
|---|---|---|
| **Left to spend**, 24 Sep | 2.600 − 900 − 50 = **1.650** | 2.100 − 700 − 40 = **1.360** |
| 9 Oct | −135: **1.515**, 101 a day | −115: **1.245**, 83 a day |
| 23 Oct, evening | **1.380** | **1.130** |
| Balance, 9 Oct (100 on it before) | 1.615, own account | 1.345, own account |
| Due, seen on 25 Sep before the transfer (9 and 7,67 spent on the 24th) | Joint account 900 → left after 1.791,00; phone 50 on 28 Sep → 1.571,23 | the same with 700 and 40 |
| **The pot**, 26 Sep | 1.770 on it, 1.150 in bills: **620 left until 25 Oct**, "Enough until 25 Oct" | the same |
| The pot, 9 Oct | **425 left until 25 Oct**; at 15 a day 185 is over then | the same |
| Groceries budget 450, 9 Oct | 225 of 450 | 225 of 450, if she set the same limit |
| Money, All, whole period | In 3.300 (700 of it put in by Sara), Out 1.920, Kept 1.380 | In 3.000, Out 1.870, Kept 1.130 |
| Can I afford a bike of 1.200? 9 Oct | not now: 315 over for 15 days, 21 a day, usual 55 | not now: 45 over |
| Balance between us | even | even |

Check: 1.220 (900 + 320) + 970 (700 + 270) − 0 = 2.190 = 1.600 + 320 + 270.

**What the app shows today, both accounts on both phones, nothing marked:** me 2.100 / 1.740 / 1.380, Sara 1.810 / 1.470 / 1.130: too high by the grocery money still in the pot. The bike of 1.200 gets a **yes**. And once Sara has settled up once, so that her account is known, C8 takes her 700 out as "a payment from Sara": me 1.400 / 1.040 / 680, too low by 700.

### When it goes differently (9 Oct, unless a day is given)

| What happens | My Left to spend | Sara's | The pot, on both phones | Debt |
|---|---|---|---|---|
| As agreed | 1.515 | 1.245 | 425 left, 185 over on 25 Oct | – |
| **Less:** Sara puts in 500 | 1.515 | 1.245: 700 stays counted, she may still send the rest | 225 left; "About € 15 short by 25 Oct"; "Sara € 500 of € 700" | none |
| **Less for good:** she sets the fixed cost to 500 | 1.515 | 1.445 | the same this month. From the next one my phone expects 500 too: what came the last time, when that was less (D-2) | none |
| **Late:** mine comes on 3 Oct | as agreed: it counts from the first day | 1.245 | 26 Sep: 870 on it, 620 left, "€ 900 from you is not in yet". It counts as coming for seven days; on 28 Sep, three days before the rent, the bell: "About € 195 short on 1 Oct" (D-7) | – |
| **Extra:** I add 100 on 5 Oct | **1.415** | 1.245 | 525 left, 285 over; "You € 1.000 of € 900" | none |
| **Private:** I buy shoes of 60 with J's card on 3 Oct and mark them "Only for me" (11) | **1.455** | 1.245 | 365 left, 125 over; "€ 60 to go back from you" | none |
| … and I put the 60 back | 1.455 | 1.245 | as agreed | – |
| … or nobody marks them | 1.515 | 1.245 | 365 left, 125 over | none |
| **Shared cost from my own account:** dinner 100, switch on | 1.465 | 1.195 | as agreed | Sara owes 50, as C8 has it |
| … or I take the 100 back from J instead | 1.515 | 1.245 | 325 left, 85 over | none; leave the switch off |
| **Money over:** a cheap month, groceries 10 a day | – | – | 340 just before the transfers of 25 Oct; it stays for the next period | in nobody's Left to spend |
| … and we each take out 70 | +70 | +70 | 200 | – |
| **Early:** on 22 Oct I put in the 900 for 25 Oct (D-1) | 1.389, unchanged; next period 1.650 | – | "You € 900 of € 900" for the next month | – |
| **In two halves,** 450 on 25 Sep and 450 on 9 Oct | 1.515 | 1.245 | "You € 450 of € 900" until the 9th | – |
| **Back and forth:** 600 is in, I take 100 out and put it back | 1.515, unchanged | 1.245 | as with 600 in | – |
| **From my savings:** I put 1.000 on J for a sofa for us both | 1.515, unchanged | 1.245 | +1.000, then −1.000 | – |

- Too low, never too high: an agreed amount counts until it is changed. Known gaps, all too low: an extra transfer that comes before my monthly one fills the month first, and shows as extra when the monthly one is in; **less than what a month misses, more than seven days early**, counts on its day and again from the payday on: two halves, 800 of 900, or the 450 that is left of 900 when half the month before was open (E-9); a **small first deposit** (10 to try the account) makes its month the first one, so the whole agreed amount counts in it. And a real extra of 900 or more in those ten days moves to the next period: the same sum, once.
- **An agreed amount that goes up** counts from the next due day (Minor 4). **A month skipped:** the 900 stays counted; five days after its days the Inbox asks in its own words, "Nothing was put in this month. Leave it at that?" Yes gives the 900 back in that period, and never ends the cost (Minor 5).
- **Less for good, and not told (M-6):** after two months in a row with less than the agreed amount, the Inbox asks: "You put in € 500. Change the amount?" Else 400 too little stays, silently.
- **A month that is half filled (M-3):** Due and the pot's forecast expect what is **missing**, 450, never the whole 900 again.
- "Sara € 500 of € 700" is a fact, no reproach and no debt. The bell rings only when a **bill** is not covered; a shortage in the daily money is a line.
- **Per day** = the higher of two: the usual (what left J beside the bills, the middle of the last three months of the pot) and, from seven days on, this month so far (D-8). At 25 a day in groceries: 275 on it on 9 Oct, "About € 125 short by 25 Oct". Before there is a usual: only "after the bills". **This month so far leaves out one big purchase:** its largest payment, when that is more than half a usual month (225); a second one counts. Else a sofa of 1.000 for us both would make 86 a day of it, and the pot would be "short" until the 25th although nothing is wrong. In a first month, with nothing usual to go by, it is left out when it is more than half of all that was spent (E-6). What one of us takes out, and what goes to savings, is no pace of this month either; every month, and it is in the usual.
- **Everything runs from the day after the balance's own day,** not from today: bills, transfers and money per day (D-8). Balance of 30 Sep 1.695, today 5 Oct, the rent of the 1st not seen: 1.695 − 990 − 160 − 60 = **485**, not 1.535.
- **A transfer that is expected still counts as coming for seven days** after its day, with the line "not in yet" (D-7). 25 Oct 2026 is a Sunday: on Monday nothing is red.
- **The bell** rings only for a **bill** that is three days away or less and not covered by what is really there. A shortage that the transfer of the same day solves is a line, never the bell (D-7). "Really there" goes by the bank's own day: a transfer is late only when the balance is of a later day than the one on which the bank books it. Nothing is booked in a weekend, on 1 Jan, Good Friday, Easter Monday, 1 May and 25 and 26 Dec (E-5): what is due on Friday 25 Dec 2026 is there on Monday the 28th. Before that the bank has not said anything about it, so it counts. Else who pays the rent on the 26th and puts in on the 25th would hear the bell every month, and so would everybody with a balance of two days old.
- **Yearly bills of J (D-8):** the pot keeps their part back, a twelfth of a yearly and a third of a quarterly one each month (`reserveOf`, as our own set-asides), **from the month of the mark on** or from the cost's own first day when that is later, never from before it (M-2): "€ 300 of it is for yearly bills". A tax of 600 that was set aside for on our own accounts for eight months takes 50 off the pot in the month of the mark, not 400: that money is on our own accounts. What is left and "enough" are without it; the bell is not, for that money is really there. In the month in which the bill itself comes it is a bill, whole, and nothing is kept back for it beside that. Nor once it is paid, a few days before that month (E-8).
- **The pot's month** starts on one day, found in the bank's rows only: the usual day of the largest transfer onto J of each of the last three months, whoever made it (M-1). The same rows give the same day, so "until 25 Oct", the usual per day and "You … of …" are the same on both phones, whatever each of us typed. Who puts in on another day (the 1st) has one due day in each such month too. Before there is a transfer: the day I typed. **When my own transfer is expected goes by the bank's rows too, on both phones** (E-7), and by the day I typed only before there is one.
- **What came early for the next month** (my 900 on 22 Oct for the 25th) is on the account but not in "left for shared costs until 25 Oct". Else that would be 900 higher for three days.
- **What the other puts in, on my phone** (D-2, M-5): the lower sum of the last two months with a transfer, not more than three months back; nothing before there are two. What she typed she knows, and I do not.
- **Whose transfer:** Sara's is the account the monthly transfer comes from; anything else is "Other". A regular income straight onto J is in the forecast too (Minor 10).
- **Short** looks 31 days ahead, day by day, so it also sees next month's rent.
- Without a balance, or with one older than 7 days (C7's own limit), it gives the balance and its day, never "enough".

**Money, each column by itself (D-10).** What I put on J is a line of its own, outside In and Out:

| My phone, the whole period | Mine | Shared | All |
|---|---|---|---|
| In | 2.600 | 700 | 3.300 |
| Put on the joint account | −900 | +900 | – |
| Out | 320 | 1.600 | 1.920 |
| Kept | **1.380** | 0 | 1.380 |

On Sara's: Mine 2.100, −700, 270, **1.130**; Shared 900, +700, 1.600, 0.

## 3. The other ways of living

| Way | Phone | J counts | Left to spend, start / 9 Oct / end | What it means |
|---|---|---|---|---|
| **(a)** both salaries and all costs on J (500 on it before) | both, the same | on | 4.700 − 1.240 = 3.460 / 2.985 (199 a day) / 2.510 | **Household.** Caption "With the joint account". Balance 9 Oct 3.485. Both may see 199 a day: it is for two |
| **(c)** my salary on J, Sara's not; she puts 700 on it | mine | on | 2.600 + 700 − 1.200 = 2.100 / 1.740 / 1.380 | Household pot; Sara's 700 is money in |
| | Sara's | off | 1.360 / 1.245 / 1.130 | Personal, as (b); my salary on J is not her income. A salary comes in on J, so its card shows the balance and the coming bills only, not "left for shared costs" (Minor 6) |
| **(d)** (b), and we move 200 and 150 to joint savings | mine / Sara's | off | 1.450 / 1.315 / 1.180 and 1.210 / 1.095 / 980 | Each saved their own part; the account shows whole, "Joint". Her 150 is no income of mine |
| **(e)** (b), J only on my phone | mine | off | as (b), the pot too: it needs nothing from her phone | |
| | Sara's | – | 1.360 once her 700 is a fixed cost; else **2.060**, when the AI files it as a transfer to a person, which counts nowhere | **Asked by itself (D-6):** when my phone's fingerprint is known, hers compares it with the accounts it paid by transfer in the last 35 days: "Is this your joint account?" Yes makes the fixed cost. Before that file is there: "Mark as fixed cost" |

- (a), Due on 25 Sep: rent of 1 Oct, left after 3.379,01, from the whole balance. The bike of 1.200: yes, 119 a day stays.
- (a) with pocket money on own accounts: J to my own account is an own transfer; J to Sara's is money out, once "Mark as fixed cost" is tapped on it.
- In (a) the two phones agree on what comes from the bank. Savings goals, noted cash, wishes, an order paid later and the payday are each phone's own, and may differ.
- **Default of Count:** off. On only when a salary is **seen on J** and none on an account that is only mine (D-9). Not knowing an income yet is no reason. Cost if wrong: one switch.

## 4. Each kind of payment

| Payment | What it does |
|---|---|
| Me → J | fixed cost "Joint account", of the amount I gave when I marked J (section 6). Left empty: what I put in counts when it comes. After **two** months with a transfer the lower of their sums becomes the agreed amount, "Likely", without the money that goes back for something private: a single 300 is not 300 a month, and 960 with 60 of it for my shoes is 900 (M-5). Known by its two accounts, never by its name or category; it keeps the category "Own transfer", so Money has it in neither In nor Out (D-5, Minor 11). A statement without the other account: the same amount on both accounts within a day. It cannot be shared (D-5). With Count on: an own transfer |
| J → me | taken out; every month: income (pocket money), and only that. Never a settle-up |
| Sara → J | an expected transfer of the pot. With Count on: income |
| Payment from J, whoever's card | the pot. No Shared switch: "Paid from the joint account. Nobody owes anything for this." Below it one choice: for both of us (default), only for me, only for Sara (11) |
| Shared cost from my own account | as C8 has it: her part, the balance, Settle up |
| Money back on J | the pot. For something only for me: the 60 falls away with it (11). For something I paid from my own account: it is as if I put that amount in; take it out and it is even |
| Order paid later | belongs where that **order's** last part was paid from (Minor 7); until a first one, to me. One that I shared, first part 103 from me and the rest from J: she owes me 51,50, her half of the part I paid (Minor 8). On the other phone, which has no order, the debits come off the pot when they come |
| Fixed cost found on J | a bill of the pot, on both phones, each found by itself. Typed by hand: a switch "Paid from the joint account" |
| Yearly bill on J | a bill of the pot in its month; the pot keeps its part back before that (D-8). Not in our own set-asides |
| **A cost that moves to J** | it goes to the pot from the first bill J pays; a live sharing ends with that bill: "Rent is now paid from the joint account." Its payment does not get a split of its own back, and "Share it again?" is not asked. Back to my account: mine again, and the Inbox asks "Share it again, from that bill on?" (Minor 9) |
| Receipt shared at the till, then debited from J | the split ends when the debit comes in |
| Settle-up from or to J | never proposed, recorded or linked by itself. A transfer onto J is no payment to me |
| Shared wish paid from J | counts for the one who ticked "bought" until J's debit is in, then in the pot |

## 5. Two phones, one account

- **Nothing of J is sent,** but for a payment that one of us marked as private (11). Both phones have the same rows from the bank. No split, name, category, fixed cost or balance of J goes into a file, so nothing can count twice.
- **Categories, names and fixed costs need not agree:** the pot's balance and total come from the bank, so another category moves an amount between two rows of a list only. If one phone does not know a cost of J as fixed, its forecast differs until it does. A common list "shop → category" can come later.
- **The same account without its number:** when J is marked, the phone puts a **fingerprint** in its own member record: scrypt of the IBAN with the household's id as salt (N = 2^15, r = 8, p = 1), 16 bytes, worked out once per account and kept. The other phone does the same for its own accounts and compares. Unmarking sends an empty value.
  - **Who learns what:** without the key nothing. Sara nothing new when it is our account; when it is not hers, no phone shows or logs anything. A third member sees that we two have the same one, and could find the number by trying all of one bank's: days on a strong computer, not years. Good enough: everybody who gets a transfer from J has the number.
  - (Enable Banking has an `identification_hash` for this too; not used: imported statements have none, and I do not know whether it is equal for two applications.)
- **An account marked by mistake** on Sara's phone stops her settle-ups from it on mine. So my phone says it in place of the proposal: "Sara marked an account as joint; payments from it are not settled up."
- **I marked it, Sara did not:** one mark is enough to stop a debt. Her phone refuses the Shared switch on J at once, and asks: "Sara has this as a joint account. Is it one here too?" (on hers with my name). Until she answers, her figures are as today. "No" leaves the figures alone and the switch off. The question "Sara shares Rent already" (C8, I-6) gets a third answer: "It is paid from our joint account".
- **J not on my phone, and it pays me something:** before a credit is offered as a settle-up its account is compared with the fingerprint.
- **One stops connecting it:** its rows stop there, the age of the balance shows, after 7 days no "enough". What that person puts in goes on counting from their own account.
- **Sara leaves the household:** nothing changes in the figures of J; it is between us and the bank (what still has to go back: section 11). The mark stays until the switch goes off.
- **The switch goes off (J-14, R-4):** J is an account of my own **from that day on, and what was joint stays joint.** The mark keeps both its days, `joint_since` and `joint_until`; a row of J booked before the second is the pot's for good. So when we part: nobody is asked to share the rent again that J paid, what Sara put in is never offered as a settle-up, and J's old payments get no Shared switch. The first bill that J pays after that day is mine, and then the Inbox asks "Share it again, from that bill on?".
  - **On the day of the mark itself** it was a mistake: both days are empty again, and Count is as it was before (M-12).
  - **Later** the sheet asks one thing: "Was it never a joint account?" No is the default. Yes empties both days, and Count is as it was before.
  - Marked again on the day the switch went off: as if it had never been off. Marked again later: from that day, as the first time.

## 6. What the owner sees and does

**One question, once.** After making or joining a household and its name, when the phone has a current account; else when the first one is added. A sheet with the accounts to tick; a holder's name with "en/of" ticks it beforehand. Beside the ticked account **one amount: "How much do you put on it each month?"** (D-2), filled in with my last transfer to it, day and all; it can be left empty. Without a household nobody is asked; the switch is on the account's page.
**What was shared or settled before the mark (D-4)** is asked in the same sheet, only when there is some: "5 payments from it were shared, and 1 settled up. Nobody owes anything for them. Take them back?" Yes comes first. **Before that, one question (M-7): "Was it a joint account then already?"** With No they stay as they are: an account that was only mine until last month, and got a second holder, has real debts on it. It is asked whenever there is something new to ask about, not once: the debit of a receipt that was shared at the till on 7 Oct can come in weeks after the mark of 9 Oct, with a booking day before it (M-8). What was answered with No is not asked again. Until it is answered they stay in the balance, but no figure of Left to spend or Money is corrected for a row of J: 1.515 on 9 Oct, not 1.565.

| Where | English | Nederlands | العربية |
|---|---|---|---|
| Sheet | Do you have a joint account? | Hebben jullie een gezamenlijke rekening? | هل لديكما حساب مشترك؟ |
| | Choose the account you both pay shared costs from. Nobody owes anything for what is paid from it. | Kies de rekening waarvan jullie samen de gedeelde kosten betalen. Voor wat ervan betaald wordt, is niemand iets schuldig. | اختر الحساب الذي تدفعان منه التكاليف المشتركة. لا أحد مدين بشيء عمّا يُدفع منه. |
| | We don't have one | Die hebben we niet | ليس لدينا حساب مشترك |
| | How much do you put on it each month? | Hoeveel zet je er elke maand op? | كم تضع فيه كل شهر؟ |
| | 5 payments from it were shared, and 1 settled up. Nobody owes anything for them. Take them back? | Er zijn 5 betalingen van gedeeld en 1 is afgerekend. Niemand is daar iets voor schuldig. Terugdraaien? | شورك منه ٥ دفعات وسُوّيت واحدة. لا أحد مدين بشيء عنها. هل تريد التراجع عنها؟ |
| | Take them back | Terugdraaien | تراجع عنها |
| | Was it a joint account then already? | Was het toen al een gezamenlijke rekening? | هل كان الحساب مشتركًا حينها؟ |
| The switch off | Was it never a joint account? | Was het nooit een gezamenlijke rekening? | هل وُسم الحساب كمشترك بالخطأ؟ |
| (e) | Is this your joint account? | Is dit jullie gezamenlijke rekening? | هل هذا حسابكما المشترك؟ |
| Name, switch, label | Joint account | Gezamenlijke rekening | الحساب المشترك |
| Under Count, off | What you put on it counts as a fixed cost. | Wat je erop zet telt als vaste last. | ما تضعه فيه يُحسب تكلفة ثابتة. |
| Under Count, on | Everything on it counts, for both of you. | Alles op deze rekening telt mee, voor jullie samen. | كل ما في هذا الحساب يُحسب، لكما معًا. |
| Left to spend, Count on | With the joint account | Met de gezamenlijke rekening | مع الحساب المشترك |
| Its explanation, Count off | What is paid from the joint account is not in here. | Wat van de gezamenlijke rekening betaald wordt, zit hier niet in. | ما يُدفع من الحساب المشترك ليس محسوبًا هنا. |
| The pot | € 425,00 left for shared costs until 25 Oct | € 425,00 over voor gedeelde kosten tot 25 okt | يبقى ٤٢٥٫٠٠ يورو للتكاليف المشتركة حتى ٢٥ أكتوبر |
| | Enough until 25 Oct | Genoeg tot 25 okt | يكفي حتى ٢٥ أكتوبر |
| | About € 195 short on 1 Oct | Ongeveer € 195 tekort op 1 okt | ينقص نحو ١٩٥ يورو في ١ أكتوبر |
| | You € 900 of € 900 · Sara € 500 of € 700 | Jij € 900 van € 900 · Sara € 500 van € 700 | أنت ٩٠٠ من ٩٠٠ يورو · Sara مبلغ ٥٠٠ من ٧٠٠ يورو |
| | € 700 from Sara is not in yet | € 700 van Sara is er nog niet | مبلغ ٧٠٠ يورو من Sara لم يصل بعد |
| | € 300 of it is for yearly bills | € 300 daarvan is voor jaarlijkse rekeningen | منه ٣٠٠ يورو للفواتير السنوية |
| Money | Put on the joint account | Op de gezamenlijke rekening gezet | أُودع في الحساب المشترك |
| A payment, a fixed cost | Paid from the joint account | Betaald van de gezamenlijke rekening | دُفع من الحساب المشترك |
| | Nobody owes anything for this. | Niemand is hiervoor iets schuldig. | لا أحد مدين بشيء عن هذا. |
| Inbox | Rent is now paid from the joint account | Huur gaat nu van de gezamenlijke rekening | الإيجار يُدفع الآن من الحساب المشترك |
| | Nothing was put in this month. Leave it at that? | Deze maand is er niets op gezet. Zo laten? | لم يُودع شيء هذا الشهر. هل يبقى كذلك؟ |
| | You put in € 500,00. Change the amount? | Je zette er € 500,00 op. Het bedrag aanpassen? | أُودع منك مبلغ ٥٠٠٫٠٠ يورو. هل تريد تغيير المبلغ؟ |
| | Sara marked an account as joint; payments from it are not settled up. | Sara heeft een rekening als gezamenlijk gemarkeerd; betalingen daarvan worden niet afgerekend. | وُسم حساب لدى Sara كحساب مشترك؛ لا تُسوّى الدفعات القادمة منه. |
| What is shared | Kompas only checks whether you both have the same joint account. | Kompas kijkt alleen of jullie dezelfde gezamenlijke rekening hebben. | يتحقق كومباس فقط مما إذا كان لديكما الحساب المشترك نفسه. |

**Places**
- **Today:** one line under Left to spend, "Joint account · enough until 25 Oct", red when short.
- **Plan → Shared:** the pot's card on top; it opens a page with what is on it, what each put in, the coming bills with what is left after each, and its last payments. Not shown with Count on: Left to spend is that figure then.
- **Due** lists what leaves my own accounts, with one row that leads to the bills of J. The Agenda and Coming up have both; J's say "From the joint account".
- **Money:** Shared holds J and what we split; Mine leaves J out but for the line "Put on the joint account" (section 2), and is where a tap on Today's "spent" goes.
- **Plan → Fixed costs:** J's costs stand in a group of their own, outside the total; mine has the 900.
- **Who never marks an account:** every figure stays, to the cent; one question in a household, none without.
- **Marking, and Count, move no closed period's stored summary.** Money's Mine and Shared of an older period do change: J's old rows go from Mine to Shared; All stays.

## 7. What changes in the code

**C8's present code assumes one payer here:** `canSharePayment`, `canShareCost` (any debit is mine); `listSettleCredits`, `receivedPairs`, `paidPairs` (a credit on any account); `NOT_BETWEEN_MEMBERS`, `MEMBERS_INCOME`, `paymentsInPlan` (whatever comes from Sara's account settles up); `share.settle.payer.*` (J's own number confirmed as "Sara's account" before the mark: forgotten then); `SHARED_TX` (J's payments are Mine); `myShare.ts`, `moneyShare.ts` (a correction per split, whatever account its row is on); `sharedCosts.ts` (never asks which account paid; I-4 gives a payment its split back, I-5 asks to share again); a waiting receipt whose debit comes on J; `relinkSharedPurchases`.
**Also to follow:** the alerts of the cost "Joint account" ("did not come through", "Update amount") and "Large expense" on both phones for what the other bought from J; the Assistant's tools (`get_cycle_summary`, `get_upcoming`, `get_commitments`, `query_transactions`, `check_purchase`) and the monthly story: each says whose money a row is. "Reset plan" deletes the cost "Joint account" and not the mark: it is made again at the next sync (Minor 12).

| # | Piece | Where | Size |
|---|---|---|---|
| J-1 | **Built.** `accounts.joint_since` (the day of the mark, not a yes or no: D-4 and a cost that moves need it) and `joint_until` (the day it went off: J-14; the conditions ask whether a row is booked before it), `commitments.on_joint`, `income_sources.on_joint`, `share_members.joint_json`; 0047 on this branch, in one with `counted_on` when it is generated again at the merge. `repos/joint.ts`: mark, default of Count (D-9); `repos/jointRows.ts`: the SQL conditions. Count rewrites no row at all: a transfer to J is known by its accounts (Minor 11), so its name and category stay | schema, repos | S |
| J-2 | **Built**, behind C8's `sharing/debt.ts`. No debts: a reason `joint` in `canShare`, also for the cost that pays J (D-5); J's rows out of every settle-up query and of the "Sara's payment" rules; no correction of a row of J (D-4); what was shared or settled on J counted and taken back (D-4); a cost that moved and a receipt debited from J end their split in `settleStep`. "Take them back" takes every bill that J paid out of a shared cost, also one between two of my own: the window ends at that bill and a new one starts at the next, as "Share it again" does (M-9) | `shareTarget`, `settleRows`, `settleUp`, `sharedCosts`, `split`, `myShare`, `moneyShare` | M |
| J-3 | **Built, without a page.** Two worlds in detection (`engine/jointCost.ts`, `repos/jointPlan.ts`, `repos/jointMain.ts`): rows of J and other rows are looked at apart, so that one firm paid from both accounts, or Sara's 700 on J beside a 50 to me, are two things. The linker keeps them apart and moves a cost when only J pays it. A person's name does not withdraw J's transfers. An income on J never becomes the main income while J is off, so Sara's salary never moves my period or `counted_on`. `on_joint` is written by the detector, the linker, the mark and `saveCommitment`/`saveIncome` | `transactions` (lite readers), `detectRecurring`, `planWrite`, `classifyRecurring` | M |
| J-4 | My own figures without J: `loadCycleInputs(Many)`, `dailySpend`, `savingsMoved(Many)`, orders paid from J, the Buffer's first target; the fixed cost "Joint account" from the sheet's amount and rule 2 in `engine/putIn.ts`, pure, **built**, with the hard months of section 8 as its tests (J-13). The plan proposal reads with J in, because budgets do. Rows the app books itself hang on the first account: they stay in | `engineInputs`, `cycleBatch`, `today`, `liabilities`, `buffer`, `payments` | M |
| J-5 | The pot. **Its engine and its loader are built** (`repos/jointPot.ts`, one statement): `engine/joint.ts`, pure, from the balance's own day, with the late days, the bell's rule and what is kept for yearly bills (D-7, D-8). It counts what each puts in with `putIn.ts`. Not on C7's `MoneyAhead`: that runs from today, knows no late transfer and no money that is kept back. Still to come: the alert, and the amount I typed (J-4) | new; `alerts` | M |
| J-6 | Money: J is Shared; the line "Put on the joint account" (D-10); the rows of a joint savings account count nowhere, here and in Left to spend (her 150 on it would be found as my income) | `scope`, `money` | S |
| J-7 | Prototype, texts in three languages, UI spec; the sheet, the account's switch, the pot's card and page, Today's line, the payment and the cost, the row in Due, the mark in the Agenda | about 12 frames | L |
| J-8 | The fingerprint: written, checked, compared, asked; compared with my own transfers of the last 35 days (D-6); the line about a wrong mark. Only from its own member; an older version drops the field | `members`, `crypto`, `shareable` | M |
| J-9 | The cases of section 8 on two phones, random runs, speed, `webSqlite.test.ts`, emulator; DECISIONS 4 and 12, sharing.md, STATUS | tests, docs | M |
| J-10 | Private payments (section 11): the choice, the record, what went back, the two questions, the figures, the pot's list; tests | new `repos/jointPrivate.ts`, an adapter, `engineInputs`, `moneyShare`, `payments`, the payment's page, the pot's page | M |

In all roughly 2.200 lines without tests, 400 of them J-10 (my estimate). No statement more for a phone without J.

**Conflicts to know now**
- **known-problems-2, `SAVINGS_IBAN`:** an account without a connection that is off passes for savings. J from a statement would make my 900 "Saved". Add "and not joint".
- **C7, `loadAffordFacts`:** the same for every account that is off (`movedCents`), and `looseDebits` reads the rows of all accounts. Both need the condition. Its buffer check takes **half** of a joint savings account: a wrong yes is the worst answer.
- Both merge before J-4. Can I afford it then reads my own money by itself.

**Build order:** J-1, J-2 and the engine of J-5 can start now, beside Tasks 12 to 14. J-3 after J-1. J-4 after C7 and known-problems-2 are in main. J-7 after Task 14 (same screens). J-6, J-8, then J-10 (its tables go into J-1's migration, its frames into J-7's turn), J-9 last. Where it stopped on 26 Dec 2026, and what comes first: `docs/superpowers/handoffs/2026-12-26-joint-account.md`.
**First release:** J-1 to J-10. If something must go, J-8: then both must be told to mark it, one who forgets can make a false debt, and way (e) is 700 too high until somebody taps "Mark as fixed cost": unsafe, the owner must hear that (D-6). It is cheapest now, while no household exists.
**Later:** section 9.

**Tasks 12 to 14 now** (nothing has to wait)
- 12: leave room for one more step after a household is made or joined; do not end the flow in a fixed place.
- 13: `SharedSwitchRow` shows nothing when `canShare` refuses. Let it take the reason, so that `joint` can show two lines instead of the switch, and later the choice of section 11 in the same place. The Inbox line of a sharing that ended gets a reason too.
- 14: Plan → Shared needs a place above the balance, and Today one under the balance line. A payment from Sara must not be called a settle-up in a text that is not a proposal.

## 8. Proof

**Must always hold** (random runs, two phones, two periods, with refunds, extra and late transfers, own shared payments and settle-ups)
1. What counted for me + for Sara − what the pot gained + other income on J = what left all accounts to the outside, once. ("Counted" with what was really put in, over whole months of the pot; savings that were moved to J are "other income" here.)
2. A row of J is on each phone in the pot whole, and in no Left to spend while Count is off, but for the one it was only for (11). A row of J is one booked before the day the switch went off, for ever (J-14).
3. No split, correction or settle-up is ever **made** on a row of J, and one from before the mark corrects no figure. Marking, unmarking and Count never move the balance between us, except by ending a cost's sharing from that day and by "Take them back". Unmarking asks about nothing that J paid.
4. The pot's balance and what went off it are the same on both phones; the forecast too when both know the same bills and amounts.
5. Count on and off again: every figure back to the cent. The stored summary of a closed period never changes; Money's Mine and Shared of one do, once, at the mark.
6. Without a marked account: the same figures from the same number of statements.
7. No record in the outbox carries an amount, name or number of J, but for the payments marked as private; the number never, only the fingerprint.

| Test, and the reviewer's row | Me | Sara | Pot | Between us |
|---|---|---|---|---|
| 1 Groceries 100 from J | 0 | 0 | −100 | 0 |
| 1, 2 Sharing it on one phone, or both | refused | refused | −100 | 0 (was 50) |
| 3, 4, E1, E5: 40 back on J | 0 | 0 | +40 | 0 |
| 5 Order 309 in 3, second part from J, not shared | the parts to come leave my figures | 0 | −103 a part | 0 (was 154,50) |
| 5, shared: first part from me, the rest from J (Minor 8) | −51,50 | −51,50 | −206 | she owes 51,50 |
| 6, E2, R-6: rent 990 from J, found on both | 0 | 0 | −990 | 0 (was 495 / 1.485 / 495) |
| 7, E11: yearly 240 from J in May | 0 set aside | 0 set aside | 20 a month kept back, −240 in May | 0 |
| 8, 18, 19: another division of a J payment | – | – | nothing to divide | 0 |
| 9 Receipt on my phone, debit on J | 0 | 0 | once | 0 |
| 9, shared at the till, debit two days later on J | 0, then 0 | −45, then +45 | −90 | 0 |
| 10, D-2: a split that arrives late | none is made for J | – | once | 0 |
| 11, G-4: she puts 700 on J, and owes me 50 | 0; no proposal, no question about income | −700 | +700 | she still owes 50 |
| Both salaries on J, Count on | 4.700 in, once per phone | the same | – | 0 |
| My salary on J, on Sara's phone, Count off | – | not income, not her payday | +2.600 | 0 |
| 12 Shared wish of 80 paid from J | −80 when I tick it, 0 when the debit is in | 0 | −80 | 0 |
| 14 Sara leaves | no change | no change | no change | as C8 has it |
| 17, N-1, G-1: one phone shares the payment, the other the cost | refused | refused | once | 0 |
| G-2: "Has it ended?" | no question about sharing | – | each phone may ask about the bill itself | 0 |
| G-6: J → me 50, J not on my phone, marked on hers | not offered as Sara's | – | −50 | unchanged |
| Rent shared from my account; J pays from 1 Nov | Oct −495, Nov 0 | Oct −495, Nov 0 | Nov −990 | 495 from Oct, nothing new |
| One firm: 20 from me, 45 from J each month | −20 | 0 | −45 | 0 |
| **D-1** 900 on 22 Oct for 25 Oct | Oct 900, Nov 900, never 1.800 | – | +900 | 0 |
| D-1 600 in, 100 out, 100 back | 900 | – | +600 | 0 |
| D-1 100 out on 20 Oct, back on 26 Oct | Oct +100, Nov −100 | – | 0 | 0 |
| D-1 100 pocket money each month | +100 income, once | – | −100 | 0 |
| **D-2** 450 and 450; agreed 900 | 900 from the first day | – | +900 | 0 |
| D-2 first deposit 2.000, agreed typed as 900 | 2.000 in that month, 900 after | – | +2.000 | 0 |
| D-2 Sara puts in 500, twice | 0 | 700 until she changes it | second month: "Sara € 500 of € 500" on my phone | 0 |
| **D-3** 1.000 savings → J, and J → savings | 0 | 0 | +1.000, −1.000 | 0 |
| **D-4** groceries 100 from J shared 3 Oct, J marked 9 Oct | 1.515 | 1.245 | – | 50 until "Take them back", then 0 |
| D-4 a settle-up of 700 recorded on her transfer to J | – | – | – | "Take them back": what she owed is there again |
| **D-5** the switch on the cost "Joint account" | refused | refused | – | 0 |
| D-5 marked here, the other has not answered | – | her switch on J refused | – | 0 |
| **D-7** both transfers booked on Monday 26 Oct | – | – | Sunday and Monday: "Enough", "not in yet"; no bell | – |
| D-7 balance of 24 Oct, read on 27 Oct | – | – | the same | – |
| D-7 Sara puts in on the day of the rent | – | – | a line at most, no bell | – |
| **D-8** balance of 30 Sep, today 5 Oct | – | – | 485 left | – |
| D-8 groceries at 25 a day | – | – | 275, "About € 125 short by 25 Oct" | – |
| D-8 yearly 1.200 on J, ten months to go | – | – | 100 a month kept back | – |
| **D-9** J marked, no income known yet | Count off: 1.650 | – | – | – |
| **D-10** Money: Mine, Shared, All | Kept 1.380, 0, 1.380 | 1.130, 0, 1.130 | – | – |
| **D-6** (e), her 700 to J's number | – | asked; Yes: 1.360 | – | 0 |
| Two paydays, the 24th and the 1st | each its own period | | the pot's month is one | 0 |
| Three members, J of two of them | – | – | Cas sees and is asked nothing | 0 |
| Reset plan, Reset transactions, restore, leaving, with J marked | the mark and the cost are there again; the household's things are gone | | – | 0 |
| **R-3** J marked on 9 Oct, nothing was ever put in, 900 agreed for the 25th | 2.415 before and after | – | nothing expected before 25 Oct | 0 |
| R-3 … and 900 was in on 25 Sep | 1.740, then 1.515 | – | "You € 900 of € 900" | 0 |
| **R-4** J marked on 1 Oct, pays the rent of 990 on 1 Nov and 1 Dec, my shared cost ended with it; unmarked on 9 Dec | asked nothing; no Shared switch on J's old payments | her 700 of 25 Nov is not offered as a settle-up | was J's, stays J's | 0 (was 990) |
| R-4 … J, now mine, pays the rent of 1 Jan | "Share it again, from that bill on?" | – | – | from 1 Jan, 495 |
| R-4 marked and unmarked on one day, or "It was never one" | as before the mark, Count too | – | – | as before |
| **M-2** tax of 600 set aside for since February, J marked on 9 Oct | – | – | 50 kept back, 375 left | – |
| **M-3** 450 of 900 is in | Due: 450 | – | expects 450 | – |
| **M-8** receipt of 90 shared at the till on 7 Oct, J marked on the 9th, the debit of the 8th comes in on the 12th | asked again | – | −90 | 45 until "Take them back", then 0 |
| **M-9** J paid October's rent, my account November's, then J is marked: "Take them back" | – | – | October's is J's | 495 (was 990) |
| **M-10** a shared cost typed by hand, set to "Paid from the joint account" | its sharing ends that day | – | a bill of the pot | nothing new |
| **M-11** my salary typed by hand, my bank not linked, hers comes in on J | Count off | – | – | – |
| Section 2, "When it goes differently" | each row is a test, on both phones | | | |
| Section 3, (a), (c), (d), (e) | each row is a test, at three moments | | | |

**The hard months: what counts for me from J, per period** (`engine/putIn.ts`; J-13). Payday 24, agreed 900, due on the 25th, unless it says otherwise. Oct = 24 Sep to 23 Oct, Nov = 24 Oct to 23 Nov, Dec = 24 Nov to 23 Dec.

| Month | Oct | Nov | Dec |
|---|---|---|---|
| On the day, or on Monday 26 Oct | 900 | 900 | 900 |
| 22 Oct for the 25th (D-1) | 900 | 900 | 900 |
| Due on the 1st, put in with the salary on the 24th, 8 days early (R-1; was 900, 1.800, 900) | 900 | 900 | 900 |
| For 25 Oct on 12 Nov | 900 | 900 | 900 |
| For 25 Oct on 19 Nov, 25 Nov as always (R-1; was 900, 900, 1.800) | 900 | 900 | 900 |
| 450 and 450, the second on 9 Oct (D-2) | 900 | 900 | 900 |
| 450 and 450, the second on the 20th of the next month: "You € 450 of € 900" for the first one | 900 | 900 | 900 |
| 700 on 25 Oct, the other 200 on 19 Nov, 25 Nov as always | 900 | 900 | 900 |
| 800 on 25 Sep, 900 on 25 Oct, 500 extra on 5 Nov: 100 of it closes September (E-1) | 900 | 1.300 | 900 |
| Salary ten days early; 950 on 15 Dec for the 25th (E-1; was 900, 900, 1.850, and Jan 900) | 900 | 900 | 950, and Jan 900 |
| From the 25th to the 20th, said on 10 Nov (E-2) | 900 | 1.800: 25 Oct and 20 Nov | 900 |
| From the 20th to the 25th, said on 10 Nov | 900 | 0: nothing leaves my account in it | 900 |
| Unmarked on 9 Dec, nothing was in for 25 Nov (E-3; was 900) | 900 | 900 | 0 |
| Payday 30, due on the 29th, 30 Jan to 29 Mar (E-4; was 0, 1.800) | 900 | 900 | 900 |
| Sara puts in nothing, and typed nothing | 0 | 0 | 0 |
| Sara agreed 700 and puts in nothing | 700 | 700 | 700 |
| Salary ten days early, on 14 Dec; put in on the 15th for the 25th (R-1; was 900, 900, 1.800, and Jan 900) | 900 | 900 | 900, and Jan 900 |
| Salary of Saturday 24 Oct on the 23rd, due day the 23rd (R-2; was 0, 1.800, 900) | 900 | 900 | 900 |
| Marked on 9 Oct, 900 was in | 900 | 900 | 900 |
| Marked on 9 Oct, nothing in yet (R-3; was 900, 900, 900) | 0 | 900 | 900 |
| 600 is in; 100 out and 100 back in one week | 900 | 900 | 900 |
| 100 out on 20 Oct, back on 26 Oct | 800 | 1.000 | 900 |
| 900 in on 25 Sep, 900 back to me on 28 Sep for a sofa I paid (M-4) | 0, beside the sofa | 900 | 900 |
| First deposit of 2.000, agreed 900 | 2.000 | 900 | 900 |
| Shoes of 60 on 3 Oct only for me, 960 on 25 Oct | 960 | 900 | 900 |
| … or 900 on the 25th and 60 on 2 Nov | 960 | 900 | 900 |
| … or 960 on 22 Oct: 60 above and 60 back, both on the 22nd | 960 | 900 | 900 |
| … or 930 on 25 Oct: 30 stays open | 960 | 900 | 900 |
| … marked only on 2 Nov, back on 25 Oct | 900 | 960 | 900 |
| … marked only on 2 Nov, back on 7 Oct | 960 | 900 | 900 |

The last but one is 60 in **Nov**, not in Oct: section 11, rule 1 counts what is marked after its period closed on the day it is marked. The sum is the same.

**What the reviewer had as "to be designed" or "half each":** half each becomes "in the pot" (withdrawn by the reviewer); "J as a payer of its own" is what the pot is; Sara leaving: section 5.

## 9. Decided by me, and what waits

| Decision | Cost if wrong |
|---|---|
| (b) by default; Count for the rest | one switch |
| The agreed amount is asked, and counts also when less was put in | one line: count what was put in; then Left to spend rises when somebody is late |
| No debt when one puts in less, only "€ 500 of € 700" | a balance of its own for the pot |
| Budgets and Money hold J whole, also with Count off | one condition; groceries would then be in no budget |
| Money put in by Sara is In, in Money | one condition; else Kept is 700 too low |
| One switch for all joint current accounts together | a choice per account |
| A payment from J is never split, also not with a third member | a feature: J as payer in a record |

**Later, in this order:** "From the joint account" in Can I afford it (until then the pot's page says what is free); J pays back exactly what I shared: ask to switch Shared off; the same categories on both phones; the bank's own word for a co-holder (`psu_status`) to tick the question.
**Known and accepted:** an order paid later that is not on Sara's phone shows in the pot only when it is debited; cash noted from J's money counts for the one who noted it; J to Sara's own account may count nowhere until marked (Count on), as any payment filed as a transfer to a person today.

## 10. The question to the owner, answered

**"One of you buys something only for themselves from the joint account, say shoes of € 60. Should Kompas (1) say nothing, and you put it back if you want, or (2) keep on both phones that € 60 has to go back on it?"**
**Decided, 25 Dec 2026: (2).** Section 11, piece J-10.

**The owner hears, no question:** the account's number is never sent, only a fingerprint; with J counted, both phones show the same money and both can spend it; what one puts in less is shown, not owed.

**Not checked:** nothing was run. Whether the bank gives "en/of" in the holder's name; the time scrypt takes on a phone; that two people can each connect the same account at the same time (I expect so, each with their own consent).

## 11. Only for me: a private payment from the joint account (J-10)

### The rule
1. **What is only for me is my own spending, once:** off my Left to spend when I mark it, on the payment's own day; when that period is closed, on the day I mark it (C8's D-2).
2. **The pot shows on both phones what has to go back, and from whom,** until it is back. "Enough until" never counts on it: like a late transfer, it is in the pot when it is there.
3. **What I put back is not "putting in".** So: *counts for me = the agreed amounts + what came above them − what I took out + only for me − what went back.* That one sum (rule 2 with two terms more) keeps 60 beside the 900, or 960 in one go, from counting twice.

### How it is said
- On a payment from J: **For both of us** (default) / **Only for me** / **Only for Sara**. Under it an amount, filled with the whole payment, for "€ 30 of these groceries".
- On each payment that left J: a card payment, cash from the machine, one debit of a fixed cost or of an order paid later. **Cash from J that is only for me counts as a withdrawal of my own (J-15, R-5):** in Left to spend the cash I note takes the place of what I drew, so 50 from the machine and the 50 of coffee and haircut that I note afterwards are 50, never 100. Not on a transfer to one of us: that is taking out. "Every month only for me" on a fixed cost comes later.
- **I may mark a payment for Sara.** It holds at once, without a confirm step, as a cost that I share does. She gets a line in her Inbox: "Sam: € 60 at Shoe shop was only for you", with "For both of us".
- **The one it is for has the last word.** Has Sara chosen for a payment herself, then my phone no longer offers "Only for Sara" there, and I get a line. What I marked for myself Sara sees on the payment and in the pot, and cannot change. Cost if wrong: one condition; the other way is to ask her first, and then nothing shows until her file is back.

### The figures (9 Oct in the month of section 2; I buy the shoes on 3 Oct)

| What happens | My Left to spend | On the pot | To go back |
|---|---|---|---|
| Nobody marks them | 1.515 | 365 | – |
| I mark them "Only for me" | **1.455** | 365 | 60 from me |
| I put 60 on J on 7 Oct | 1.455 | 425 | – |
| I put 40 on it | 1.455 | 405 | 20 from me |
| I put 100 on it: 60 is back, 40 is extra | 1.415 | 465 | – |
| I had put 60 on it on 5 Oct, and mark on 7 Oct | 1.455 before and after | 425 | – |
| I had put 100 on it, and mark: "Was € 60 of it for this?" Yes | 1.415 before and after | 465 | – |
| … No | 1.355 | 465 | 60 from me |
| I gave it in cash and tap "It is back" | 1.455 | 365 | – |
| I choose "For both of us" after all | 1.515, from that day | 365 | – |
| The shop pays the 60 back on J, before I did | 1.515 | 425 | – |
| … after I did: my 60 is an extra transfer now | 1.455 | 485 | –; "You € 960 of € 900" |
| … and I take the 60 out again | 1.515 | 425 | – |
| The shop pays it back on my own account | 1.515 | 365 | 60 from me, as before |
| Only 30 of a grocery payment was for me | 1.485 | 425 | 30 from me |
| Only for Sara, marked by either of us | 1.515; hers **1.185** | 365 | 60 from Sara |

**Over the end of a period**

| | Period to 23 Oct | The next one, at its start | The pot |
|---|---|---|---|
| Marked in October, 960 in one go on 25 Oct | 1.320 | 1.650, as always | 1.785 after both transfers: as if there had been no shoes |
| Marked, never put back | 1.320 | 1.650 | 60 less; the line stays. Nothing counts again, no bell |
| Marked only on 2 Nov | 1.380 | 1.590 | the line from 2 Nov |
| Put back in October, marked on 2 Nov | 1.320 | 1.650 | nothing to go back |

- **Due and Can I afford it:** what I still have to put back comes off from the start, as what I owe Sara does (Task 2c). My account has 60 more on it than is mine.
- **Money and Budgets:** on my phone the shoes go from Shared to Mine; on Sara's they count nowhere, and the 60 that comes back is no In there. My line "Put on the joint account" is without the 60. Me: Out 1.980, Kept 1.320. Sara: 1.870 and 1.130, as without the shoes.
- **Usual per day** of the pot leaves private payments out.
- Check of section 8, rule 1: (900 + 320 + 60) + 970 − 0 = 2.250 = 2.190 + 60. Before it is back the pot has 60 less and 60 to come: also 0.

### How it is found again
**By itself**, with a line in the Inbox, "€ 60 is back on the joint account", and "Not this one" on it:
1. a transfer of mine onto J, since the payment, of exactly what is open: one payment or all together, also before my monthly amount is in;
2. what comes above the agreed amount of its month (rule 2): first what has to go back, the oldest first. 960 closes 60, 930 closes 30. What is back stays back, also when I later make 960 the agreed amount: only a tap takes a back away (P-4);
3. money back on J from the same shop, of exactly the amount: the private payment falls away with it.

**It asks**, once, Yes / No, in two cases only:
1. I mark a payment after I put in extra, and the extra is another amount: "You put in € 100 extra on 5 Oct. Was € 60 of it for this?" (exactly 60: by itself);
2. money comes back from that shop in another amount, or two payments there fit: "€ 20 came back from Shoe shop. Was it for this?"

**By hand:** "It is back", on the payment and on the pot's page, by either of us; the other sees a line and can open it again. That is for cash and for anything the bank does not show. No reminder and no date: the line on the pot's page, and "€ 60 to go back" under the row "Joint account" in Due.
The question "Update amount?" of a fixed cost stays away when 960 is 900 and 60 that goes back, and so does "Change the amount?" (M-6).

### Between the phones: the record `jointPrivate`, step by step (reviewed: `review-joint-3.md`, P-1 to P-12)

In one sentence: **each of us says for a payment whom it was for, in a record of their own that nobody else ever changes; each phone works the same outcome out of those records; and one phone, that of the one who puts back, says what is back.** Nothing is ever written because a record came in, only because of a tap or a bank row. So two phones cannot keep answering each other.

**1. What a record holds.** One new type on the list of what may leave the phone (`shareable.ts`), in two kinds.

| | A **word**: "this payment was for …" | A **back**: "this much of it is back" |
|---|---|---|
| Written | by a tap on the payment | by a row of the bank, or by the tap "It is back" |
| Fixed | `day`, `amountCents` and `n` of the payment (the n-th of that amount on that day; `n` and `of` are counted per account, not over all my joint accounts: P-11) | `about` (the id of a word on that payment), `way` (`transfer`, `shop`, `hand`), `day`, `amountCents`, `n` |
| May change, by its author only | `forId` (a member, or empty: for both of us), `partCents`, `of` (how many of that amount that phone saw on that day), `about` (the id of the word that it answers), `label`, `categoryKey` | nothing. It can only be taken away |
| Its id | hash of the household's id, "word", **author**, day, amount, n | hash of the household's id, "back", **author**, about, way, day, amount, n |

- **Never in it:** the account's number, its fingerprint, the bank's reference, the id of a row, the app's own key of a bank row (`dedupe_hash`: a plain hash with the IBAN in it, so who knows the payment could search the number out), and the day it counts on this phone. The id tells nothing that the record does not say itself.
- `label` goes by C8's P-7: "Payment" for a person and for whatever may hold a number.
- Because the author is in the id, a phone can check that a record is by who it says, and two of us can never write the same record.
- A word is never deleted. "For both of us" is a word with an empty `forId`. So nobody has to know whether a word is gone or has not come yet.

**2. Who can take it (older versions; P-5).** Every phone puts a field `joint` in its own member record, **at the first start of the version, also when it is empty**: the fingerprints of its joint accounts, and **a small number of its own, "knows format 1", in place of "the fingerprint is there"**: the next format needs it anyway (`share_members.joint_json`). `snapshotRecords` carries the field, for a member **only when it has a clock of its own**: else another phone's file would write it for her with a stand-in clock, and I would choose "Only for Sara" for a phone that never hears of it. "Only for Sara" is on my phone only when hers says that it knows the format; before that, one line: "Sara's Kompas has to be updated, and send a file first." "Only for me" always works, and is sent all the same (step 9). Until a file with my word went out, my line says "Not sent yet".

**3. I choose.** In one go, on my phone:
1. my word for this payment is written, or changed when I had one. When a word of Sara's stands on this payment, mine names it in `about`;
2. my own figures follow (step 7);
3. the changed fields go to the outbox. A change of mind before a file was made replaces what waited: one word goes out, not three.

Nothing is sent by itself. It goes with the next file, as everything.

**4. Sara's phone opens the file.** Each record is checked by itself; one that fails is left out, the rest of the file goes on, and it comes again with the next file:
- its author is the writer of every field in it, and its id is right for that author;
- the day is a day; the amount above zero; the part between 1 cent and the amount; `forId` empty or a member. A member that is not known yet: the record waits for the roster, as a split does;
- a word that is there already keeps its day, amount and n.

It is stored, and nothing else happens yet. **After the whole file** comes her step (`settleStep`, after the linker, under the lock), in this order: a) which words are about one payment, b) who has the last word, c) which bank row it is, d) what is back, e) the figures, f) the lines in the Inbox. So the order of the records in a file, and of the files, makes no difference.

**5. Which words are about one payment.** Worked out of the records alone, never of this phone's rows, so every phone finds the same:
1. a word that names another one in `about`;
2. without `about`, two words with the same day and amount are one payment only when **both** have `of` = 1 (P-1), and only between members whose member record has the **same fingerprint** (P-2): Cas can have a joint account with somebody else;
3. in all other cases they are two, with two lines, and "For both of us" on a line takes one away. That is at worst 60 too low, in sight and one tap to mend.

`n` follows the order of the rows, which can differ per phone. Where `of` > 1, a word is bound to the row with the same shop, not to the n-th.

**6. Who has the last word.** For one payment, over all its words:
- X is meant when X says so, or when somebody else says X **and X has said nothing**. Whoever has a word of their own that is not "me" is out.
- Nobody is meant: for both of us. When each of us has said that it was the other's, **both Inboxes get a line**: "You each said that € 60 at Shoe shop was the other's. It is for both of you now", with the choice under it. No asking between the phones.
- More than one: **when each says "me" and the parts together fit in the amount, both hold** (P-7): of groceries of 100, 20 only for me and 30 only for Sara. Else the one with the latest word: the clock of `forId`, not of any other field, else changing the category wins (P-10); ties by member id, as everywhere.
- The part is that of X's own word, else that of who said X, the latest.

| I say | Sara says | Outcome, on both phones |
|---|---|---|
| me | – | me |
| Sara | – | Sara. She gets a line, with "For both of us" |
| Sara | both of us | both of us. My phone offers "Only for Sara" no more, and I get a line |
| Sara, again | both of us | the same, no line |
| me | me (Sam) | me, once |
| me | herself | the latest of the two; the other gets a line |
| me, 20 of 100 | herself, 30 of 100 | both: 20 for me, 30 for her |
| Sara | me (Sam) | both of us: each has said that it was not theirs. A line for both |
| both of us, after "me" | – | both of us |
| both of us | me (Sam) | both of us |
| me, 30 of it | me (Sam), all 60 | me, 30 |

**7. What it does to the figures: by the difference.** Each phone keeps, for itself only, a list of entries per payment: so much, counted on that day. After a step it compares what should count for its owner with what the entries add up to, and writes the difference as one entry: on the payment's own day while that period is open and it is the first, else today. So a record that comes twice adds nothing; one that comes late counts on the day it came (C8's D-2); a change of mind takes back exactly what was counted; and a closed period stays as this phone saw it. These entries are the one source of what counts for something private: `putIn` takes them, and works out none of its own (P-4).

**8. What is back.**
- **Who writes it:** the phone of the one whose money goes back, because it knows the agreed amount (rule 2). When that phone does not have J (its `joint` is empty or another one), the phone of the other one, who sees the transfer come in. Then that debit of hers, of that amount, from four days before to a day after, counts nowhere on her phone, as with a settle-up; 760 in one go counts as her fixed cost of 700. The debit has to have gone to an account with J's fingerprint: by day and amount alone it can be her settle-up of 60 to me (P-9).
- **Which word it names:** the one that says X, X's own first. A back whose word is not there yet is kept and does nothing until it is.
- **A back by transfer or by hand holds only while the word that it names says the same person as the outcome** (P-3). I say "me", my 60 is back, then Sara says "herself": her 60 is open, and my transfer is an extra of mine, as step 9 has it for "both of us". What the shop paid back always holds.
- **`putIn` proposes, the backs are what counts** (P-4). It finds pairs of a transfer and a payment; my phone writes a back for each. It is given the pairs that hold and those that were refused ("Not this one"), so that the line and my figure never say two things.
- **What is open** = the part, less what came back by transfer and from the shop, less what was said by hand; never below zero, whatever stands on it. Backs of two authors of the same way and amount, from four days before to one day after, are one (P-6): my bank books my 60 on Friday, J shows it on Monday. Only between members with the same fingerprint (P-2).
- **By hand goes last:** "It is back" closes only what the other two leave open. When Sara taps it because she saw my 60 come in before my phone did, my transfer closes it after all and does not count as an extra. Only for a transfer within seven days of the tap: after that it is another one.
- **What each does to the figures:** a transfer: it is no extra of mine (rule 2). The shop: that much falls away for the one it was for. By hand: nothing, the money went another way.
- **"Not this one"** and "Open again": the back gets a tombstone. This is the one thing that another member may do to a record that is not theirs, and only take away, never change; and only the author or a member with the same J may do it. "Open again" takes away every back by hand on that payment, so two taps on two phones do not leave one behind. The ids are worked out, so the tombstone is remembered: a phone asks for it before it writes a back, and never writes that same one again. **`n` counts those that were taken away too,** else a second "It is back" on the same day would do nothing.
- **Only a tap takes a back away** (P-4), never another agreed amount: that tombstone is not to be told from "Not this one".

**9. When something does not go in order**

| Case | What happens |
|---|---|
| **Late:** her bank row comes first, my word a week after | the payment was in the pot and nowhere else; from the word on also in "to go back". Only her copy of the line was late |
| … or it is for her, and her period is closed | −60 on the day it came in, as step 7 |
| **My word first,** her bank row later, or never (e) | the record is enough for her figures and for the line. The row is found by day, amount and shop when it comes, a day's difference allowed when one row fits; it then shows the choice. Nothing counts again |
| **Double:** the same file twice, or the same record in two files | dropped by the file's number, else by the field's clock: nothing changes |
| **Double:** we both marked it before a file went | step 5 makes it one payment, step 6 one outcome: 60, not 120 |
| **Double:** both phones saw my 60 come in | one back (step 8), also when the two banks show another day |
| **Never:** I do not send, or she does not open | "me" is right on my phone, and hers misses a line. "Only for Sara" is in nobody's figures until the file goes: my line says "Not sent yet" |
| **A bank row changes its day or amount** after a word stands on it | the word stays, and the choice on the new row asks again (P-12) |
| **A back before its word** | waits, does nothing |
| **Only a changed field came,** the word itself was never taken | refused; the next file has it whole |
| **I changed my mind** after she has it | my word changes; hers follows with the next file, by the difference |
| **She says "both of us", and at the same time my 60 goes back** | both arrive: nothing was private, so my 60 is an extra. For me 60 less, as before: once for the shoes, now for the extra |
| **A clock that is wrong:** more than a day ahead | dropped, as every record; less than a day: "the latest" can then be the wrong one of two, and either of us can say it again |
| **An older version** (no J-10) gets the record | it leaves out every record of a type it does not know, without a message, and notes the file as read. Its figures and lines are as without section 11: no debt, nothing wrong, one line missing. **After the update the next file brings all of it,** because a share file holds the whole shared state. With Drive, OneDrive or the exchange over Wi-Fi, which are all off, it would come with the monthly snapshot or not at all: before those go on, a phone has to read everything again once after an update |
| **A newer version** sends a field or a kind that is not known here | an unknown field falls away; a record of an unknown `kind` or `way` is left out by itself, and comes again |
| **A third member,** who does not have J | the record is in the household's files, so his phone gets it and could read it. It shows nothing and counts nothing, unless it says that the payment was for him. Not hidden from somebody who opens the file with the key |
| **"Reset transactions", "Reset banks"** | words and backs hold day and amount themselves, and are bound to the rows again |

**10. The end.** *Sara leaves:* my own private payments stay my spending, and their line stays on my pot. What she still has to put back stays on the phone that stays, and closes there as before; it is gone on hers. The dialog of leaving names it: "€ 60 still has to go back to the joint account"; so does the switch when J is unmarked. *Joining again* is a new household with new ids: only my own "me" words are written again (P-8). What was for her stays on my phone as it was: a word that names a Sara with a new id would count a second time on her phone. So when a household is left, `clearHousehold` empties the sharing tables and **not** the three of this section: my words, the backs on them and my entries stay; words of others and what they wrote go, but for what was for me. *No household, J on my phone only:* "Only for me" works the same, nothing is sent and "Only for Sara" is not there.

**What must always hold** (random runs: two and three phones, every order of files, each file up to three times, rows that come before, after or never):
1. phones that have the same records show the same outcome and the same amount to go back;
2. no record is written because one came in; after one file each way with no tap and no bank row between, both outboxes stay empty;
3. 0 ≤ open ≤ part, and the parts together are never more than the payment (P-7);
4. the entries of a payment add up to what counts for this phone's owner now;
5. the outbox has no IBAN, reference or `dedupe_hash`, and a fingerprint only in a member's own record;
6. no debt arises, in any order: `share_splits` and `share_settlements` are not touched;
7. no payment leaves both phones' figures: each part counts on the phone of the one it is for, and money that was put back is a back or an extra, never nothing.

### No debt between us
**The balance on Plan → Shared does not move.** The 60 goes to the pot, not to Sara. As a debt to her it would be wrong twice: she would get 60 where at most half is hers, and my 60 on J would never close it. The two lines stand beside each other and are never set off: Sara owes me 50 for a dinner, and I have 60 to put back.
**One case in which it would become a debt:** the pot ends (the account is closed, or we part) with 60 open. Then a part of it is hers, 30 when we divide in half. Kompas cannot know how we divide, so it names the 60 when leaving and makes no debt of it. Cost if wrong: one entry in the balance at that moment.

### With Count on, way (a)
**The choice is not there.** All money is one pot, for both; nothing comes from outside it that could go back, and the shoes are in Left to spend already. A choice made before rests, so switching Count on and off changes nothing for good.
In (c), my Count on and Sara's off, she can say "Only for me" on her phone. On mine the payment counts until her 60 is on J, and that comes off as money back: no income.

### Words

| Where | English | Nederlands | العربية |
|---|---|---|---|
| The choice | For both of us | Voor ons samen | لنا معًا |
| | Only for me | Alleen voor mij | لي فقط |
| | Only for Sara | Alleen voor Sara | لـ Sara فقط |
| Under it | Counts in your Left to spend. € 60,00 goes back to the joint account. | Telt in jouw Vrij te besteden. € 60,00 gaat terug naar de gezamenlijke rekening. | يُحسب من المتاح للإنفاق لديك، ويُعاد مبلغ ٦٠٫٠٠ يورو إلى الحساب المشترك. |
| The pot, Due | € 60,00 to go back from you | Jij zet nog € 60,00 terug | مبلغ ٦٠٫٠٠ يورو بانتظار الإعادة منك |
| | € 60,00 to go back from Sara | Sara zet nog € 60,00 terug | مبلغ ٦٠٫٠٠ يورو بانتظار الإعادة من Sara |
| Button | It is back | Het is terug | تمت الإعادة |
| Inbox | € 60,00 is back on the joint account | € 60,00 staat weer op de gezamenlijke rekening | أُعيد مبلغ ٦٠٫٠٠ يورو إلى الحساب المشترك |
| | Sam: € 60,00 at Shoe shop was only for you | Sam: € 60,00 bij Shoe shop was alleen voor jou | Sam: مبلغ ٦٠٫٠٠ يورو لدى Shoe shop كان لك فقط |
| | Sara: € 60,00 at Shoe shop was for both of you | Sara: € 60,00 bij Shoe shop was voor jullie samen | Sara: مبلغ ٦٠٫٠٠ يورو لدى Shoe shop كان لكما معًا |
| | You each said that € 60,00 at Shoe shop was the other's. It is for both of you now. | Jullie zeiden allebei dat € 60,00 bij Shoe shop voor de ander was. Het is nu voor jullie samen. | قال كل منكما إن مبلغ ٦٠٫٠٠ يورو لدى Shoe shop كان للآخر. وهو الآن لكما معًا. |
| Under "Only for Sara" | Sara's Kompas has to be updated, and send a file first. | Sara moet eerst Kompas bijwerken en een bestand sturen. | يجب أولًا تحديث كومباس لدى Sara وإرسال ملف منه. |
| On my line | Not sent yet | Nog niet verstuurd | لم يُرسل بعد |
| Questions | You put in € 100,00 extra on 5 Oct. Was € 60,00 of it for this? | Je zette op 5 okt € 100,00 extra op de rekening. Was € 60,00 daarvan hiervoor? | أُودع منك مبلغ ١٠٠٫٠٠ يورو إضافي في ٥ أكتوبر. هل كان ٦٠٫٠٠ يورو منه لهذا؟ |
| | € 20,00 came back from Shoe shop. Was it for this? | € 20,00 terug van Shoe shop. Was dat hiervoor? | عاد مبلغ ٢٠٫٠٠ يورو من Shoe shop. هل كان لهذا؟ |
| Leaving | € 60,00 still has to go back to the joint account. | Er moet nog € 60,00 terug naar de gezamenlijke rekening. | ما زال مبلغ ٦٠٫٠٠ يورو بانتظار الإعادة إلى الحساب المشترك. |

"Not this one", Yes and No exist.

### Tests, beside every row of the two tables above

| Test | Me | Sara | Pot | To go back, on both | Between us |
|---|---|---|---|---|---|
| Marked, her phone has the file and not the row; then the row comes | −60 | 0, 0 | −60, once | 60 from me | 0 |
| Only for Sara, she never has J (e) | 0 | −60 | −60 | 60 from Sara | 0 |
| … she puts in 760 in one go; my phone sees it, my file goes to her | 0 | −60, and 700 | +760 | – | 0 |
| We both mark it before a file goes: I "me", she "Sam" | −60 | 0 | −60 | 60, not 120 | 0 |
| We each say "only for me" | 0 | −60 (hers is later) | −60 | 60 from Sara | 0 |
| I say "Sara", she says "both of us"; I try again | 0 | −60, +60 | −60 | – | 0 |
| Two shoes of 60 on one day, one marked | −60 | 0 | −120 | 60 from me | 0 |
| 960 on 25 Oct, then "Not this one" | −60 more | 0 | +960 | 60 from me | 0 |
| Shoes marked, and a dinner of 100 shared from my own account | −60, −50 | −50 | −60 | 60 from me | she owes 50 |
| Nothing marked; I put 60 extra on J while I owe Sara 60 for something else | −60, extra put in | 0 | +60 | – | I still owe 60 |
| Count on and off, J unmarked and marked again | the same | the same | the same | the same | 0 |
| "Reset transactions", then import again | the same | the same | the same | the same | 0 |
| Sara leaves with 40 open | 0 | her spending stays | – | on my phone 40 from Sara | as C8 has it |
| Cash of 50 from J's machine, only for me; then coffee 20 and haircut 30 noted | −50, not −100 | 0 | −50 | 50 from me | 0 |
| Two shoes of 60, I "me" on one, she "Sam" on the other (P-1) | −120 | 0 | −120 | 120 from me | 0 |
| The same shoes, and she saw only one of the two so far (P-1) | −120 | 0 | −120 | 120 from me | 0 |
| Cas has another J, the same day and amount (P-2) | −60 | 0 | −60 | 60 from me; Cas −60 on his own | 0 |
| I "me", 60 back, then she "me" (P-3) | −60, as an extra | −60 | 0 | 60 from Sara | 0 |
| 960, "Not this one" on Sara's phone (P-4) | −60 and −60 | 0 | +900 | 60 from me | 0 |
| Agreed 900, 960, 900 again (P-4) | −60 | 0 | 0 | – | 0 |
| Sara's member field only in Cas's file, without a clock (P-5) | "Only for Sara" is not there | – | – | – | 0 |
| Friday on mine, Monday on hers, two payments of 60 (P-6) | −120 | 0 | −60 | 60 from me | 0 |
| 20 for me and 30 for her of 100 (P-7) | −20 | −30 | −100 | 20 and 30 | 0 |
| We leave and join again: what was only for Sara (P-8) | – | −60, once | – | as it was on my phone | 0 |
| (e) Her settle-up of 60 to me on the day my phone says that 60 of hers is back (P-9) | – | counts nowhere as a settle-up; her transfer to J counts nowhere | – | – | as C8 has it |
| I "me", she "herself" later, then I change the category of mine (P-10) | 0 | −60 | −60 | 60 from Sara | 0 |
| The same amount on one day from each of two joint accounts (P-11) | each word finds its own payment | – | −120 | – | 0 |
| The bank moves the row to the next day (P-12) | −60, once | 0 | −60 | 60 from me; the new row asks | 0 |
| "It is back", "Open again", "It is back" on one day | −60 | 0 | −60 | – | 0 |

**Must always hold, more than section 8:** the seven rules at the end of "Between the phones". Every row of the tables in its steps 6 and 9 is a test, on two phones.

### In the code (J-10, size M, about 400 lines without tests)
- Three local tables: the words, the backs, and this phone's entries (so much, counted on that day). Words and backs hold the day and amount themselves, so they survive "Reset transactions"; the id of the bank row and the entries are of this phone only.
- `engine/jointPrivate.ts`, pure: which words are one payment, who has the last word, what is open (steps 5, 6, 8). `repos/jointPrivate.ts`: choose, the step after a file, close by hand. An adapter with the author rule C8 has, that also checks the id.
- What is back by transfer is found by `engine/putIn.ts`, which knows it already for the hard months; J-10 writes it down.
- Readers: the formula in J-4's place; Money and Budgets through the corrections of `moneyShare`; `openCents`; the pot's list.
- Five Inbox kinds: marked for me, changed by the one it is for, is back, and the two questions.
- It needs J-1, J-4, J-5 and, for (e), J-8. Its three tables are added when the migration is generated again at the merge. Nothing of Tasks 12 to 14 changes but the place kept in 13.

**Known and accepted:** the 60 in cash that I drew from my own machine counts as cash too, so 60 too low, as C8's settle-up in cash; the same when I pay 60 of groceries from my own card instead of putting it back, or send the 60 to Sara herself: "It is back" closes the line, the figure stays too low, never too high.
