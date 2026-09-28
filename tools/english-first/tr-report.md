# English first — tr() calls not converted automatically

Converted: 136. Listed: 120.

| Where | Argument | Why |
|---|---|---|
| src/components/CategoryTile.tsx:30 | `label` | dynamic argument |
| src/components/ConfirmCard.tsx:80 | `c.name` | dynamic argument |
| src/components/LiabilityCard.tsx:35 | `name` | dynamic argument |
| src/components/PaceRuler.tsx:26 | `label` | dynamic argument |
| src/components/SenderCard.tsx:33 | `meta` | dynamic argument |
| src/components/sheets/Accounts.tsx:35 | `a.name` | dynamic argument |
| src/components/sheets/BudgetEdit.tsx:53 | `label` | dynamic argument |
| src/components/sheets/CandidateEdit.tsx:74 | `initialName` | dynamic argument |
| src/components/sheets/CandidateEdit.tsx:133 | `categoryLabel` | dynamic argument |
| src/components/sheets/CandidateEdit.tsx:142 | `r.date` | dynamic argument |
| src/components/sheets/Cash.tsx:74 | `c.label` | dynamic argument |
| src/components/sheets/CategoryPicker.tsx:61 | `c.label` | dynamic argument |
| src/components/sheets/CategoryPicker.tsx:121 | `c.label` | dynamic argument |
| src/components/sheets/Check.tsx:79 | `catLabel` | dynamic argument |
| src/components/sheets/IncomeEdit.tsx:97 | `m` | dynamic argument |
| src/components/sheets/LiabilityEdit.tsx:60 | `label ?? ''` | dynamic argument |
| src/components/sheets/LiabilityEdit.tsx:63 | ``Eerste betaling gezien op ${formatDay(firstPaymentDate!, 'nl')}. Wat staat er nog open?`` | NOT converted: an expression holds words |
| src/components/sheets/NibudProfile.tsx:57 | `INCOME_BAND_NL[x]` | dynamic argument |
| src/components/sheets/ProvisionEdit.tsx:40 | `edit.label` | dynamic argument |
| src/components/sheets/ProvisionEdit.tsx:60 | `edit.label` | dynamic argument |
| src/hooks/useBudgets.ts:72 | `b.label` | dynamic argument |
| src/hooks/useCategory.ts:46 | `b.label` | dynamic argument |
| src/hooks/useChat.ts:62 | `categoryLabel` | dynamic argument |
| src/hooks/useCompare.ts:58 | `b.label` | dynamic argument |
| src/hooks/useContracts.ts:69 | `c.label` | dynamic argument |
| src/hooks/useDiagnostics.ts:108 | ``Laatste achtergrondrun: ${formatDay(amsterdamDay(new Date(iso)), 'nl')} ${formatTime(iso)}`` | NOT converted: an expression holds words |
| src/hooks/useFixed.ts:129 | `rows[0].categoryLabel` | dynamic argument |
| src/hooks/useFixed.ts:132 | `c.label` | dynamic argument |
| src/hooks/useFixedDetail.ts:74 | `c.label` | dynamic argument |
| src/hooks/useFixedDetail.ts:85 | `c.categoryLabel` | dynamic argument |
| src/hooks/useGoals.ts:41 | `g.label` | dynamic argument |
| src/hooks/useGroceries.ts:54 | `b?.label ?? 'Boodschappen'` | dynamic argument |
| src/hooks/useGroceries.ts:61 | `s.name` | dynamic argument |
| src/hooks/useGroceries.ts:61 | `s.delta` | dynamic argument |
| src/hooks/useHealth.ts:31 | `c.value` | dynamic argument |
| src/hooks/useHealth.ts:31 | `c.label` | dynamic argument |
| src/hooks/useHealth.ts:31 | `c.meaning` | dynamic argument |
| src/hooks/useHealth.ts:52 | `m.format(series[series.length - 1])` | dynamic argument |
| src/hooks/useHealth.ts:52 | `d.label` | dynamic argument |
| src/hooks/useHealth.ts:52 | `d.meaning` | dynamic argument |
| src/hooks/useIncome.ts:60 | `s.label` | dynamic argument |
| src/hooks/useInsights.ts:61 | `b.label` | dynamic argument |
| src/hooks/useInsights.ts:91 | `i.analytics.online.breakdown` | dynamic argument |
| src/hooks/useLeaks.ts:38 | `l.name` | dynamic argument |
| src/hooks/useLeaks.ts:39 | `l.metaNl` | dynamic argument |
| src/hooks/useLiabilities.ts:96 | `p.name` | dynamic argument |
| src/hooks/useLiabilities.ts:103 | `p.noteNl` | dynamic argument |
| src/hooks/useMailSettings.ts:23 | ``alleen lezen · laatste sync ${amsterdamDay(new Date(a.lastSync)) === today ? formatTime(a.lastSync) : formatD` | NOT converted: an expression holds words |
| src/hooks/useMovers.ts:35 | `r.name` | dynamic argument |
| src/hooks/useMovers.ts:35 | `r.category` | dynamic argument |
| src/hooks/useProduct.ts:38 | `p.name \|\| productName` | dynamic argument |
| src/hooks/useProduct.ts:39 | `p.sub \|\| sub` | dynamic argument |
| src/hooks/useProduct.ts:41 | `p.delta` | dynamic argument |
| src/hooks/useProduct.ts:43 | `k` | dynamic argument |
| src/hooks/useProduct.ts:43 | `v` | dynamic argument |
| src/hooks/useProposal.ts:57 | `r.label` | dynamic argument |
| src/hooks/useProvisions.ts:73 | `p.label` | dynamic argument |
| src/hooks/useProvisions.ts:93 | `e.label` | dynamic argument |
| src/hooks/useSubcategory.ts:57 | `sub` | dynamic argument |
| src/hooks/useSubcategory.ts:65 | `p.name` | dynamic argument |
| src/hooks/useSubcategory.ts:65 | `p.delta` | dynamic argument |
| src/hooks/useTransactions.ts:61 | `raw.displayName` | dynamic argument |
| src/hooks/useTransactions.ts:66 | `categoryLabelNl` | dynamic argument |
| src/hooks/useWishlist.ts:39 | `w.label` | dynamic argument |
| src/i18n/compose.ts:16 | ``${n} ${plural(n, 'bon', 'bonnen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:17 | ``${n} ${plural(n, 'bon', 'bonnen')} te controleren`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:18 | ``${n} ${plural(n, 'wens', 'wensen')} te beslissen`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:19 | ``${n} ${plural(n, 'bezoek', 'bezoeken')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:36 | ``${lower ? 'beslis' : 'Beslis'} over ${n} dagen`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:45 | `amount` | dynamic argument |
| src/i18n/compose.ts:62 | ``${dayLabel} · ${n} ${plural(n, 'rekening', 'rekeningen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:62 | ``${n} ${plural(n, 'rekening', 'rekeningen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:65 | ``niet bijgewerkt sinds ${days} ${plural(days, 'dag', 'dagen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:96 | `category` | dynamic argument |
| src/i18n/compose.ts:125 | `category` | dynamic argument |
| src/i18n/compose.ts:180 | `category` | dynamic argument |
| src/i18n/compose.ts:314 | ``${thousands(newCount)} nieuw, ${dupCount} dubbel, ${accounts} ${plural(accounts, 'rekening', 'rekeningen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:317 | ``${correct} van ${total} juist · ${(avgMs / 1000).toFixed(1).replace('.', ',')} s gemiddeld · ${costPer100 == ` | NOT converted: an expression holds words |
| src/i18n/compose.ts:353 | ``Top 3: ${rows.map((r) => `${r.name} ${r.amount}`).join(', ')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:356 | ``Nog ${n} ${plural(n, 'stap', 'stappen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:359 | `categoryLabel` | dynamic argument |
| src/i18n/compose.ts:366 | `sentence` | dynamic argument |
| src/i18n/compose.ts:390 | ``${amount} per maand, ${n} ${plural(n, 'post', 'posten')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:409 | `noteNl` | dynamic argument |
| src/i18n/compose.ts:435 | ``${amount} bij ${n} ${plural(n, 'aanbieder', 'aanbieders')} · volgende termijn ${nextDayLabel}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:437 | ``${n} ${plural(n, 'contract', 'contracten')} · ${endingSoon} loopt binnenkort af`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:510 | ``${pct} % van ${parentLabel} · ${visits} ${plural(visits, 'bezoek', 'bezoeken')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:533 | ``${n} ${plural(n, 'koppeling', 'koppelingen')}`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:534 | ``${n} ${plural(n, 'rekening', 'rekeningen')} · geen koppeling`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:535 | ``scan met de camera · ${n} ${plural(n, 'bon', 'bonnen')} deze periode`` | NOT converted: an expression holds words |
| src/i18n/compose.ts:563 | `INCOME_BAND_NL[band]` | dynamic argument |
| src/i18n/compose.ts:568 | `name` | dynamic argument |
| src/i18n/compose.ts:574 | `sentence` | dynamic argument |
| src/i18n/compose.ts:574 | `name` | dynamic argument |
| src/i18n/compose.ts:576 | `WEEKDAY_NL[new Date(`${iso}T12:00:00Z`).getUTCDay()]` | dynamic argument |
| src/i18n/compose.ts:580 | `weekdayNl` | dynamic argument |
| src/i18n/compose.ts:583 | `weekdayNl` | dynamic argument |
| src/i18n/compose.ts:634 | `dayNl` | dynamic argument |
| src/i18n/compose.ts:637 | `dayNl` | dynamic argument |
| src/i18n/compose.ts:639 | `dayNl` | dynamic argument |
| src/i18n/compose.ts:652 | ``laatste sync ${whenNl} · ${n} ${plural(n, 'bon', 'bonnen')}`` | NOT converted: an expression holds words |
| src/i18n/index.ts:110 | `s` | dynamic argument |
| src/integrations/llm/explainPlan.ts:31 | `labels[k] ?? k` | dynamic argument |
| src/integrations/llm/narration.ts:46 | `r.label` | dynamic argument |
| src/integrations/llm/narration.ts:50 | `r.label` | dynamic argument |
| src/lib/dates.ts:22 | `rawDayMonth(iso)` | dynamic argument |
| src/screens/Chat.tsx:36 | `c.label` | dynamic argument |
| src/screens/Insights.tsx:81 | `model.trend.axisStartNl` | dynamic argument |
| src/screens/Insights.tsx:82 | `model.trend.axisEndNl` | dynamic argument |
| src/screens/InsightsCategory.tsx:60 | `model.axisStartNl` | dynamic argument |
| src/screens/InsightsCategory.tsx:61 | `model.axisEndNl` | dynamic argument |
| src/screens/ReceiptDetail.tsx:99 | `tx.categoryLabel ?? ''` | dynamic argument |
| src/screens/ReceiptDetail.tsx:113 | `item.name` | dynamic argument |
| src/screens/ReceiptDetail.tsx:115 | `KIND_WORD[item.kind ?? 'other'] ?? 'non-food'` | dynamic argument |
| src/screens/ReceiptReview.tsx:118 | `item.name` | dynamic argument |
| src/screens/ReceiptReview.tsx:120 | `KIND_WORD[item.kind ?? 'other'] ?? 'non-food'` | dynamic argument |
| src/screens/ReceiptReview.tsx:125 | `item.name` | dynamic argument |
| src/screens/TransactionDetail.tsx:155 | `tx.categoryLabel ?? ''` | dynamic argument |
| src/screens/Transactions.tsx:147 | `c.label` | dynamic argument |
| src/services/alerts/copy.ts:117 | `kind` | dynamic argument |

## Resolution (by hand, same commit)

- **Dynamic arguments** (a value from the database or a fixture: a label, a name, a category): `trStored()`
  (src/i18n/index.ts), which translates a stored English value through the English source and a stored Dutch one
  (a database from before English first, or a label the owner typed in Dutch) through its Dutch dictionary entry.
  Where the argument is English source after all (the chart axis labels, the kind words), `tr()`.
- **An expression holds words** (a Dutch plural helper, a conditional word, a Dutch month or weekday table): written
  in English by hand, the plural decided in English; the Dutch and Arabic come from the rules.
- **Converted, but half-Dutch**: composers whose English existed only as the demo's own dictionary entries (no rule
  for any other value) round-tripped for the demo values the check samples, but kept Dutch words around their
  slots. Each is written in English by hand, and a rule for its shape is added to the prototype
  (prototype/parts/10-extra-i18n.html, "English first (Task 3)"), with its Dutch from the old Dutch template and its
  Arabic from the demo entry. `src/i18n/__tests__/i18n.test.ts` ("nl:" rows) asserts the Dutch of each against the
  old Dutch template, for the demo's values and for others.
