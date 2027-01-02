/** Methodology v0. Thresholds are judgment values and are not calibrated. The rules that use them: docs/ARCHITECTURE.md#from-coingecko-to-the-screen. */
export const methodology = {
  version: 'v0.16',
  /** Try a same-pool reading for an older current case. Age alone cannot establish accuracy. */
  estimateFreshness: { refreshAfterMinutes: 15, cacheMinutes: 5 },
  /** Paired prospective check. Missing answers stay in the denominator. Concentration and gaps limit the conclusion. */
  forwardCheck: {
    saleUsd: [100, 5000], from: 0.2, minSales: 100, minPools: 10, share: 0.9, within: 0.03,
    minCoverage: 0.95, maxMissing: 0.05, maxPoolShare: 0.25, maxSmallDrop: 0.01, maxAgeMinutes: 15,
  },
  /** Fixed independent collection. Quota includes the key checks. No replacement of quiet pools. */
  forwardCollection: {
    days: 14, delayMinutes: 1, intervalMinutes: 5, settleMinutes: 2, pools: 100, batch: 50,
    minimumTradeUsd: 40, roughCut: 0.1, sample: { large: 8000, other: 2000 },
  },
  /** Below this reserve, rolling trades cannot establish the current state of an active pool. */
  minLifecycleReserve: 1000,
  /** Fewer trades than this in 24h and the pool is Unknown, not classified. */
  minTrades24h: 10,
  /** Zombie when at least this many of five signals fire. */
  zombieScore: 3,
  /** Number of Zombie Detector signals. */
  signalCount: 5,
  signals: {
    /** Trades per unique wallet in 24h. */
    repetition: 6,
    /** Share of wallets that both bought and sold in 24h. */
    cycling: 0.5,
    /** Share of 24h volume taken by the five largest wallets (trade-level evidence). */
    concentration: 0.7,
    /** 24h volume divided by pool reserve. */
    turnover: 10,
    /** Wallets of the last 6h divided by wallets of 24h while volume holds: no new participants. */
    noExpansion: 0.7,
  },
  /** No-expansion applies only with at least this many 24h wallets and this share of 24h volume in the last 6h. */
  expansionWallets: 5,
  /** ...and only on pools at least this old: a younger pool has every wallet inside its last 6h. */
  expansionAgeHours: 24,
  expansionVolume: 0.25,
  /**
   * Declining when the hourly volume rate of the last 6h is at most this share of the 24h rate,
   * in this observation and in the token's previous one (or the token was already Declining).
   */
  declineRate: 0.5,
  /** A Declining token stays Declining while its 6h rate is at most this share of the 24h rate, so a dip near the cutoff does not flicker. */
  declineHoldRate: 0.75,
  /** The volume-rate Declining rule applies to pools at least this many hours old. */
  declineAgeHours: 12,
  /** Declining when the reserve is this share or more below its highest stored reading of the last `reserveWindowHours`. */
  reserveDrop: 0.3,
  /** Window for the reserve high: a drop stays Declining while the reserve stays down, and ends on recovery or once the window holds only the lower level. */
  reserveWindowHours: 24,
  /** Reviving when the hourly rate of the last 6h exceeds the rate of the earlier 18h by this factor. */
  revivalRate: 2,
  /** Reviving also needs this share of 24h wallets active in the last 6h and a pool at least this old. */
  revivalWallets: 0.4,
  revivalAgeHours: 24,
  /** Exit capacity: share of the pool reserve a holder position may take. */
  exit: { high: 0.1, medium: 0.35 },
  /** Reference position of Exit Capacity, read by the controls and the Golden check. */
  positionProbeUsd: 1000,
  /**
   * Exit cost, docs/ACCURACY.md#the-formula: what a `saleUsd` sale returns from the main pool. The baseline is a
   * reproducible sample of at most `baselinePools` active constant-product pools of the same snapshot, chosen by state
   * and never by depth; a comparison needs `minPools`. `cases` ready cases are shown on Explore Cases.
   */
  exitCost: { saleUsd: 1000, baselinePools: 100, minPools: 20, cases: 5 },
  /**
   * PumpSwap's signed adjustment varies. With only a total reserve we approximate it by 17.58 SOL.
   * At or below this reserve the inferred payout capacity is nonpositive, so we withhold the estimate.
   * docs/ACCURACY.md#the-virtual-reserve.
   */
  virtualReserve: { dex: 'pumpswap', sol: 17.58 },
  /**
   * Median fee of executed PumpSwap sales of $100 to $5,000 on 2026-12-18, as a share of what the pool paid, from
   * validation/sales/result.json. It is named beside an estimate and never taken off: the fee of one pool cannot be told
   * from CoinGecko data, docs/ACCURACY.md#real-sales.
   */
  swapFee: { dex: 'pumpswap', ofPayout: 0.01, sales: 5950 },
  /**
   * How often the estimate was right in executed sales, by the haircut it showed: `sales` were compared, and in `within` of
   * them the pool paid within `points` of the estimate, before fees. From validation/sales/result.json. Below `few` sales a group
   * is shown as barely checked. The groups were chosen after the comparison was run, docs/ACCURACY.md#real-sales.
   */
  salesCheck: {
    dex: 'pumpswap', saleUsd: [100, 5000], points: 0.03, few: 30, sales: 1456,
    groups: [{ from: 0, to: 0.05, sales: 1396, within: 1396 }, { from: 0.05, to: 0.2, sales: 59, within: 55 }, { from: 0.2, to: 1, sales: 1, within: 0 }],
  },
  /**
   * The same question for a large haircut, answered from reserves instead of sales: PumpSwap pools with a trade in 24h and
   * an estimated haircut of `from` or more on a `saleUsd` sale, and in how many of them the reserves on chain pay within
   * `salesCheck.points` of the estimate. From validation/pools/result.json, docs/ACCURACY.md#large-haircuts.
   */
  poolCheck: { dex: 'pumpswap', saleUsd: 1000, from: 0.2, pools: 179, within: 166 },
  /**
   * Sales made after the formula was fixed, with an estimated haircut of `from` or more. From validation/forward/result.json,
   * docs/ACCURACY.md#sales-made-later. Too few to decide, and always named beside the estimate they are about.
   */
  laterCheck: { from: 0.2, sales: 18, pools: 13, within: 10 },
  /** Keyless liquidity events: reserve changes of at least this share between snapshots. */
  liquidityEvent: 0.1,
  /**
   * Liquidity Flow, docs/ARCHITECTURE.md#from-coingecko-to-the-screen: the main-pool reserve against the same pool's reading `hours`
   * earlier (the stored snapshot nearest that time, at most `toleranceHours` off). Inflow at a change of at least `move`,
   * Outflow at −`move` or below, Steady between. On a constant-product pool (`liquidityPools`) the change is split into the
   * part the price move explains and the depth part; depth beyond ±`lpMove` reads as liquidity added or removed.
   * It decides the verdict, never a state. Uncalibrated.
   */
  liquidityFlow: { hours: 6, toleranceHours: 1, move: 0.1, lpMove: 0.05 },
  /** CoinGecko DEX ids of constant-product pools, where the reserve splits into a price part and a depth part. */
  liquidityPools: ['pumpswap', 'raydium', 'raydium-cp'],
  /**
   * Wallet map, docs/ARCHITECTURE.md#from-coingecko-to-the-screen: a wallet group leads when it made at least `leadShare`
   * of the trade window's volume; the map draws the `mapWallets` busiest wallets. Text and charts only.
   */
  strip: { leadShare: 0.5, mapWallets: 150 },
  /**
   * Trades read by a Token Case from CoinGecko `trades/range`, docs/ARCHITECTURE.md#from-coingecko-to-the-screen: the last
   * `hours`, at most `pages` pages of 100 trades, newest first. When the range cannot be read, the latest-trades sample
   * is used and named as a sample.
   */
  tradeWindow: { hours: 24, pages: 10 },
  /**
   * Top wallets of the window, docs/ARCHITECTURE.md#from-coingecko-to-the-screen: wallets listed, by window volume. A wallet
   * whose net (bought − sold) is within `evenShare` of its own window volume bought and sold about the same.
   */
  traders: { rows: 8, evenShare: 0.05 },
  /** Holder count series for the Golden check: days of CoinGecko `holders_chart` read and its cache. */
  holders: { days: 7, cacheMinutes: 60 },
  /**
   * Snapshots stored in full, docs/ARCHITECTURE.md#file-map: the newest `recent`, then one per `slotHours` for `slotDays`,
   * then one a day. State, reserve and price of every token at every snapshot stay for `days`.
   */
  history: { days: 35, recent: 72, slotHours: 6, slotDays: 14 },
  /**
   * What one snapshot may read, by access, docs/ARCHITECTURE.md#file-map: pages of trending pools, launch samples and the
   * newest pools, known tokens read again and pools in one request. The hosted job takes at most one snapshot in `everyMinutes`.
   */
  collection: {
    everyMinutes: 300, trendingPages: 5, samplePages: 8,
    analyst: { newPages: 10, known: 900, batch: 50 },
    demo: { newPages: 5, known: 450, batch: 30 },
    keyless: { newPages: 5, known: 120, batch: 30 },
  },
  /**
   * Golden (v0.14), docs/ARCHITECTURE.md#from-coingecko-to-the-screen. Two steps, so one burst of trades cannot make a token Golden.
   * Golden Setup: a token that would read Alive passes all six checks on the trades of the last `flowHours` read from
   * CoinGecko `trades/range` (every page, at most `pages`) and the holder count from `holders_chart`:
   *   signals  — at most `maxSignals` Zombie signals;
   *   exit     — reserve at least `minReserve`, so a `positionProbeUsd` position is a small share of it;
   *   flow     — clean net flow: wallets that only bought or only sold (two-way wallets left out) bought at least
   *              `flowEdge` more USD than they sold, in the last 1h and the last 6h;
   *   twoWay   — wallets that both bought and sold in 6h are less than `maxTwoWay` of the 6h wallets;
   *   entries  — at least `minEntries` wallets each bought at least `entryShare` of the reserve in 6h and kept at least
   *              `holdConviction` of it (sold at most 1 − `holdConviction` of what they bought);
   *   holders  — the holder count grew at least `holderGrowth` over `holderHours`.
   * Golden (confirmed): at the next snapshot the large entries of the setup still hold (`holdConviction`, counted on the
   * trades since the setup) and the reserve is no more than `reserveDrop` below the previous reading. Each later snapshot
   * repeats that check; the first failure returns the token to Alive.
   * Reads: Analyst key only. Holders first: trades are read only for a token whose holders grew enough,
   * and at most `pagesTotal` pages of them a snapshot. At most `candidates` tokens a snapshot, a token's setup read at most every `setupEveryMinutes`.
   * Uncalibrated judgment values.
   */
  golden: {
    maxSignals: 0, minReserve: 30000, flowHours: 6, flowEdge: 0.2, maxTwoWay: 0.3, entryShare: 0.015, minEntries: 2,
    holdConviction: 0.85, holderGrowth: 0.03, holderHours: 6, reserveDrop: 0.05, pages: 20, pagesTotal: 80, candidates: 40, setupEveryMinutes: 60,
  },
  /** An active pool stands for the token only with at least this share of the token's largest pool reserve. */
  mainPoolActiveShare: 0.05,
  /**
   * Wallet Exposure, docs/ARCHITECTURE.md#from-coingecko-to-the-screen: holdings read from CoinGecko, largest tokens priced against
   * their main pool, and the total pool reserve below which a holding's price is not trusted.
   */
  wallet: { holdingsRead: 100, tokensMax: 20, minReserve: 1000 },
  /** Base assets Wallet Exposure counts but does not price: native SOL, wrapped SOL, USDC, USDT. */
  walletBase: [
    '11111111111111111111111111111111', 'So11111111111111111111111111111111111111112',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  ],
} as const;

export const states = ['Golden', 'Alive', 'Declining', 'Zombie', 'Dormant', 'Reviving', 'Unknown'] as const;
