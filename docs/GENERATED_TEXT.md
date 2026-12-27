# Generated analytical text

The server turns rule codes and measured values into short sentences. No language model is involved. The [math spec](MATH_SPEC.md) traces the numbers, [Sharing](SHARING.md) covers the posts and cards.

## Pipeline

[snapshot.ts](../server/snapshot.ts) stores an observation per mint with its rule code. [narratives.ts](../server/copy/narratives.ts) and the views pick a code and a context, and [render.ts](../server/copy/render.ts) fills and checks the matching entry in [templates.ts](../server/copy/templates.ts). A sentence whose value is missing is not written.

## Code families

| Registry entries | Family |
| --- | --- |
| `EXIT_`, `VERDICT_` | Sale estimate, baseline, study and verdict |
| `LIQ_`, `COV_` | Reserve change and what could not be read |
| `WHO_`, `TRADERS_`, `EVID_` | Wallet groups, top wallets, transactions |
| `STATE_`, `SIG_`, `TRANS_`, `GFAIL_` | State reason, signals, state moves, failed Golden checks |
| `WALLET_` | Wallet Exposure |
| `POST_`, `SHARE_`, `SNAPSHOT` | X drafts and card notes |

## Where each text appears

| Evidence | Context and API field | Reader-facing use |
| --- | --- | --- |
| [EXIT-01](MATH_SPEC.md#exit-01), [EXIT-02](MATH_SPEC.md#exit-02), [VERDICT-01](MATH_SPEC.md#verdict-01) | `exit_case` → `exitCase.headline`, `why`, `baseline`, `caveat` | Case cards and the top of a Token Case |
| [EXIT-03](MATH_SPEC.md#exit-03) | `exit_study` → `study` in `GET /api/cases` | Study on Explore Cases |
| [LIQ-01](MATH_SPEC.md#liq-01), [LIQ-02](MATH_SPEC.md#liq-02) | `liquidity_flow`, `liquidity_tag` → `flow` | Reserve section of a Token Case |
| [TRADE-01](MATH_SPEC.md#trade-01), [TRADE-02](MATH_SPEC.md#trade-02), [TRADE-03](MATH_SPEC.md#trade-03) | `autopsy_strip`, `autopsy_traders`, `autopsy_evidence` → `who.text`, `traders.text`, `evidence[].detail` | Wallet map, top wallets, transactions |
| [STATE-01](MATH_SPEC.md#state-01), [STATE-02](MATH_SPEC.md#state-02), [GOLD-01](MATH_SPEC.md#gold-01) | `signal`, `state_reason`, `state_short`, `transition`, `golden_fail` → `token.signals[].evidence`, `token.why` | Signals and state behind the verdict |
| [WALLET-01](MATH_SPEC.md#wallet-01) | `wallet` → `POST /api/wallet` | Headline and notes of Wallet Exposure |
| [Sharing](SHARING.md#export-catalog) | `x_post`, `notice` → `GET /api/tokens/:mint/share` | X drafts and PNG small print |

### Context index

| Registry entries |
| --- |
| `exit_case`, `exit_study`, `wallet`, `x_post`, `notice` |
| `liquidity_flow`, `liquidity_tag`, `autopsy_strip`, `autopsy_traders`, `autopsy_evidence` |
| `signal`, `state_reason`, `state_short`, `transition`, `golden_fail` |

## Wording rules

1. **One registry.** Analytical wording lives only in [templates.ts](../server/copy/templates.ts). Each code and context pair appears once, with one or more weighted variants.
2. **Typed slots.** Values enter through `slot.usd`, `pct`, `change`, `count`, `x`, `time` and similar, and one formatter prints them.
3. **Fullest variant first.** Among variants whose slots are all filled, the one using the most slots wins. A hash of code, context and seed breaks ties, so a repeat request reads the same.
4. **Checked before use.** A clause with an empty value, a number that is not a slot value or a forbidden word is dropped and logged. Literal digits are allowed only in windows (`24h`), days (`D30`) and top-N groups.
5. **Estimates say so.** Sale text names the estimate and its limit. Posts carry the snapshot time and end with the CoinGecko footer.
6. **Never written.** Probabilities, forecasts, trading advice, and words of intent such as scam, rug, wash trading or manipulated.
7. **Values are marked.** `say()` wraps snapshot values in invisible marks ([marks.ts](../shared/marks.ts)) so screens can underline them. Methodology parameters stay plain.
8. **Interface copy stays in React.** Titles, labels, empty, loading and error states are not findings.
