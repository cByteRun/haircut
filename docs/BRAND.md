# Brand and design

## Idea

A sale splits in two: what comes back, and what is cut off. Every visual says that and nothing else.

## Logo

A coin with a slice cut off and moved away. [haircut-mark.svg](../web/public/assets/haircut-mark.svg) is the only source; the favicon, the header and the PNG card all read it. Keep clear space of a quarter of its width. Do not outline it, tilt it or recolor it.

The name is set in Bricolage Grotesque, weight 800, capital H.

## The cut bar

The signature element. The full width is the sale. Solid blue comes back, red stripes are the haircut. The stripes carry the meaning without color, and the dollar value always stands next to the bar.

## Color

| Token | Value | Use |
| --- | --- | --- |
| `--kept`, `--primary` | `#2340e0` | Money that comes back, links, the main button |
| `--cut` | `#e0343b` | Stripes of the haircut |
| `--dead` | `#d0242b` | Haircut figures and the Dead verdict |
| `--draining` | `#a85400` | Draining verdict |
| `--healthy` | `#0a7a4a` | Healthy verdict and active pools |
| `--foreground` | `#12151d` | Text and dollar figures |
| `--background` | `#f5f6f8` | Page |

A verdict always has an icon and a word next to its color. Tokens live in [globals.css](../web/src/styles/globals.css).

## Type

| Face | Use |
| --- | --- |
| Bricolage Grotesque | Headings and the large figure |
| Inter | Everything else |
| IBM Plex Mono | Addresses and formulas |

All three are self-hosted under the Open Font License.

## Layout

One column up to 1,120 px, one large figure per screen, and wide gaps between sections. Three tabs, no sidebar. On a phone the first screen holds the question, the search and the start of the case.
