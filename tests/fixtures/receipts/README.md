# Receipt fixtures

`NN-<store>/` holds `image.jpg` (anonymised: loyalty-card numbers cropped), `expected.json`
(`{ total_cents, item_count, purchased_at, merchant }`) and `llm-response.json` (the provider's recorded
answer; unit tests never call the network).

**Status:** only `01-synthetic` exists — a hand-written model answer with no image, so the unit tests have a
schema-valid response. The plan's ten real receipts (Lidl ×3, AH ×3, Jumbo ×2, other ×2) are still to be
photographed by the owner; `tools/llm-eval.ts --task receipt` needs them.
