import type { states } from './methodology.ts';

export type State = (typeof states)[number];
export type Source = 'trending' | 'new' | 'launch' | 'cohort';
/** Lifecycle rule that matched, see docs/METHODOLOGY.md#lifecycle-states. */
export type StateCode = 'STATE_UNKNOWN_NO_DATA' | 'STATE_DORMANT' | 'STATE_UNKNOWN_FEW_TRADES' | 'STATE_ZOMBIE' | 'STATE_REVIVING'
  | 'STATE_DECLINING_RESERVE' | 'STATE_DECLINING_VOLUME' | 'STATE_DECLINING_HOLD' | 'STATE_ALIVE' | 'STATE_GOLDEN' | 'STATE_UNKNOWN_THIN_RESERVE'
  | 'STATE_ALIVE_GOLDEN_SETUP' | 'STATE_ALIVE_GOLDEN_LOST';
export type Sector = 'Meme' | 'AI' | 'DeFi' | 'GameFi' | 'Social' | 'Infra' | 'Unclassified';

export interface Signal {
  key: 'repetition' | 'cycling' | 'concentration' | 'turnover' | 'noExpansion';
  label: string;
  value: number | null;
  threshold: number;
  hit: boolean;
  evidence: string;
}

/** Pool metrics as observed in one snapshot. */
export interface Metrics {
  priceUsd: number | null;
  /** Price path rebuilt from CoinGecko price change windows: -24h, -6h, -1h, -30m, -15m, -5m, now. */
  pricePath: (number | null)[];
  priceChange24h: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  reserveUsd: number | null;
  volume: { m5: number | null; h1: number | null; h6: number | null; h24: number | null };
  trades: { h1: number | null; h6: number | null; h24: number | null };
  buys24h: number | null;
  sells24h: number | null;
  wallets: { h1: number | null; h6: number | null; h24: number | null };
  buyers24h: number | null;
  sellers24h: number | null;
  /** Main pool the metrics were read from. Stored with observations from v0.11 on; absent before. */
  pool?: string;
  /** Golden evidence read at the snapshot for Golden candidates (v0.14, Analyst key), docs/METHODOLOGY.md#golden-setup-and-confirmation. */
  golden?: GoldenEvidence;
}

/** USD bought and sold by wallets that traded one way in a window; two-way wallets are counted, not summed. */
export interface CleanFlow { buyUsd: number; sellUsd: number; wallets: number; twoWay: number }

/** A wallet that bought at least `golden.entryShare` of the reserve in the setup window, with its totals since then. */
export interface LargeEntry { wallet: string; boughtUsd: number; soldUsd: number; entryShare: number | null }

export interface GoldenEvidence {
  /** `setup`: the last `golden.flowHours` read whole; `hold`: the trades since the previous snapshot, added to the setup. */
  read: 'setup' | 'hold';
  readAt: string;
  /** Trades read from CoinGecko `trades/range` and whether every page was read. */
  from: string; to: string; trades: number; complete: boolean;
  /** Time of the setup read these figures come from. */
  setupAt: string;
  /** Clean net flow at the setup, in the last 1h and the last `golden.flowHours`. */
  flow1h: CleanFlow | null; flow6h: CleanFlow | null;
  /** Large entries of the setup with their totals through this read, largest first. */
  entries: LargeEntry[];
  /** Holder count from CoinGecko `holders_chart` at the setup, and its change over `golden.holderHours`. */
  holders: number | null; holderChange: number | null;
  /** Hold reads: reserve change against the previous reading. */
  reserveChange?: number | null;
}

export interface TokenRow {
  mint: string;
  pool: string;
  symbol: string;
  name: string;
  image: string | null;
  dex: string;
  launchpad: string;
  sector: Sector;
  poolCreatedAt: string | null;
  firstSeenAt: string;
  sources: Source[];
  trendingRank: number | null;
  metrics: Metrics;
  state: State;
  previousState: State | null;
  changedAt: string | null;
  score: number;
  signals: Signal[];
  /** Rule that matched. */
  code: StateCode;
  /** Generated reason for the state, stored with the observation. */
  why: string;
  /** Generated short reason for table rows. */
  reason: string;
  /** A `positionProbeUsd` position against the main pool reserve, checked by scripts/invariants.ts. */
  probe?: { share: number | null; level: ExitLevel };
}

/** Liquidity Flow level: where USD entered or left the main pool between two reserve readings. */
export type FlowLevel = 'Inflow' | 'Outflow' | 'Steady' | 'Unknown';

