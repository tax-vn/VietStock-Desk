// Runtime-agnostic Trusted Vietnamese Financial News Aggregator & Scoring Engine
// Compatible with both Node.js (server.ts) and Cloudflare Workers (worker.ts)

import {
  FORCE_COOLDOWN_MS,
  fetchVndirectHistory,
  fetchVndirectSymbolInfo,
  roundToStep,
} from './marketWealth.ts';

const TRUSTED_NEWS_FEEDS: Array<{ name: string; category: string; url: string }> = [
  { name: 'CafeF', category: 'Chứng khoán', url: 'https://cafef.vn/thi-truong-chung-khoan.rss' },
  { name: 'CafeF', category: 'Doanh nghiệp', url: 'https://cafef.vn/doanh-nghiep.rss' },
  { name: 'CafeF', category: 'Tài chính - NH', url: 'https://cafef.vn/tai-chinh-ngan-hang.rss' },
  { name: 'Vietstock', category: 'Cổ phiếu', url: 'https://vietstock.vn/830/chung-khoan/co-phieu.rss' },
  { name: 'VnEconomy', category: 'Chứng khoán', url: 'https://vneconomy.vn/chung-khoan.rss' },
  { name: 'VnExpress', category: 'Kinh doanh', url: 'https://vnexpress.net/rss/kinh-doanh.rss' },
];

const TRACKED_SECTORS = [
  'Ngân hàng',
  'Chứng khoán',
  'Thép & Vật liệu',
  'Bán lẻ & Tiêu dùng',
  'Công nghệ & Viễn thông',
  'Xuất khẩu',
  'Đầu tư công',
  'Dầu khí & Hàng không',
  'Bất động sản',
] as const;

const SECTOR_KEYWORDS: Record<string, string[]> = {
  'Ngân hàng': [
    'ngân hàng', 'tín dụng', 'lãi suất', 'nim', 'casa', 'nợ xấu', 'nhnn', 'ngân hàng nhà nước',
    'vietcombank', 'vietinbank', 'bidv', 'techcombank', 'mbbank', 'vpbank', 'sacombank', 'hdbank', 'acb', 'lpbank', 'tpbank', 'shb', 'seabank', 'vib',
  ],
  'Chứng khoán': [
    'chứng khoán', 'vn-index', 'vnindex', 'hose', 'hnx', 'krx', 'nâng hạng', 'ftse', 'msci', 'margin', 'thanh khoản',
    'khối ngoại', 'tự doanh', 'môi giới', 'ssi', 'tcbs', 'tcx', 'vndirect', 'hsc', 'vcsc', 'mbs', 'fts', 'vix',
  ],
  'Thép & Vật liệu': [
    'thép', 'hòa phát', 'hoa phat', 'hrc', 'tôn mạ', 'nam kim', 'hoa sen', 'quặng sắt', 'chống bán phá giá', 'xi măng', 'vật liệu xây dựng', 'dung quất', 'cao su việt nam', 'gvr',
  ],
  'Bán lẻ & Tiêu dùng': [
    'bán lẻ', 'tiêu dùng', 'thế giới di động', 'bách hóa xanh', 'fpt retail', 'long châu', 'pnj', 'masan', 'masan consumer', 'vinamilk', 'sabeco', 'vincom retail', 'vinpearl', 'sức mua', 'chăn nuôi', 'giá heo',
  ],
  'Công nghệ & Viễn thông': [
    'công nghệ', 'viễn thông', 'phần mềm', 'bán dẫn', 'trí tuệ nhân tạo', 'ai factory', 'chuyển đổi số', 'fpt', 'cmg', 'elc', 'ctr', 'viettel',
  ],
  'Xuất khẩu': [
    'xuất khẩu', 'thủy sản', 'cá tra', 'tôm', 'dệt may', 'gỗ', 'vĩnh hoàn', 'cảng biển', 'vận tải biển', 'logistics', 'giá cước', 'kim ngạch', 'gemadept', 'hải an',
  ],
  'Đầu tư công': [
    'đầu tư công', 'hạ tầng', 'cao tốc', 'sân bay', 'long thành', 'xây lắp', 'trúng thầu', 'coteccons', 'vinaconex', 'đèo cả', 'giải ngân vốn', 'đường sắt',
  ],
  'Dầu khí & Hàng không': [
    'dầu khí', 'giá dầu', 'brent', 'lô b', 'ô môn', 'lọc dầu', 'bình sơn', 'petrolimex', 'pv gas', 'hàng không', 'vietnam airlines', 'vietjet', 'acv', 'sân bay', 'khách quốc tế',
  ],
  'Bất động sản': [
    'bất động sản', 'nhà ở', 'chung cư', 'đất nền', 'khu công nghiệp', 'bđs', 'vinhomes', 'vingroup', 'khang điền', 'đất xanh', 'phát đạt', 'nam long', 'novaland', 'gỡ vướng pháp lý', 'trái phiếu bđs',
  ],
};

