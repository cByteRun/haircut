---
version: 1
name: Haircut
description: One tinted plate holds one sale. Blue comes back, red stripes do not. Everything around it is quiet type on a plain page.
colors:
  light:
    canvas: "#ffffff"        # --background
    plate: "#e9edff"         # --plate, only under a sale
    ink: "#0c1022"           # --foreground
    ink-quiet: "#535b70"     # --muted-foreground
    hairline: "#dfe3ee"      # --border
    kept: "#2340e0"          # --kept, --primary
    cut: "#e0343b"           # --cut, always striped
  dark:
    canvas: "#0b0d15"
    plate: "#171c31"
    ink: "#eceef7"
    ink-quiet: "#a3abc0"
    hairline: "#272d3f"
    kept: "#5b73ff"
    cut: "#f0545a"
typography:                  # classes in web/src/styles/globals.css
  t-money: { font: Bricolage Grotesque, weight: 800, size: "68-136px", use: "the dollars that come back, once per screen" }
  t-head:  { font: Bricolage Grotesque, weight: 800, size: "38-68px", use: "page question" }
  t-title: { font: Bricolage Grotesque, weight: 700, size: "24-32px", use: "section" }
  t-cut:   { font: Bricolage Grotesque, weight: 700, size: "20-28px", use: "the haircut under the dollars" }
  t-body:  { font: Inter, weight: 400, size: 16px }
  t-note:  { font: Inter, weight: 400, size: 13px, use: "time, source, limits. Never smaller" }
rounded: { plate: 28px, field: 14px, action: pill }
spacing: { inside-plate: "20-44px", between-sections: "56-96px" }
---

# Haircut design

**Test for every element:** does it help a reader **see** how many dollars come back, or **trust** that number? If it does neither, remove it.

## The idea

A sale is an exchange: you give $1,000, you get $867. The screen is that exchange, drawn once and large. The coin of the logo shows it, and its missing slice has the exact area of the haircut.

## Rules

1. **One plate, one sale.** The tinted plate is the only filled surface, and it always holds a sale. Nothing else is a card. Sections are separated by space and a hairline.
2. **Two colors carry meaning.** Solid blue comes back. Red stripes do not. Blue is also the color of actions. Verdict colors stay on the verdict label, always with an icon and a word.
3. **The dollars lead.** `t-money` appears once per screen. The haircut in percent sits under it, the check of the estimate under that.
4. **Trust stands next to the number,** not on another page: how many sales were compared, how many missed, how old the reading is.
5. **Four honest states:** reading, estimated, barely checked, unavailable. An unknown is a word, never $0.
6. **The coin is the only illustration.** It is always drawn from data. In a list its area is the size of the position.
7. **Evidence that does not change the number is folded:** wallets, transactions, rules.
8. **Motion only shows the cut.** With reduced motion the final state is shown.

## Order on a screen

Token Case: you sell → you get back → haircut → was it checked → the real sales behind it → the same sale elsewhere → the pool → folded evidence.

## Do not

- Purple gradients, glass, glow, neon on black, drop shadows on content.
- Grids of equal cards, rows of KPI tiles, an icon in a tinted square above each heading.
- Uppercase labels over headings, decorative badges, invented numbers, testimonials.
- Green for a high return or red for text that is not a loss.
- A control for what the product does not do: connect to trade, swap, slippage, approve.

## Checks before finishing

Text contrast 4.5:1 in both themes, targets 44 px, focus visible, no sideways scroll at 390 px, both themes looked at.