/** The main-pool reserve against its reading `liquidityFlow.hours` earlier. Evidence for the reader: no state rule reads it. */
export interface LiquidityFlow {
  level: FlowLevel;
  /** Time of the earlier reading and the hours between the two. */
  from: string | null;
  hours: number | null;
  reserveBefore: number | null;
  reserveNow: number | null;
  /** Reserve now ÷ reserve then − 1. */
  change: number | null;
  /** Constant-product pools only: the part a price move explains (√ of the price ratio − 1) and the depth part. */
  price: number | null;
  depth: number | null;
  /** Depth beyond ±`liquidityFlow.lpMove`: liquidity added to or removed from the pool. */
  lp: 'added' | 'removed' | null;
  /** 24h buyer and seller counts of the main pool. */
  buyers: number | null;
  sellers: number | null;
  /** Large entries of the Golden read and how many still hold (Analyst key, Golden candidates only). */
  entries: { held: number; of: number } | null;
  /** Generated: a short tag and the sentence behind it. */
  tag: string;
  text: string[];
}

/** The three answers a reader sees. The seven lifecycle states stay underneath as evidence. */
export type Verdict = 'Healthy' | 'Draining' | 'Dead' | 'Unknown';

/** What selling `saleUsd` into the main pool returns. Null figures when the pool cannot be modelled, never zero. */
export interface SaleEstimate {
  saleUsd: number;
  /** `exact`: x·y=k pool. `rough`: concentrated or unknown pool, read as if its reserve were balanced. */
  model: 'exact' | 'rough' | 'curve' | 'none';
  returnUsd: number | null;
  lossUsd: number | null;
  lossShare: number | null;
  /** How far the sale moves the pool price. */
  priceDrop: number | null;
}

/** One token read as an exit case. */
export interface ExitCase {
  mint: string; pool: string; dex: string; symbol: string; name: string; image: string | null;
  asOf: string; snapshotId: number | null;
  state: State;
  verdict: Verdict;
  reserveUsd: number | null;
  now: SaleEstimate;
  /** The same sale against the same pool at the earlier Liquidity Flow reading. */
  before: { at: string; hours: number; reserveUsd: number; sale: SaleEstimate } | null;
  /** Baseline pools read, how many return more than this one, and the median return. */
  baseline: { pools: number; better: number; medianUsd: number } | null;
  /** Generated: the finding, the rule behind the verdict, and the limits of the estimate. */
  headline: string; why: string; compare: string | null; caveat: string;
}

/** Return of the same sale across every constant-product pool of one snapshot, by group. */
export interface ExitStudy {
  asOf: string; snapshotId: number; saleUsd: number;
  groups: { key: 'active' | 'dead'; label: string; pools: number; medianUsd: number; q1Usd: number; q3Usd: number; underHalf: number; returns: number[] }[];
  headline: string; body: string; scope: string;
}

export interface CasesView {
  meta: Meta;
  study: ExitStudy | null;
  /** Snapshot the cases are read at: the newest one with an earlier reading of the same pools. */
  casesAt: string | null; hours: number;
  counts: Record<Verdict, number>;
  cases: ExitCase[];
  /** Deep, established tokens recorded with the same rules. */
  controls: { symbol: string; mint: string; reserveUsd: number; sale: SaleEstimate; recordedAt: string }[];
}

export interface Transition {
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  from: State;
  to: State;
  at: string;
  reason: string;
  detail: string;
  marketCapUsd: number | null;
  volume24h: number | null;
  poolCreatedAt: string | null;
  /** Metric pairs from the observation before the move and the one at it, formatted on the server. */
  changes?: { label: string; before: string; after: string }[];
}

export interface Meta {
  asOf: string | null;
  snapshotId?: number;
  source: 'pro' | 'public';
  snapshots: number;
  collecting: boolean;
  methodology: string;
}

/** Generated text block: a headline with the part to emphasize, a body, short points and labeled notes. */
export type ExitLevel = 'High' | 'Medium' | 'Low' | 'Unknown';

export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

export interface Trade {
  at: string;
  kind: 'buy' | 'sell';
  usd: number;
  wallet: string;
  tx: string;
}

/** Top traders in the window, docs/METHODOLOGY.md#top-traders-in-the-window. Window totals in USD; no profit is read. */
export interface TopTraders {
  window: { from: string; to: string; trades: number; wallets: number; volumeUsd: number; complete: boolean } | null;
  rows: {
    wallet: string; boughtUsd: number; soldUsd: number; netUsd: number; buys: number; sells: number; share: number | null;
    /** Net buyer, net seller, or about even: net within `traders.evenShare` of the wallet's window volume. */
    side: 'buy' | 'sell' | 'even';
    /**
     * Observed group, the Golden inputs: `entry` bought at least `golden.entryShare` of the reserve and sold at most
     * 1 − `golden.holdConviction` of it; `twoWay` both bought and sold. Names a pattern, not a role.
     */
    group: 'entry' | 'twoWay' | null;
    /** The wallet's place among CoinGecko's ten largest holders now, when it is one of them. */
    holder: { rank: number | null; label: string | null; percentage: number | null; valueUsd: number | null } | null;
  }[];
  /** False without the top-holders read (keyless mode or an archived view): `holder` is then unknown, not absent. */
  holdersRead: boolean;
  text: string[];
  /** Kind of each line of `text`: what the window shows, or a limit of the read. */
  kinds: ('finding' | 'caveat')[];
}

