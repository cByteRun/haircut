# Sharing research

A shared case must stand alone: one number, what it is compared with, when it was read and where to check it.

## Who shares and why

| Sender | Recipient | What the recipient can do |
| --- | --- | --- |
| Holder | Friends or a community that holds the same token | See what a sale returns and try their own size |
| Analyst or writer | Readers on X | Open the case, its transactions and its method |

## Export catalog

Every export is a 1200 × 675 PNG and an X draft from the same server reading ([card.ts](../server/media/card.ts)).

| Export | Opened from | Recipient's question | PNG shows | Evidence link |
| --- | --- | --- | --- | --- |
| `exit` · Exit case ([EXIT-01](MATH_SPEC.md#exit-01), [EXIT-02](MATH_SPEC.md#exit-02), [VERDICT-01](MATH_SPEC.md#verdict-01)) | Token Case → **Share case card** | What does a $1,000 sale return? | Verdict, haircut, dollars now, about six hours earlier and the median of active pools | `/case/{mint}?snapshot={id}#exit-case` |
| `liquidity` · Pool reserve ([LIQ-01](MATH_SPEC.md#liq-01)) | Token Case → **Pool reserve** | Did dollars leave the pool? | Change, reserve before and now | `…#reserve` |
| `wallets` · Wallet map ([TRADE-01](MATH_SPEC.md#trade-01)) | Token Case → **Wallet map** | Who made the volume? | Leading wallet group and the map | `…#wallet-map` |

A case without a sale estimate, an earlier reading or enough trades has no matching export. Wallet Exposure has none: a wallet's address, holdings and values never leave the screen.

![Exit case for DOOM, read 2026-12-19 07:48 UTC: a 14% haircut, $857 back from a $1,000 sale](screenshots/case-card.png)

## Share card and X draft

- The PNG carries the verdict, one large number, its comparison, the UTC snapshot time, the estimate notice and "Powered by CoinGecko API".
- The draft keeps required lines first: the finding, the estimate notice and the snapshot time. The baseline line is added only when it fits.
- The dialog adds the CoinGecko footer and a link. The whole post stays within 280 characters as X counts them ([share.ts](../shared/share.ts)).
- `/api/share/token/{mint}?topic=&snapshot=` is the public link. It serves Open Graph tags and `card.png`, then sends the browser to the case.

## Changing an export

Update this table in the same commit. Take the values from the server reading, never from React. Then check the real PNG, the draft length and the evidence link, and record the check in [Format check](VALIDATION.md#format-check).