const TRACKED_TICKER_SET = new Set([
  // Full 30 official HOSE VN30 constituents
  'ACB', 'BID', 'BSR', 'CTG', 'FPT', 'GAS', 'GVR', 'HDB', 'HPG', 'LPB',
  'MBB', 'MCH', 'MSN', 'MWG', 'SAB', 'SHB', 'SSB', 'SSI', 'STB', 'TCB',
  'TCX', 'VCB', 'VHM', 'VIB', 'VIC', 'VJC', 'VNM', 'VPB', 'VPL', 'VRE',
  // Built-in Midcap & popular liquid tickers
  'MBS', 'FTS', 'VHC', 'CTD', 'PVS', 'ACV', 'NKG', 'KDH', 'DXG', 'PDR',
  'TPB', 'VCI', 'HCM', 'VND', 'SHS', 'VIX', 'HSG', 'FRT', 'DGW', 'PNJ',
  'DBC', 'ANV', 'TNG', 'GMD', 'HAH', 'HHV', 'VCG', 'LCG', 'PC1', 'PVD',
  'PLX', 'PVT', 'HVN', 'NLG', 'DIG', 'NVL', 'SZC', 'KBC', 'IDC',
]);

const TICKER_COMPANY_ALIASES: Record<string, string> = {
  'hòa phát': 'HPG',
  'hoa phat': 'HPG',
  'vietcombank': 'VCB',
  'vietinbank': 'CTG',
  'techcombank': 'TCB',
  'mbbank': 'MBB',
  'mb bank': 'MBB',
  'thế giới di động': 'MWG',
  'bách hóa xanh': 'MWG',
  'vĩnh hoàn': 'VHC',
  'coteccons': 'CTD',
  'nam kim': 'NKG',
  'hoa sen': 'HSG',
  'khang điền': 'KDH',
  'đất xanh': 'DXG',
  'phát đạt': 'PDR',
  'vinhomes': 'VHM',
  'vingroup': 'VIC',
  'vincom retail': 'VRE',
  'vinpearl': 'VPL',
  'vietnam airlines': 'HVN',
  'vietjet': 'VJC',
  'novaland': 'NVL',
  'vinamilk': 'VNM',
  'masan consumer': 'MCH',
  'hàng tiêu dùng masan': 'MCH',
  'masan': 'MSN',
  'sabeco': 'SAB',
  'cao su việt nam': 'GVR',
  'fpt retail': 'FRT',
  'long châu': 'FRT',
  'lọc hóa dầu bình sơn': 'BSR',
  'pv gas': 'GAS',
  'petrolimex': 'PLX',
  'gemadept': 'GMD',
  'sacombank': 'STB',
  'vpbank': 'VPB',
  'hdbank': 'HDB',
  'lpbank': 'LPB',
  'seabank': 'SSB',
  'tcbs': 'TCX',
  'chứng khoán kỹ thương': 'TCX',
  'bidv': 'BID',
};

