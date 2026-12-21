export type Exchange = 'HOSE' | 'HNX' | 'UPCoM';
export type MarketRegime = 'Uptrend' | 'Sideway' | 'Downtrend';
export type GoldenWindow = 'PRE_MARKET' | 'POST_MARKET';
export type WatchlistBucket = 'BUY_READY' | 'WATCH' | 'RISK_ALERT';
export type FundamentalType = 'BANK' | 'NON_FINANCIAL';
export type StockGroup = 'VN30' | 'MIDCAP';

export type NavTab =
  | 'overview'
  | 'macro'
  | 'flow'
  | 'fundamental'
  | 'screener'
  | 'portfolio'
  | 'wealth'
  | 'blueprint';

export interface MacroIndicator {
  id: string;
  name: string;
  category: 'VN_MONETARY' | 'FX_CREDIT' | 'GLOBAL';
  value: string;
  delta: string;
  direction: 'positive' | 'neutral' | 'negative';
  impactNote: string;
  source: string;
  updatedAt: string;
  history: { label: string; value: number }[];
}

export interface VnIndexSession {
  date: string;
  vnIndex: number;
  vn30: number;
  changePct: number;
  valueBilVnd: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  pctAboveMa20: number;
  pctAboveMa50: number;
  eventTag?: 'DISTRIBUTION' | 'FTD' | 'PULLBACK';
  eventNote?: string;
}

export interface SmartMoneySession {
  date: string;
  foreignNetBil: number;
  propNetBil: number;
  putThroughBil: number;
  topForeignBuy: string;
  topForeignSell: string;
}

export interface SectorRsRecord {
  id: string;
  sector: string;
  rs1M: number;
  rs3M: number;
  rsRank: number;
  change1W: number;
  change1M: number;
  foreignNet5dBil: number;
  propNet5dBil: number;
  pctAboveMa20: number;
  waveStage: 'Tích lũy' | 'Dẫn dắt' | 'Mở rộng' | 'Phân phối';
  leaders: string[];
}

export interface NonFinancialFundamentals {
  revGrowthYoY: number;
  npatGrowthYoY: number;
  grossMargin: number;
  grossMarginDelta: number;
  roe: number;
  pe: number;
  pb: number;
  debtToEquity: number;
  cfoToNpat: number;
  inventoryYoY: number;
  receivablesYoY: number;
  customerAdvancesYoY: number;
  quarterlyNpat: { quarter: string; npatBil: number; revBil: number }[];
}

export interface BankFundamentals {
  creditGrowthYoY: number;
  npatGrowthYoY: number;
  nim: number;
  nimDelta: number;
  casa: number;
  casaDelta: number;
  nplRatio: number;
  llrRatio: number;
  roe: number;
  pb: number;
  pb5yAvg: number;
  quarterlyNpat: { quarter: string; npatBil: number; toiBil: number }[];
}

export interface StockRecord {
  ticker: string;
  name: string;
  exchange: Exchange;
  group: StockGroup;
  sector: string;
  fundamentalType: FundamentalType;
  price: number;
  refPrice: number;
  changePct: number;
  avgVal20dBil: number;
  volRatio20d: number;
  aboveMa20: boolean;
  aboveMa50: boolean;
  rs3M: number;
  basePattern: string;
  pivotPrice: number;
  stopLossRef: number;
  foreignNet5dBil: number;
  propNet5dBil: number;
  marginRatio: number;
  riskFlags: string[];
  sectorScoreRaw: number; // 0..100 normalized
  fundamentalScoreRaw: number; // 0..100 normalized
  technicalScoreRaw: number; // 0..100 normalized
  nonFinancial?: NonFinancialFundamentals;
  bank?: BankFundamentals;
}

export interface ScoredStock extends StockRecord {
  macroPoints: number;
  sectorPoints: number;
  fundamentalPoints: number;
  technicalPoints: number;
  totalScore: number;
  classification: WatchlistBucket;
  distanceToStopPct: number;
  bandStatus: 'CEILING' | 'FLOOR' | 'NORMAL';
}

