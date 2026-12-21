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
  | 'news'
  | 'fundamental'
  | 'screener'
  | 'portfolio'
  | 'wealth'
  | 'guide'
  | 'ai-access'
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
  isCustom?: boolean;
}

export interface ScoredStock extends StockRecord {
  macroPoints: number;
  sectorPoints: number;
  fundamentalPoints: number;
  technicalPoints: number;
  newsPoints: number;
  newsCount: number;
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
export type AssetTransactionType = 'BUY' | 'SELL';

export interface WealthAsset {
  id: string;
  ownerId: string;
  transactionType?: AssetTransactionType;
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
  sjcSellVndPerLuong: number;
  sjcVndPerChi: number;
  sjcSellVndPerChi: number;
  ring9999VndPerLuong: number;
  ring9999SellVndPerLuong: number;
  ring9999VndPerChi: number;
  ring9999SellVndPerChi: number;
  domesticUpdatedAt: string;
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

export type AiReviewMode = 'ANALYZE' | 'CRITIQUE' | 'STRESS_TEST' | 'ACTION_PLAN';

export type AiAssetActionStance =
  | 'MUA_THEM_TICH_LUY'
  | 'TRUNG_BINH_GIA_CO_DIEU_KIEN'
  | 'NAM_GIU_THEO_DOI'
  | 'CHOT_LOI_TUNG_PHAN'
  | 'CO_CAU_CAT_LO';

export interface AiAssetActionPlan {
  code: string;
  assetClass: string;
  currentPnlPct: number;
  weightPct: number;
  stance: AiAssetActionStance;
  actionLabel: string;
  accumulateZone: string;
  takeProfitZone: string;
  stopLossOrCutZone: string;
  positionSizingNote: string;
  rationale: string;
}

export interface AiPortfolioStatistics {
  winnerCount: number;
  loserCount: number;
  maxConcentrationCode: string;
  maxConcentrationPct: number;
  deepLossAlertCount: number;
  summaryNote: string;
}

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
  portfolioStats?: AiPortfolioStatistics;
  assetActionPlans?: AiAssetActionPlan[];
  strengths: string[];
  critiques: AiCritiqueItem[];
  platformAndLiquidityNote: string;
  stressScenarios: AiStressScenario[];
  directAnswer: string;
}

export type AiScreenerStyle = 'SECTOR_WAVE' | 'GROWTH_VAS' | 'DEFENSIVE_VALUE';

export interface AiScreenerSuggestedStock {
  ticker: string;
  sector: string;
  confluenceScore: number;
  priorityLevel: 'UU_TIEN_1' | 'THEO_DOI_SAT' | 'TICH_LUY';
  setupLabel: string;
  thesis: string;
  entryWatchZone: string;
  stopLossZone: string;
  keyRisk: string;
}

export interface AiScreenerResponse {
  generatedAt: string;
  strategyStyle: AiScreenerStyle;
  headline: string;
  marketActionPlan: string;
  suggestedEquityAllocationPct: number;
  topSectors: Array<{ sector: string; reason: string }>;
  suggestedStocks: AiScreenerSuggestedStock[];
  cautionStocks: Array<{ ticker: string; reason: string }>;
  disciplineNote: string;
}

export type NewsSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';

export interface LiveNewsArticle {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  sourceCategory: string;
  publishedAt: string;
  sentiment: NewsSentiment;
  sentimentScore: number; // -10..+10
  impactLevel: 'CAO' | 'TRUNG_BINH' | 'THAP';
  sectors: string[];
  tickers: string[];
  matchedSignals: string[];
}

export interface SectorNewsImpact {
  sector: string;
  newsCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  sentimentScore: number; // -100..+100
  scoreDelta: number; // -8..+8 applied to confluence scoring
  signalLabel: 'Hưởng lợi tin tức' | 'Trung tính' | 'Áp lực tin xấu';
  topHeadlines: string[];
}

export interface TickerNewsImpact {
  ticker: string;
  newsCount: number;
  sentimentScore: number;
  scoreDelta: number; // -6..+6
  headlines: string[];
}

export interface LiveNewsSnapshot {
  fetchedAt: string;
  sources: Array<{ name: string; count: number; status: 'OK' | 'ERROR' }>;
  totalArticles: number;
  marketSentimentScore: number; // -100..+100
  articles: LiveNewsArticle[];
  sectorImpacts: Record<string, SectorNewsImpact>;
  tickerImpacts: Record<string, TickerNewsImpact>;
}

export interface AiNewsSectorStockPick {
  ticker: string;
  confluenceScore: number;
  role: string;
  catalystReason: string;
  watchZone: string;
  stopLossZone: string;
  riskNote: string;
}

export interface AiNewsSectorGroup {
  sector: string;
  stance: 'UU_TIEN_GIAI_NGAN' | 'THEO_DOI_TICH_LUY' | 'THAN_TRONG';
  newsScoreDelta: number;
  newsDriver: string;
  strategyAction: string;
  stocks: AiNewsSectorStockPick[];
}

export interface AiNewsStrategyResponse {
  generatedAt: string;
  headline: string;
  marketBias: 'TICH_CUC' | 'TRUNG_TINH' | 'THAN_TRONG';
  macroNewsDigest: string;
  keyCatalysts: string[];
  keyRisks: string[];
  sectorGroups: AiNewsSectorGroup[];
  disciplineNote: string;
}

export interface TickerNewsResponse {
  ticker: string;
  companyName: string;
  exchange: string;
  price: number;
  changePct: number;
  fetchedAt: string;
  newsCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  sentimentScore: number; // -100..+100
  scoreDelta: number; // -6..+6
  signalLabel: 'Hưởng lợi tin tức' | 'Trung tính' | 'Áp lực tin xấu';
  articles: LiveNewsArticle[];
}

export interface AiTickerNewsBriefResponse {
  generatedAt: string;
  ticker: string;
  companyName: string;
  verdict: 'TICH_CUC_UU_TIEN' | 'THEO_DOI_TICH_LUY' | 'THAN_TRONG';
  newsScoreDelta: number;
  headlineSummary: string;
  catalystDrivers: string[];
  riskWarnings: string[];
  watchZone: string;
  stopLossZone: string;
  actionPlan: string;
  disciplineNote: string;
}

export type AiAccessStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';

export interface AiAccessRecord {
  uid: string;
  email: string;
  displayName: string;
  status: AiAccessStatus;
  requestReason: string;
  adminNote: string;
  approvedBy: string;
  dailyLimit: number;
  monthlyLimit: number;
  usedToday: number;
  usedThisMonth: number;
  totalUsed: number;
  lastUsageDate: string;
  lastUsageMonth: string;
  requestedAtMs: number;
  updatedAtMs: number;
}