const POSITIVE_NEWS_RULES: Array<{ phrase: string; weight: number; label: string }> = [
  { phrase: 'lãi kỷ lục', weight: 4, label: 'Lãi kỷ lục' },
  { phrase: 'vượt kế hoạch', weight: 3, label: 'Vượt kế hoạch' },
  { phrase: 'tăng trưởng mạnh', weight: 3, label: 'Tăng trưởng mạnh' },
  { phrase: 'lợi nhuận tăng', weight: 3, label: 'Lợi nhuận tăng' },
  { phrase: 'doanh thu tăng', weight: 2, label: 'Doanh thu tăng' },
  { phrase: 'chia cổ tức', weight: 2, label: 'Chia cổ tức' },
  { phrase: 'nâng hạng', weight: 4, label: 'Kỳ vọng nâng hạng' },
  { phrase: 'krx', weight: 3, label: 'Hệ thống KRX' },
  { phrase: 'mua ròng', weight: 3, label: 'Dòng tiền mua ròng' },
  { phrase: 'trúng thầu', weight: 3, label: 'Trúng thầu mới' },
  { phrase: 'giải ngân', weight: 2, label: 'Đẩy mạnh giải ngân' },
  { phrase: 'phục hồi', weight: 2, label: 'Đà phục hồi' },
  { phrase: 'bứt phá', weight: 2, label: 'Bứt phá' },
  { phrase: 'khởi sắc', weight: 2, label: 'Khởi sắc' },
  { phrase: 'tăng tốc', weight: 2, label: 'Tăng tốc' },
  { phrase: 'tích cực', weight: 2, label: 'Tín hiệu tích cực' },
  { phrase: 'gỡ vướng', weight: 3, label: 'Gỡ vướng pháp lý' },
  { phrase: 'room tín dụng', weight: 2, label: 'Nới room tín dụng' },
  { phrase: 'chống bán phá giá', weight: 3, label: 'Thuế phòng vệ thương mại' },
  { phrase: 'hưởng lợi', weight: 2, label: 'Hưởng lợi chính sách' },
  { phrase: 'đột biến', weight: 2, label: 'Tăng trưởng đột biến' },
  { phrase: 'mở rộng', weight: 1, label: 'Mở rộng quy mô' },
  { phrase: 'tăng trần', weight: 2, label: 'Sức cầu mạnh' },
  { phrase: 'phê duyệt', weight: 2, label: 'Được phê duyệt dự án' },
];

const NEGATIVE_NEWS_RULES: Array<{ phrase: string; weight: number; label: string }> = [
  { phrase: 'thua lỗ', weight: -4, label: 'Báo lỗ' },
  { phrase: 'lỗ ròng', weight: -4, label: 'Lỗ ròng' },
  { phrase: 'lợi nhuận giảm', weight: -3, label: 'Lợi nhuận suy giảm' },
  { phrase: 'bán ròng mạnh', weight: -3, label: 'Áp lực bán ròng' },
  { phrase: 'bán ròng', weight: -2, label: 'Khối ngoại bán ròng' },
  { phrase: 'nợ xấu tăng', weight: -3, label: 'Nợ xấu gia tăng' },
  { phrase: 'nợ xấu', weight: -2, label: 'Áp lực nợ xấu' },
  { phrase: 'xử phạt', weight: -3, label: 'Bị xử phạt' },
  { phrase: 'vi phạm', weight: -3, label: 'Cảnh báo vi phạm' },
  { phrase: 'hủy niêm yết', weight: -5, label: 'Nguy cơ hủy niêm yết' },
  { phrase: 'cảnh báo', weight: -2, label: 'Diện cảnh báo' },
  { phrase: 'kiểm soát', weight: -2, label: 'Diện kiểm soát' },
  { phrase: 'cắt margin', weight: -3, label: 'Cắt margin' },
  { phrase: 'chậm trả', weight: -4, label: 'Chậm trả trái phiếu/nợ' },
  { phrase: 'khởi tố', weight: -5, label: 'Rủi ro pháp lý nghiêm trọng' },
  { phrase: 'áp thuế', weight: -3, label: 'Rủi ro thuế quan' },
  { phrase: 'giảm sâu', weight: -3, label: 'Áp lực giảm sâu' },
  { phrase: 'giảm mạnh', weight: -2, label: 'Suy giảm mạnh' },
  { phrase: 'lao dốc', weight: -3, label: 'Giá/KĐ lao dốc' },
  { phrase: 'bán tháo', weight: -3, label: 'Áp lực bán tháo' },
  { phrase: 'tỷ giá tăng nóng', weight: -3, label: 'Áp lực tỷ giá' },
  { phrase: 'điều chỉnh mạnh', weight: -2, label: 'Rủi ro điều chỉnh' },
  { phrase: 'sụt giảm', weight: -2, label: 'Sụt giảm' },
  { phrase: 'phát hành thêm', weight: -1, label: 'Pha loãng cổ phiếu' },
];