export interface CorporateEvent {
  id: string;
  date: string;
  ticker: string;
  exchange: Exchange;
  type: 'GDKHQ' | 'CO_TUC' | 'PHAT_HANH' | 'DHDCD' | 'NOI_BO';
  title: string;
  detail: string;
  impact: 'Tích cực' | 'Trung tính' | 'Cần lưu ý';
}

export interface UserRiskSettings {
  ownerId: string;
  cashNav: number;
  marginLimit: number;
  marginInterestRate: number;
  buyFeeRate: number;
  sellFeeRate: number;
  sellTaxRate: number;
  callMarginThreshold: number;
  forceSellThreshold: number;
  maxSingleStockPct: number;
  maxSectorPct: number;
  weightMacro: number;
  weightSector: number;
  weightFundamental: number;
  weightTechnical: number;
}

export interface PortfolioPosition {
  id: string;
  ownerId: string;
  ticker: string;
  exchange: Exchange;
  sector: string;
  shares: number;
  avgPrice: number;
  buyDate: string;
  stopLoss: number;
  targetPrice: number;
  marginRatio: number;
  thesis: string;
}

export interface TradeJournalEntry {
  id: string;
  ownerId: string;
  ticker: string;
  exchange: Exchange;
  sector: string;
  side: 'BUY' | 'SELL';
  tradeDate: string;
  price: number;
  shares: number;
  feeVnd: number;
  taxVnd: number;
  marginInterestVnd: number;
  realizedPnlVnd: number;
  rMultiple: number;
  marketRegime: MarketRegime;
  reason: string;
  lesson: string;
}

export interface WatchlistItem {
  id: string;
  ownerId: string;
  ticker: string;
  bucket: WatchlistBucket;
  pivotPrice: number;
  stopLossPrice: number;
  note: string;
}

export interface EquityCurvePoint {
  month: string;
  portfolioPct: number;
  vnIndexPct: number;
}

export type AssetClass = 'STOCK' | 'FUND' | 'GOLD' | 'CASH';
export type AssetPlatform = 'VPS' | 'SSI' | 'ZALOPAY' | 'TCBS' | 'PHYSICAL_GOLD' | 'OTHER';
export type AssetUnit = 'CP' | 'CCQ' | 'CHI' | 'LUONG' | 'VND';

export interface WealthAsset {
  id: string;
  ownerId: string;
  assetClass: AssetClass;
  platform: AssetPlatform;
  code: string;
  name: string;
  unit: AssetUnit;
  quantity: number;
  avgBuyPrice: number;
  buyDate: string;
  manualPrice: number;
  note: string;
}

export interface LiveFundQuote {
  code: string;
  internalCode: string;
  name: string;
  nav: number;
  changePct: number;
  return1M: number;
  return12M: number;
  issuer: string;
  fundType: string;
}

export interface LiveGoldSnapshot {
  spotUsdPerOz: number;
  changePct: number;
  usdVnd: number;
  worldVndPerLuong: number;
  worldVndPerChi: number;
  sjcVndPerLuong: number;
  sjcVndPerChi: number;
  ring9999VndPerLuong: number;
  ring9999VndPerChi: number;
  source: string;
  pricingNote: string;
}

export interface WealthLivePrices {
  fetchedAt: string;
  sources: string[];
  funds: Record<string, LiveFundQuote>;
  fundList: LiveFundQuote[];
  stocks: Record<string, { price: number; changePct: number; lastDate: string }>;
  gold: LiveGoldSnapshot;
}

export type AiReviewMode = 'ANALYZE' | 'CRITIQUE' | 'STRESS_TEST';

export interface AiCritiqueItem {
  title: string;
  severity: 'CAO' | 'TRUNG_BINH' | 'LUU_Y';
  counterArgument: string;
  blindSpot: string;
  disciplineAction: string;
}

export interface AiStressScenario {
  scenario: string;
  estimatedImpact: string;
  defenseChecklist: string;
}

export interface AiWealthReviewResponse {
  generatedAt: string;
  mode: AiReviewMode;
  headline: string;
  overallAssessment: string;
  riskLevel: 'THAP' | 'TRUNG_BINH' | 'CAO' | 'RAT_CAO';
  diversificationScore: number;
  strengths: string[];
  critiques: AiCritiqueItem[];
  platformAndLiquidityNote: string;
  stressScenarios: AiStressScenario[];
  directAnswer: string;
}