export interface LiquidityEvent {
  at: string;
  kind: 'add' | 'remove';
  usd: number;
  after: number | null;
  source: 'coingecko' | 'snapshots';
  tx: string | null;
}

export interface EvidenceItem {
  at: string;
  kind: 'State Transition' | 'Liquidity Remove' | 'Liquidity Add' | 'Reserve Change' | 'Large Sell' | 'Large Buy';
  detail: string;
  source: 'Haircut' | 'Solscan' | 'GeckoTerminal';
  url: string | null;
}

export type GoldenKey = 'signals' | 'exit' | 'flow' | 'twoWay' | 'entries' | 'holders';

/**
 * Answer cards, docs/METHODOLOGY.md#answer-cards: the page's findings joined by fixed rules into two answers that every
 * token gets, whatever its state. `tone` says how far to rely on the reading, not whether the token is good.
 */
export type AnswerTone = 'firm' | 'neutral' | 'watch' | 'weak' | 'none';

/**
 * Decision strip, docs/METHODOLOGY.md#decision-strip. Who trades: the trade window's volume split by what each wallet did
 * in it. Groups are observed behaviour, never roles: `entry` bought at least `golden.entryShare` of the reserve and sold at
 * most 1 − `golden.holdConviction` of it; `twoWay` bought and sold; `buyOnly` and `sellOnly` traded one side.
 */
export type WhoGroup = 'entry' | 'buyOnly' | 'twoWay' | 'sellOnly';
export type WhoVerdict = 'Not read' | 'Large entries held' | 'Bought only' | 'Both sides' | 'Sold only' | 'Mixed';
export interface WhoTrades {
  verdict: WhoVerdict; code: string; tone: AnswerTone;
  /** Generated: the leading group with its share, then large entries when any held. */
  text: string[];
  groups: { key: WhoGroup; usd: number; share: number; wallets: number }[];
  window: { from: string; to: string; trades: number; wallets: number; volumeUsd: number; complete: boolean } | null;
  /** The `strip.mapWallets` busiest wallets of the window, for the wallet map. */
  points: { wallet: string; boughtUsd: number; soldUsd: number; trades: number; group: WhoGroup }[];
  /** Main-pool reserve the map sizes wallets against. */
  reserveUsd: number | null;
}

/** Token Case: one token's sale return with the pool and wallet evidence behind it. */
export interface TokenCase {
  meta: Meta;
  /** Read from an earlier snapshot than the newest one. */
  archived: boolean;
  exitCase: ExitCase;
  token: TokenRow;
  coingeckoId: string | null;
  flow: LiquidityFlow;
  /** Stored USD reserves of the main pool, up to this reading. */
  reserveHistory: { t: number; reserve: number }[];
  who: WhoTrades;
  traders: TopTraders;
  timeline: { state: State | 'Launch'; at: string }[];
  liquidity: LiquidityEvent[];
  liquiditySource: 'coingecko' | 'snapshots';
  evidence: EvidenceItem[];
}

export interface LiveShareCard {
  post: string[];
  png: string;
}

export interface WalletHolding {
  mint: string; symbol: string; name: string; image: string | null;
  valueUsd: number;
  /** snapshot: the latest snapshot; live: read now without history; none: CoinGecko lists no pool. */
  source: 'snapshot' | 'live' | 'none';
  case: ExitCase | null;
  /** The whole position sold into its main pool, now and against the pool about six hours earlier. */
  sale: SaleEstimate | null;
  saleBefore: SaleEstimate | null;
}

/** POST /api/wallet. The address is not returned or stored. */
export interface WalletExposure {
  meta: Meta;
  readAt: string;
  holdings: WalletHolding[];
  verdicts: { verdict: Verdict; count: number; valueUsd: number }[];
  totals: { valueUsd: number; returnUsd: number; lossUsd: number; read: number; checked: number; walletUsd: number | null };
  headline: string; body: string; notes: string[];
}

/** One row of the token search. */
export interface SearchToken { mint: string; pool: string; symbol: string; name: string; image: string | null; launchpad: string; trendingRank: number | null; state: State; verdict: Verdict }
export interface SearchIndex { meta: Meta; tokens: SearchToken[] }