export interface LiveNewsArticleServer {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  sourceCategory: string;
  publishedAt: string;
  sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
  sentimentScore: number;
  impactLevel: 'CAO' | 'TRUNG_BINH' | 'THAP';
  sectors: string[];
  tickers: string[];
  matchedSignals: string[];
}

export interface SectorNewsImpactServer {
  sector: string;
  newsCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  sentimentScore: number;
  scoreDelta: number;
  signalLabel: 'Hưởng lợi tin tức' | 'Trung tính' | 'Áp lực tin xấu';
  topHeadlines: string[];
}

export interface TickerNewsImpactServer {
  ticker: string;
  newsCount: number;
  sentimentScore: number;
  scoreDelta: number;
  headlines: string[];
}

export interface LiveNewsSnapshotServer {
  fetchedAt: string;
  sources: Array<{ name: string; count: number; status: 'OK' | 'ERROR' }>;
  totalArticles: number;
  marketSentimentScore: number;
  articles: LiveNewsArticleServer[];
  sectorImpacts: Record<string, SectorNewsImpactServer>;
  tickerImpacts: Record<string, TickerNewsImpactServer>;
}

export interface TickerTrustedNewsPayload {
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
  sentimentScore: number;
  scoreDelta: number;
  signalLabel: 'Hưởng lợi tin tức' | 'Trung tính' | 'Áp lực tin xấu';
  articles: LiveNewsArticleServer[];
}

const NEWS_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedNewsSnapshot: LiveNewsSnapshotServer | null = null;
let lastNewsFetchedMs = 0;
let inflightNewsSnapshot: Promise<LiveNewsSnapshotServer> | null = null;

const tickerNewsCache = new Map<
  string,
  { fetchedAtMs: number; payload: TickerTrustedNewsPayload }
>();

function toBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

