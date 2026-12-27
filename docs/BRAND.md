# Brand and design

## Idea

A sale splits in two: what comes back, and what is cut off. Every visual says that and nothing else.

## Logo

A coin with a slice cut off and moved away. [haircut-mark.svg](../web/public/assets/haircut-mark.svg) is the only source; the favicon, the header and the PNG card all read it. Keep clear space of a quarter of its width. Do not outline it, tilt it or recolor it.

The name is set in Bricolage Grotesque, weight 800, capital H.

## The cut bar

The signature element. The full width is the sale. Solid blue comes back, red stripes are the haircut. The stripes carry the meaning without color, and the dollar value always stands next to the bar.

## Color

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--kept` | `#2340e0` | `#5b73ff` | Money that comes back |
| `--primary` | `#2340e0` | `#8ea0ff` | Links and the main button |
| `--cut` | `#e0343b` | `#f0545a` | Stripes of the haircut |
| `--dead` | `#d0242b` | `#ff7a7e` | Haircut figures and the Dead verdict |
| `--draining` | `#a85400` | `#f0a04b` | Draining verdict |
| `--healthy` | `#0a7a4a` | `#45c98a` | Healthy verdict and active pools |
| `--foreground` | `#12151d` | `#eceef3` | Text and dollar figures |
| `--card` | `#ffffff` | `#15181f` | Panels |
| `--background` | `#f5f6f8` | `#0d0f14` | Page |

Dark is its own set of lighter, calmer hues, not an inversion. Text keeps a contrast of 4.5:1 in both themes, and large figures 3:1. Components use tokens only, never a raw color. The PNG card is always light.

The theme follows the system until the reader presses the button in the header. The choice stays in the browser. [theme.js](../web/public/theme.js) sets it before the first paint.

A verdict always has an icon and a word next to its color. Tokens live in [globals.css](../web/src/styles/globals.css).

## Type

| Face | Use |
| --- | --- |
| Bricolage Grotesque | Headings and the large figure |
| Inter | Everything else |
| IBM Plex Mono | Addresses and formulas |

All three are self-hosted under the Open Font License.

## Motion

The landing story is the one place where the figure follows the scroll. Scrolling stays native, and the text reads in full without the figure. The hero bar is cut once on load. Everything else is a short response to a press or a hover. With reduced motion each chapter shows its final figure and nothing scrubs.

## Controls

Buttons are 40 px high, and 44 px on touch. Focus is a 2 px outline. Every field has a label, and no text is smaller than 12 px.

## Layout

One column up to 1,120 px, one large figure per screen, and wide gaps between sections. Three tabs, no sidebar. On a phone the first screen holds the question, the search and the start of the case. The landing page keeps the same column.