function analyzeNewsItem(
  rawTitle: string,
  rawSummary: string,
  link: string,
  source: string,
  sourceCategory: string,
  pubDateStr: string
): LiveNewsArticleServer {
  const title = decodeHtmlEntities(rawTitle);
  const summary = decodeHtmlEntities(rawSummary).slice(0, 260);
  const combinedRaw = `${title} ${summary}`;
  const combinedLower = combinedRaw.toLowerCase();

  const tickerSet = new Set<string>();
  const upperMatches = combinedRaw.match(/\b[A-Z]{3}\b/g) || [];
  for (const token of upperMatches) {
    if (TRACKED_TICKER_SET.has(token)) {
      tickerSet.add(token);
    }
  }
  for (const [alias, ticker] of Object.entries(TICKER_COMPANY_ALIASES)) {
    if (combinedLower.includes(alias)) {
      tickerSet.add(ticker);
    }
  }

  const sectorSet = new Set<string>();
  for (const sector of TRACKED_SECTORS) {
    const kws = SECTOR_KEYWORDS[sector] || [];
    if (kws.some((kw) => combinedLower.includes(kw))) {
      sectorSet.add(sector);
    }
  }

  let score = 0;
  const signals: string[] = [];
  for (const rule of POSITIVE_NEWS_RULES) {
    if (combinedLower.includes(rule.phrase)) {
      score += rule.weight;
      if (signals.length < 4) signals.push(`+${rule.label}`);
    }
  }
  for (const rule of NEGATIVE_NEWS_RULES) {
    if (combinedLower.includes(rule.phrase)) {
      score += rule.weight;
      if (signals.length < 4) signals.push(`-${rule.label}`);
    }
  }

  const clampedScore = Math.max(-10, Math.min(10, score));
  const sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' =
    clampedScore >= 2 ? 'POSITIVE' : clampedScore <= -2 ? 'NEGATIVE' : 'NEUTRAL';
  const absScore = Math.abs(clampedScore);
  const impactLevel: 'CAO' | 'TRUNG_BINH' | 'THAP' =
    absScore >= 5 || (absScore >= 3 && tickerSet.size > 0)
      ? 'CAO'
      : absScore >= 2 || sectorSet.size > 0
        ? 'TRUNG_BINH'
        : 'THAP';

  const parsedDate = new Date(pubDateStr);
  const publishedAt = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();

  const safeLink = /^https?:\/\//i.test(link) ? link : '';
  const id = toBase64Utf8(`${source}:${title.slice(0, 60)}`).slice(0, 20);

  return {
    id,
    title,
    summary,
    link: safeLink,
    source,
    sourceCategory,
    publishedAt,
    sentiment,
    sentimentScore: clampedScore,
    impactLevel,
    sectors: sectorSet.size > 0 ? Array.from(sectorSet) : ['Vĩ mô & Thị trường'],
    tickers: Array.from(tickerSet).slice(0, 6),
    matchedSignals: signals,
  };
}

async function buildLiveNewsSnapshot(): Promise<LiveNewsSnapshotServer> {
  const feedResults = await Promise.all(
    TRUSTED_NEWS_FEEDS.map(async (feed) => {
      try {
        const resp = await fetch(feed.url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; VietStockDeskBot/1.0)',
            Accept: 'application/rss+xml, application/xml, text/xml, */*',
          },
          signal: AbortSignal.timeout(6500),
        });
        if (!resp.ok) {
          return { feed, status: 'ERROR' as const, items: [] as LiveNewsArticleServer[] };
        }
        const xml = await resp.text();
        const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
        const parsed = itemMatches
          .slice(0, 22)
          .map((block) => {
            const title = extractXmlTag(block, 'title');
            const description = extractXmlTag(block, 'description');
            const link = decodeHtmlEntities(extractXmlTag(block, 'link'));
            const pubDate = extractXmlTag(block, 'pubDate');
            return analyzeNewsItem(title, description, link, feed.name, feed.category, pubDate);
          })
          .filter((item) => item.title.length >= 12);
        return { feed, status: 'OK' as const, items: parsed };
      } catch {
        return { feed, status: 'ERROR' as const, items: [] as LiveNewsArticleServer[] };
      }
    })
  );

  const sources = feedResults.map((r) => ({
    name: `${r.feed.name} (${r.feed.category})`,
    count: r.items.length,
    status: r.status,
  }));

  const seenTitles = new Set<string>();
  const allArticles: LiveNewsArticleServer[] = [];
  for (const resItem of feedResults) {
    for (const art of resItem.items) {
      const key = art.title.toLowerCase().replace(/[^a-z0-9\u00C0-\u1EF9]/g, '').slice(0, 60);
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      allArticles.push(art);
    }
  }

  allArticles.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const articles = allArticles.slice(0, 70);

  const sectorImpacts: Record<string, SectorNewsImpactServer> = {};
  for (const sector of TRACKED_SECTORS) {
    const matched = articles.filter((a) => a.sectors.includes(sector));
    const positiveCount = matched.filter((a) => a.sentiment === 'POSITIVE').length;
    const negativeCount = matched.filter((a) => a.sentiment === 'NEGATIVE').length;
    const neutralCount = matched.length - positiveCount - negativeCount;

    const rawSum = matched.reduce((acc, a) => acc + a.sentimentScore, 0);
    const sentimentScore =
      matched.length > 0
        ? Math.max(-100, Math.min(100, Math.round((rawSum / (matched.length * 4.5)) * 100)))
        : 0;
    const scoreDelta = Math.max(-6, Math.min(6, Math.round(sentimentScore / 18)));
    const signalLabel: SectorNewsImpactServer['signalLabel'] =
      scoreDelta >= 2
        ? 'Hưởng lợi tin tức'
        : scoreDelta <= -2
          ? 'Áp lực tin xấu'
          : 'Trung tính';

    sectorImpacts[sector] = {
      sector,
      newsCount: matched.length,
      positiveCount,
      negativeCount,
      neutralCount,
      sentimentScore,
      scoreDelta,
      signalLabel,
      topHeadlines: matched.slice(0, 4).map((a) => a.title),
    };
  }

  const tickerBuckets = new Map<string, LiveNewsArticleServer[]>();
  for (const art of articles) {
    for (const ticker of art.tickers) {
      const list = tickerBuckets.get(ticker) || [];
      list.push(art);
      tickerBuckets.set(ticker, list);
    }
  }
  const tickerImpacts: Record<string, TickerNewsImpactServer> = {};
  for (const [ticker, list] of tickerBuckets.entries()) {
    const rawSum = list.reduce((acc, a) => acc + a.sentimentScore, 0);
    const sentimentScore = Math.max(
      -100,
      Math.min(100, Math.round((rawSum / (list.length * 4)) * 100))
    );
    const scoreDelta = Math.max(-5, Math.min(5, Math.round(sentimentScore / 20)));
    tickerImpacts[ticker] = {
      ticker,
      newsCount: list.length,
      sentimentScore,
      scoreDelta,
      headlines: list.slice(0, 3).map((a) => a.title),
    };
  }

  const totalRawSentiment = articles.reduce((acc, a) => acc + a.sentimentScore, 0);
  const marketSentimentScore =
    articles.length > 0
      ? Math.max(-100, Math.min(100, Math.round((totalRawSentiment / (articles.length * 3.5)) * 100)))
      : 0;

  return {
    fetchedAt: new Date().toISOString(),
    sources,
    totalArticles: articles.length,
    marketSentimentScore,
    articles,
    sectorImpacts,
    tickerImpacts,
  };
}

export async function getLiveNewsSnapshot(force = false): Promise<LiveNewsSnapshotServer> {
  const now = Date.now();
  if (!force && cachedNewsSnapshot && now - lastNewsFetchedMs < NEWS_CACHE_TTL_MS) {
    return cachedNewsSnapshot;
  }
  if (force && cachedNewsSnapshot && now - lastNewsFetchedMs < FORCE_COOLDOWN_MS) {
    return cachedNewsSnapshot;
  }
  if (inflightNewsSnapshot) return inflightNewsSnapshot;

  inflightNewsSnapshot = buildLiveNewsSnapshot()
    .then((snap) => {
      cachedNewsSnapshot = snap;
      lastNewsFetchedMs = Date.now();
      return snap;
    })
    .finally(() => {
      inflightNewsSnapshot = null;
    });

  return inflightNewsSnapshot;
}

export async function fetchTickerTrustedNews(
  ticker: string,
  force = false
): Promise<TickerTrustedNewsPayload> {
  const cleanTicker = ticker.toUpperCase().trim();
  const now = Date.now();
  const cached = tickerNewsCache.get(cleanTicker);
  if (!force && cached && now - cached.fetchedAtMs < NEWS_CACHE_TTL_MS) {
    return cached.payload;
  }

  const [info, hist, liveFeed] = await Promise.all([
    fetchVndirectSymbolInfo(cleanTicker),
    fetchVndirectHistory(cleanTicker, 20),
    getLiveNewsSnapshot(false),
  ]);

  const companyName = info?.name || cleanTicker;
  const exchange = info?.exchange || 'HOSE';
  let price = 0;
  let changePct = 0;
  if (hist && hist.c && hist.c.length >= 2) {
    const n = hist.c.length;
    const lastK = hist.c[n - 1];
    const prevK = hist.c[n - 2];
    price = roundToStep(lastK * 1000);
    changePct = prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0;
  }

  const matchedFromFeeds = liveFeed.articles.filter(
    (a) => a.tickers.includes(cleanTicker) || new RegExp(`\\b${cleanTicker}\\b`).test(a.title)
  );

  const trustedDomains =
    'site:cafef.vn OR site:vietstock.vn OR site:vneconomy.vn OR site:vnexpress.net OR site:tinnhanhchungkhoan.vn OR site:baodautu.vn';
  const q = encodeURIComponent(`(cổ phiếu ${cleanTicker} OR "${cleanTicker}") (${trustedDomains})`);
  const gnUrl = `https://news.google.com/rss/search?q=${q}&hl=vi&gl=VN&ceid=VN:vi`;

  let gnArticles: LiveNewsArticleServer[] = [];
  try {
    const resp = await fetch(gnUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; VietStockDeskBot/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (resp.ok) {
      const xml = await resp.text();
      const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
      gnArticles = itemMatches
        .slice(0, 22)
        .map((block) => {
          const rawTitle = extractXmlTag(block, 'title');
          const rawDesc = extractXmlTag(block, 'description');
          const link = decodeHtmlEntities(extractXmlTag(block, 'link'));
          const pubDate = extractXmlTag(block, 'pubDate');
          const sourceTag = decodeHtmlEntities(extractXmlTag(block, 'source')) || 'Báo Tài chính VN';
          const cleanTitle = decodeHtmlEntities(rawTitle).replace(/\s+-\s+[^-]+$/, '').trim();
          const art = analyzeNewsItem(
            cleanTitle,
            rawDesc,
            link,
            sourceTag,
            `Mã ${cleanTicker}`,
            pubDate
          );
          if (!art.tickers.includes(cleanTicker)) {
            art.tickers = [cleanTicker, ...art.tickers].slice(0, 6);
          }
          return art;
        })
        .filter((a) => a.title.length >= 12);
    }
  } catch {
    // Keep matchedFromFeeds if Google News RSS temporarily times out
  }

  const seen = new Set<string>();
  const merged: LiveNewsArticleServer[] = [];
  for (const art of [...matchedFromFeeds, ...gnArticles]) {
    const key = art.title.toLowerCase().replace(/[^a-z0-9\u00C0-\u1EF9]/g, '').slice(0, 55);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(art);
  }
  merged.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const articles = merged.slice(0, 25);

  const positiveCount = articles.filter((a) => a.sentiment === 'POSITIVE').length;
  const negativeCount = articles.filter((a) => a.sentiment === 'NEGATIVE').length;
  const neutralCount = articles.length - positiveCount - negativeCount;
  const rawSum = articles.reduce((acc, a) => acc + a.sentimentScore, 0);
  const sentimentScore =
    articles.length > 0
      ? Math.max(-100, Math.min(100, Math.round((rawSum / (articles.length * 4)) * 100)))
      : 0;
  const scoreDelta = Math.max(-6, Math.min(6, Math.round(sentimentScore / 18)));
  const signalLabel: TickerTrustedNewsPayload['signalLabel'] =
    scoreDelta >= 2
      ? 'Hưởng lợi tin tức'
      : scoreDelta <= -2
        ? 'Áp lực tin xấu'
        : 'Trung tính';

  const payload: TickerTrustedNewsPayload = {
    ticker: cleanTicker,
    companyName,
    exchange,
    price,
    changePct,
    fetchedAt: new Date().toISOString(),
    newsCount: articles.length,
    positiveCount,
    negativeCount,
    neutralCount,
    sentimentScore,
    scoreDelta,
    signalLabel,
    articles,
  };

  tickerNewsCache.set(cleanTicker, { fetchedAtMs: Date.now(), payload });
  return payload;
}
