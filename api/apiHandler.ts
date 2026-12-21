// Runtime-agnostic Web-Standards API Router for VietStock Desk
// Runs identically on both Node.js (server.ts) and Cloudflare Workers (worker.ts)

import { GoogleGenAI } from '@google/genai';
import { enforceAndConsumeAiQuota, isPrimaryAdminEmail } from './aiQuotaGuard.ts';
import { verifyFirebaseCaller, type AuthGuardEnv } from './authGuard.ts';
import {
  buildWealthPricesPayload,
  fetchBatchTickerQuotes,
  fetchJsonWithTimeout,
  fetchVndirectHistory,
  fetchVndirectSymbolInfo,
  formatIsoDate,
  getMarketSnapshot,
  roundToStep,
} from './marketWealth.ts';
import { fetchTickerTrustedNews, getLiveNewsSnapshot } from './newsEngine.ts';
import {
  buildScheduledBriefingMessage,
  runScheduledTelegramBriefing,
  type TelegramCronEnv,
} from './telegramCron.ts';

export interface ApiRuntimeEnv extends AuthGuardEnv, TelegramCronEnv {
  GEMINI_API_KEY?: string;
}

const MAX_JSON_BODY_BYTES = 128 * 1024;

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

async function parseJsonBody<T>(
  request: Request
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Dữ liệu gửi lên vượt quá giới hạn 128KB.' }, 413),
    };
  }
  try {
    const rawText = await request.text();
    const byteLength = new TextEncoder().encode(rawText).byteLength;
    if (byteLength > MAX_JSON_BODY_BYTES) {
      return {
        ok: false,
        response: jsonResponse({ error: 'Dữ liệu gửi lên vượt quá giới hạn 128KB.' }, 413),
      };
    }
    if (!rawText.trim()) {
      return { ok: true, data: {} as T };
    }
    return { ok: true, data: JSON.parse(rawText) as T };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'Dữ liệu JSON gửi lên không hợp lệ.' }, 400),
    };
  }
}

function getValidApiKey(env: ApiRuntimeEnv): string | null {
  const key = (env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

const WEALTH_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    overallAssessment: { type: 'string' },
    riskLevel: { type: 'string', enum: ['THAP', 'TRUNG_BINH', 'CAO', 'RAT_CAO'] },
    diversificationScore: { type: 'number' },
    portfolioStats: {
      type: 'object',
      properties: {
        winnerCount: { type: 'number' },
        loserCount: { type: 'number' },
        maxConcentrationCode: { type: 'string' },
        maxConcentrationPct: { type: 'number' },
        deepLossAlertCount: { type: 'number' },
        summaryNote: { type: 'string' },
      },
      required: [
        'winnerCount',
        'loserCount',
        'maxConcentrationCode',
        'maxConcentrationPct',
        'deepLossAlertCount',
        'summaryNote',
      ],
    },
    assetActionPlans: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          assetClass: { type: 'string' },
          currentPnlPct: { type: 'number' },
          weightPct: { type: 'number' },
          stance: {
            type: 'string',
            enum: [
              'MUA_THEM_TICH_LUY',
              'TRUNG_BINH_GIA_CO_DIEU_KIEN',
              'NAM_GIU_THEO_DOI',
              'CHOT_LOI_TUNG_PHAN',
              'CO_CAU_CAT_LO',
            ],
          },
          actionLabel: { type: 'string' },
          accumulateZone: { type: 'string' },
          takeProfitZone: { type: 'string' },
          stopLossOrCutZone: { type: 'string' },
          positionSizingNote: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: [
          'code',
          'assetClass',
          'currentPnlPct',
          'weightPct',
          'stance',
          'actionLabel',
          'accumulateZone',
          'takeProfitZone',
          'stopLossOrCutZone',
          'positionSizingNote',
          'rationale',
        ],
      },
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
    },
    critiques: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['CAO', 'TRUNG_BINH', 'LUU_Y'] },
          counterArgument: { type: 'string' },
          blindSpot: { type: 'string' },
          disciplineAction: { type: 'string' },
        },
        required: ['title', 'severity', 'counterArgument', 'blindSpot', 'disciplineAction'],
      },
    },
    platformAndLiquidityNote: { type: 'string' },
    stressScenarios: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          scenario: { type: 'string' },
          estimatedImpact: { type: 'string' },
          defenseChecklist: { type: 'string' },
        },
        required: ['scenario', 'estimatedImpact', 'defenseChecklist'],
      },
    },
    directAnswer: { type: 'string' },
  },
  required: [
    'headline',
    'overallAssessment',
    'riskLevel',
    'diversificationScore',
    'portfolioStats',
    'assetActionPlans',
    'strengths',
    'critiques',
    'platformAndLiquidityNote',
    'stressScenarios',
    'directAnswer',
  ],
};

const SCREENER_AI_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    marketActionPlan: { type: 'string' },
    suggestedEquityAllocationPct: { type: 'number' },
    topSectors: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sector: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['sector', 'reason'],
      },
    },
    suggestedStocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ticker: { type: 'string' },
          sector: { type: 'string' },
          confluenceScore: { type: 'number' },
          priorityLevel: { type: 'string', enum: ['UU_TIEN_1', 'THEO_DOI_SAT', 'TICH_LUY'] },
          setupLabel: { type: 'string' },
          thesis: { type: 'string' },
          entryWatchZone: { type: 'string' },
          stopLossZone: { type: 'string' },
          keyRisk: { type: 'string' },
        },
        required: [
          'ticker',
          'sector',
          'confluenceScore',
          'priorityLevel',
          'setupLabel',
          'thesis',
          'entryWatchZone',
          'stopLossZone',
          'keyRisk',
        ],
      },
    },
    cautionStocks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ticker: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['ticker', 'reason'],
      },
    },
    disciplineNote: { type: 'string' },
  },
  required: [
    'headline',
    'marketActionPlan',
    'suggestedEquityAllocationPct',
    'topSectors',
    'suggestedStocks',
    'cautionStocks',
    'disciplineNote',
  ],
};

const NEWS_STRATEGY_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    marketBias: { type: 'string', enum: ['TICH_CUC', 'TRUNG_TINH', 'THAN_TRONG'] },
    macroNewsDigest: { type: 'string' },
    keyCatalysts: {
      type: 'array',
      items: { type: 'string' },
    },
    keyRisks: {
      type: 'array',
      items: { type: 'string' },
    },
    sectorGroups: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sector: { type: 'string' },
          stance: {
            type: 'string',
            enum: ['UU_TIEN_GIAI_NGAN', 'THEO_DOI_TICH_LUY', 'THAN_TRONG'],
          },
          newsScoreDelta: { type: 'number' },
          newsDriver: { type: 'string' },
          strategyAction: { type: 'string' },
          stocks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                ticker: { type: 'string' },
                confluenceScore: { type: 'number' },
                role: { type: 'string' },
                catalystReason: { type: 'string' },
                watchZone: { type: 'string' },
                stopLossZone: { type: 'string' },
                riskNote: { type: 'string' },
              },
              required: [
                'ticker',
                'confluenceScore',
                'role',
                'catalystReason',
                'watchZone',
                'stopLossZone',
                'riskNote',
              ],
            },
          },
        },
        required: ['sector', 'stance', 'newsScoreDelta', 'newsDriver', 'strategyAction', 'stocks'],
      },
    },
    disciplineNote: { type: 'string' },
  },
  required: [
    'headline',
    'marketBias',
    'macroNewsDigest',
    'keyCatalysts',
    'keyRisks',
    'sectorGroups',
    'disciplineNote',
  ],
};

const TICKER_NEWS_BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      enum: ['TICH_CUC_UU_TIEN', 'THEO_DOI_TICH_LUY', 'THAN_TRONG'],
    },
    newsScoreDelta: { type: 'number' },
    headlineSummary: { type: 'string' },
    catalystDrivers: { type: 'array', items: { type: 'string' } },
    riskWarnings: { type: 'array', items: { type: 'string' } },
    watchZone: { type: 'string' },
    stopLossZone: { type: 'string' },
    actionPlan: { type: 'string' },
    disciplineNote: { type: 'string' },
  },
  required: [
    'verdict',
    'newsScoreDelta',
    'headlineSummary',
    'catalystDrivers',
    'riskWarnings',
    'watchZone',
    'stopLossZone',
    'actionPlan',
    'disciplineNote',
  ],
};

async function handleWealthReview(request: Request, env: ApiRuntimeEnv): Promise<Response> {
  const apiKey = getValidApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ/Worker. Vui lòng thiết lập khóa trong phần Secrets.',
      },
      503
    );
  }

  const parsedBody = await parseJsonBody<{
    mode?: string;
    userQuestion?: string;
    marketContext?: {
      regime?: string;
      vnIndex?: number;
      usdVnd?: number;
      goldUsdPerOz?: number;
    };
    summary?: {
      totalValueVnd?: number;
      totalCostVnd?: number;
      totalPnlVnd?: number;
      totalPnlPct?: number;
      byAssetClass?: Array<{ label: string; valueVnd: number; pct: number }>;
      byPlatform?: Array<{ label: string; valueVnd: number; pct: number }>;
    };
    assets?: Array<{
      code: string;
      name: string;
      assetClass: string;
      platform: string;
      quantity: number;
      unit: string;
      avgBuyPrice: number;
      currentPrice: number;
      marketValueVnd: number;
      pnlVnd: number;
      pnlPct: number;
      weightPct: number;
      buyDate: string;
      lotCount?: number;
    }>;
  }>(request);

  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  if (!body || !Array.isArray(body.assets) || body.assets.length === 0) {
    return jsonResponse(
      {
        error:
          'Danh mục tài sản đang trống, hãy thêm ít nhất 1 tài sản trước khi phân tích.',
      },
      400
    );
  }

  const mode =
    body.mode === 'CRITIQUE' || body.mode === 'STRESS_TEST' || body.mode === 'ACTION_PLAN'
      ? body.mode
      : 'ANALYZE';
  const userQuestion =
    typeof body.userQuestion === 'string' ? body.userQuestion.trim().slice(0, 400) : '';
  const sanitizedAssets = body.assets.slice(0, 60).map((a) => ({
    code: String(a.code || '').slice(0, 20),
    name: String(a.name || '').slice(0, 80),
    assetClass: String(a.assetClass || '').slice(0, 20),
    platform: String(a.platform || '').slice(0, 30),
    quantity: Number(a.quantity) || 0,
    unit: String(a.unit || '').slice(0, 10),
    avgBuyPrice: Math.round(Number(a.avgBuyPrice) || 0),
    currentPrice: Math.round(Number(a.currentPrice) || 0),
    marketValueVnd: Math.round(Number(a.marketValueVnd) || 0),
    pnlVnd: Math.round(Number(a.pnlVnd) || 0),
    pnlPct: Number((Number(a.pnlPct) || 0).toFixed(2)),
    weightPct: Number((Number(a.weightPct) || 0).toFixed(2)),
    buyDate: String(a.buyDate || '').slice(0, 10),
    lotCount: Math.max(1, Math.round(Number(a.lotCount) || 1)),
  }));

  const modeDirective =
    mode === 'ACTION_PLAN'
      ? 'CHẾ ĐỘ LẬP KỊCH BẢN HÀNH ĐỘNG & XỬ LÝ TỪNG MÃ: Tập trung tối đa vào việc lập thống kê định lượng và xây dựng kịch bản hành động cụ thể cho TỪNG MÃ đang nắm giữ (kịch bản thu mua/tích lũy/trung bình giá có điều kiện, vùng chốt lời từng phần, ngưỡng cắt lỗ hoặc cơ cấu giảm tỷ trọng khi hồi phục, kèm gợi ý tỷ trọng xử lý rõ ràng theo từng mức giá VNĐ thực tế).'
      : mode === 'CRITIQUE'
        ? 'CHẾ ĐỘ PHẢN BIỆN GAY GẮT (DEVIL’S ADVOCATE): Hãy đứng ở góc nhìn đối lập, nghi ngờ mọi giả định lạc quan của chủ tài khoản, chỉ thẳng những điểm mù, rủi ro tập trung, bẫy trung bình giá xuống mù quáng, rủi ro thanh khoản/sàn lưu ký (VPS/SSI/ZaloPay/TCBS) và đề xuất kịch bản xử lý kỷ luật cho từng mã.'
        : mode === 'STRESS_TEST'
          ? 'CHẾ ĐỘ KIỂM TRA SỨC CHỊU ĐỰNG (STRESS TEST): Tập trung lượng hóa tác động của các cú sốc vĩ mô đặc thù Việt Nam (VN-Index giảm 15-20%, tỷ giá USD/VND tăng nóng, lãi suất tăng trở lại, chênh lệch mua-bán vàng SJC giãn rộng) lên tổng tài sản và từng mã đang nắm giữ.'
          : 'CHẾ ĐỘ PHÂN TÍCH TỔNG THỂ & KỊCH BẢN TÁI CÂN BẰNG: Đánh giá toàn diện cấu trúc tổng tài sản (Cổ phiếu, Chứng chỉ quỹ, Vàng vật chất, Tiền mặt), lập thống kê danh mục và gợi ý kịch bản hành động rõ ràng cho từng mã.';

  const systemInstruction = `Bạn là Giám đốc Quản trị Rủi ro & Hoạch định Danh mục Đầu tư cá nhân chuyên sâu tại thị trường Việt Nam.
Nhiệm vụ: Phân tích, thống kê số liệu thực tế và lập kịch bản quản trị vị thế (thu mua / tích lũy / nắm giữ / chốt lời từng phần / cơ cấu cắt lỗ) cho TOÀN BỘ danh mục tài sản của người dùng (gồm Cổ phiếu, Chứng chỉ quỹ mở/ETF tại VPS, SSI, ZaloPay, TCBS và Vàng vật chất).

NGUYÊN TẮC BẮT BUỘC:
1. Trả lời 100% bằng tiếng Việt sắc sảo, thực chiến, trích dẫn đúng số liệu thực tế (Giá TB, Giá TT, % Lãi/Lỗ, Tỷ trọng %) từ danh mục người dùng gửi lên.
2. Trong "portfolioStats": thống kê chính xác số mã đang lãi (winnerCount), số mã đang lỗ (loserCount), mã chiếm tỷ trọng lớn nhất (maxConcentrationCode, maxConcentrationPct), số mã đang lỗ sâu >= 15% cần ưu tiên xử lý (deepLossAlertCount), và nhận xét thống kê ngắn gọn.
3. Trong "assetActionPlans": BẮT BUỘC phải có 1 mục xử lý riêng cho MỖI MÃ trong mảng "chiTietTaiSan" (không bỏ sót mã nào, giữ đúng "code", "currentPnlPct", "weightPct"). Với mỗi mã hãy đưa ra kịch bản định lượng tham khảo cụ thể bằng vùng giá VNĐ dựa trên Giá TB và Giá TT hiện tại:
   - "stance": chọn 1 trong 5 trạng thái ('MUA_THEM_TICH_LUY', 'TRUNG_BINH_GIA_CO_DIEU_KIEN', 'NAM_GIU_THEO_DOI', 'CHOT_LOI_TUNG_PHAN', 'CO_CAU_CAT_LO').
   - "actionLabel": nhãn hành động tiếng Việt ngắn gọn (VD: "Cơ cấu giảm tỷ trọng khi hồi", "Trung bình giá có điều kiện", "Tích lũy từng phần", "Chốt lời từng phần", "Nắm giữ theo dõi").
   - "accumulateZone": vùng giá VNĐ và điều kiện cụ thể (VD: chỉ mua thêm khi tạo đáy cân bằng / vượt MA20, hoặc "Không mua thêm / không bình quân giá xuống").
   - "takeProfitZone": mốc giá VNĐ chốt lời hoặc hạ tỷ trọng từng phần (VD: +10%..+15%, hoặc mốc hồi kỹ thuật gần vùng hòa vốn/kháng cự).
   - "stopLossOrCutZone": mốc giá VNĐ cắt lỗ kỷ luật hoặc nguyên tắc hạ 30%-50% tỷ trọng nếu thủng đáy/vi phạm kỷ luật vốn.
   - "positionSizingNote": gợi ý tỷ trọng tối đa nên giữ và cách chia lệnh (VD: hạ từ 34% xuống <=20%, chia 2-3 đợt).
   - "rationale": giải thích ngắn gọn tại sao áp dụng kịch bản này dựa trên số lỗ/lãi, tỷ trọng và tính chất tài sản (CP/CCQ/Vàng).
4. Luôn giữ tính khách quan, kỷ luật quản trị vốn (đặc biệt cảnh báo rủi ro bình quân giá xuống vô kỷ luật với mã lỗ sâu, lưu ý chu kỳ T+2.5 của CP, thời gian rút tiền T+3..T+5 của CCQ mở, chênh lệch mua-bán của vàng vật chất). Kịch bản mang tính tham khảo hỗ trợ ra quyết định kỷ luật, KHÔNG cam kết lợi nhuận.
5. Trong "critiques": ít nhất 3 luận điểm phản biện thẳng thắn dựa trên số liệu thật. Trong "stressScenarios": lượng hóa tác động bằng % và số tiền VNĐ gần đúng lên tổng tài sản.
6. Trả về đúng JSON hợp lệ theo schema được yêu cầu.`;

  const promptInput = JSON.stringify(
    {
      cheDoPhanTich: modeDirective,
      cauHoiCuTheCuaNhaDauTu:
        userQuestion ||
        'Hãy thống kê danh mục hiện tại, phân tích điểm yếu lớn nhất và lập kịch bản thu mua, nắm giữ, chốt lời hoặc cơ cấu cắt lỗ cụ thể cho từng mã tài sản tôi đang nắm giữ.',
      boiCanhThiTruongVN: {
        trangThaiVnIndex: body.marketContext?.regime || 'Sideway',
        vnIndex: body.marketContext?.vnIndex ?? null,
        usdVnd: body.marketContext?.usdVnd ?? null,
        giaVangTheGioiUsdOz: body.marketContext?.goldUsdPerOz ?? null,
      },
      tongHopDanhMuc: body.summary ?? {},
      chiTietTaiSan: sanitizedAssets,
    },
    null,
    2
  );

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: promptInput,
      generation_config: {
        thinking_level: 'high',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: WEALTH_REVIEW_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text;
    if (!rawText) {
      return jsonResponse(
        { error: 'Mô hình AI không trả về nội dung phân tích. Vui lòng thử lại.' },
        502
      );
    }

    const parsed = JSON.parse(rawText);
    return jsonResponse({
      generatedAt: new Date().toISOString(),
      mode,
      ...parsed,
    });
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 500;
    const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối tới dịch vụ AI.';
    console.error('Gemini wealth review error:', status, errMsg);

    if (status === 400 || status === 401 || status === 403) {
      return jsonResponse(
        {
          error:
            'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền truy cập. Vui lòng kiểm tra trong mục Secrets.',
        },
        status
      );
    }
    if (status === 429) {
      return jsonResponse(
        {
          error: 'Hệ thống AI đang nhận quá nhiều yêu cầu. Vui lòng chờ vài giây rồi thử lại.',
        },
        429
      );
    }
    return jsonResponse(
      {
        error: `Không thể hoàn tất phân tích AI lúc này (${errMsg.slice(0, 140)}).`,
      },
      502
    );
  }
}

async function handleScreenerAdvisor(request: Request, env: ApiRuntimeEnv): Promise<Response> {
  const apiKey = getValidApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ/Worker. Vui lòng thiết lập khóa trong phần Secrets.',
      },
      503
    );
  }

  const parsedBody = await parseJsonBody<{
    strategyStyle?: string;
    userPrompt?: string;
    regime?: string;
    weights?: {
      weightMacro?: number;
      weightSector?: number;
      weightFundamental?: number;
      weightTechnical?: number;
    };
    stocks?: Array<{
      ticker: string;
      name: string;
      exchange: string;
      group: string;
      sector: string;
      price: number;
      changePct: number;
      avgVal20dBil: number;
      volRatio20d: number;
      aboveMa20: boolean;
      aboveMa50: boolean;
      rs3M: number;
      basePattern: string;
      pivotPrice: number;
      stopLossRef: number;
      distanceToStopPct: number;
      foreignNet5dBil: number;
      propNet5dBil: number;
      totalScore: number;
      macroPoints: number;
      sectorPoints: number;
      fundamentalPoints: number;
      technicalPoints: number;
      classification: string;
      riskFlags: string[];
      fundamentalSummary: string;
    }>;
  }>(request);

  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  if (!body || !Array.isArray(body.stocks) || body.stocks.length === 0) {
    return jsonResponse(
      { error: 'Chưa có danh sách cổ phiếu đã chấm điểm để AI sàng lọc.' },
      400
    );
  }

  const strategyStyle =
    body.strategyStyle === 'GROWTH_VAS' || body.strategyStyle === 'DEFENSIVE_VALUE'
      ? body.strategyStyle
      : 'SECTOR_WAVE';
  const userPrompt =
    typeof body.userPrompt === 'string' ? body.userPrompt.trim().slice(0, 400) : '';

  const sanitizedStocks = body.stocks.slice(0, 50).map((s) => ({
    ticker: String(s.ticker || '').toUpperCase().slice(0, 10),
    name: String(s.name || '').slice(0, 80),
    exchange: String(s.exchange || 'HOSE').slice(0, 10),
    group: String(s.group || 'VN30').slice(0, 15),
    sector: String(s.sector || '').slice(0, 40),
    price: Math.round(Number(s.price) || 0),
    changePct: Number((Number(s.changePct) || 0).toFixed(2)),
    avgVal20dBil: Math.round(Number(s.avgVal20dBil) || 0),
    volRatio20d: Number((Number(s.volRatio20d) || 1).toFixed(2)),
    aboveMa20: Boolean(s.aboveMa20),
    aboveMa50: Boolean(s.aboveMa50),
    rs3M: Math.round(Number(s.rs3M) || 50),
    basePattern: String(s.basePattern || '').slice(0, 80),
    pivotPrice: Math.round(Number(s.pivotPrice) || 0),
    stopLossRef: Math.round(Number(s.stopLossRef) || 0),
    distanceToStopPct: Number((Number(s.distanceToStopPct) || 0).toFixed(1)),
    foreignNet5dBil: Math.round(Number(s.foreignNet5dBil) || 0),
    propNet5dBil: Math.round(Number(s.propNet5dBil) || 0),
    totalScore: Math.round(Number(s.totalScore) || 0),
    breakdown: {
      macro: Math.round(Number(s.macroPoints) || 0),
      sector: Math.round(Number(s.sectorPoints) || 0),
      fundamental: Math.round(Number(s.fundamentalPoints) || 0),
      technical: Math.round(Number(s.technicalPoints) || 0),
    },
    classification: String(s.classification || 'WATCH').slice(0, 20),
    riskFlags: Array.isArray(s.riskFlags)
      ? s.riskFlags.slice(0, 4).map((f) => String(f).slice(0, 120))
      : [],
    fundamentalSummary: String(s.fundamentalSummary || '').slice(0, 200),
  }));

  const styleDirective =
    strategyStyle === 'GROWTH_VAS'
      ? 'CHIẾN LƯỢC TĂNG TRƯỞNG CƠ BẢN CHUẨN VAS: Ưu tiên doanh nghiệp có tăng trưởng LNST bền vững, ROE cao, dòng tiền CFO/LNST > 1 hoặc Ngân hàng có NIM/CASA/LLR vượt trội, kết hợp xu hướng trung hạn tích cực.'
      : strategyStyle === 'DEFENSIVE_VALUE'
        ? 'CHIẾN LƯỢC PHÒNG THỦ & ĐỊNH GIÁ HỢP LÝ: Ưu tiên cổ phiếu P/E, P/B lành mạnh, khoảng cách cắt lỗ chặt (<6%), ít rủi ro pha loãng và dòng tiền tổ chức ổn định.'
        : 'CHIẾN LƯỢC ĐÁNH SÓNG NGÀNH TRUNG HẠN (1–6 THÁNG): Ưu tiên cổ phiếu thuộc nhóm ngành có RS mạnh nhất, nằm trên MA20/MA50, khối lượng xác nhận dòng tiền (Vol/TB20 cao, Khối ngoại/Tự doanh mua ròng) và mẫu hình nền giá đẹp.';

  const systemInstruction = `Bạn là Trưởng phòng Phân tích Định lượng & Chiến lược Đầu tư Chứng khoán Việt Nam (HOSE / HNX / UPCoM).
Nhiệm vụ: Đọc bảng ma trận chấm điểm hợp lưu thực tế từ hệ thống (gồm Market Regime, RS ngành, chỉ số BCTC VAS, kỹ thuật MA20/MA50/Vol/Pivot/StopLoss, dòng tiền Ngoại & Tự doanh) để lọc và đưa ra danh sách mã cổ phiếu tiềm năng đáng chú ý nhất theo đúng chiến lược nhà đầu tư yêu cầu.

QUY TẮC BẮT BUỘC:
1. Chỉ chọn mã cổ phiếu CÓ TRONG DANH SÁCH ĐẦU VÀO (không bịa mã ngoài danh sách, không bịa giá).
2. Trả lời 100% bằng tiếng Việt chuyên nghiệp, định lượng rõ ràng theo số liệu thực tế (giá hiện tại, vùng Pivot, cắt lỗ tham chiếu, điểm hợp lưu, chỉ số VAS, dòng tiền).
3. Mảng "suggestedStocks" gồm 3 đến 5 mã nổi bật nhất theo chiến lược đã chọn, sắp xếp theo mức độ ưu tiên. Với mỗi mã, nêu rõ: luận điểm hợp lưu ("thesis"), vùng giá theo dõi/kích hoạt ("entryWatchZone"), ngưỡng quản trị rủi ro cắt lỗ ("stopLossZone"), và ĐIỂM PHẢN BIỆN / RỦI RO lớn nhất cần canh chừng ("keyRisk").
4. Mảng "cautionStocks" chỉ rõ 2 đến 3 mã đang yếu hoặc có cờ cảnh báo rủi ro (vi phạm MA50, CFO âm, phải thu tăng mạnh, lãnh đạo bán...) cần tránh.
5. Trong "disciplineNote", luôn nhấn mạnh kỷ luật quản trị vốn (giải ngân từng phần, không mua đuổi sát trần HOSE +7% / HNX +10%, tôn trọng điểm cắt lỗ) và khẳng định đây là gợi ý sàng lọc dựa trên dữ liệu định lượng phục vụ tham khảo, không cam kết lợi nhuận.
6. Trả về JSON đúng schema.`;

  const inputPayload = JSON.stringify(
    {
      chienLuocUuTien: styleDirective,
      yeuCauBoSungCuaNhaDauTu:
        userPrompt ||
        'Lọc ra top mã cổ phiếu hợp lưu mạnh nhất phù hợp bối cảnh VN-Index hiện tại, nêu rõ vùng giá theo dõi, ngưỡng cắt lỗ và rủi ro phản biện.',
      trangThaiThiTruong: body.regime || 'Sideway',
      trongSoChamDiem: body.weights || {},
      danhSachCoPhieuDaChamDiem: sanitizedStocks,
    },
    null,
    2
  );

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: inputPayload,
      generation_config: {
        thinking_level: 'high',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SCREENER_AI_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text;
    if (!rawText) {
      return jsonResponse({ error: 'AI không trả về dữ liệu gợi ý. Vui lòng thử lại.' }, 502);
    }

    const parsed = JSON.parse(rawText);
    return jsonResponse({
      generatedAt: new Date().toISOString(),
      strategyStyle,
      ...parsed,
    });
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 500;
    const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ AI.';
    console.error('Gemini screener advisor error:', status, errMsg);
    if (status === 400 || status === 401 || status === 403) {
      return jsonResponse(
        {
          error:
            'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền. Vui lòng kiểm tra trong Secrets.',
        },
        status
      );
    }
    if (status === 429) {
      return jsonResponse(
        { error: 'Hệ thống AI đang quá tải tạm thời. Vui lòng thử lại sau vài giây.' },
        429
      );
    }
    return jsonResponse(
      { error: `Không thể chạy bộ lọc AI lúc này (${errMsg.slice(0, 140)}).` },
      502
    );
  }
}

async function handleNewsStrategy(request: Request, env: ApiRuntimeEnv): Promise<Response> {
  const apiKey = getValidApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ/Worker. Vui lòng thiết lập khóa trong phần Secrets.',
      },
      503
    );
  }

  const parsedBody = await parseJsonBody<{
    regime?: string;
    focusSector?: string;
    userFocus?: string;
    stocks?: Array<{
      ticker: string;
      name: string;
      sector: string;
      price: number;
      changePct: number;
      totalScore: number;
      newsPoints: number;
      pivotPrice: number;
      stopLossRef: number;
      aboveMa20: boolean;
      aboveMa50: boolean;
      rs3M: number;
      classification: string;
      riskFlags: string[];
    }>;
  }>(request);

  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  if (!body || !Array.isArray(body.stocks) || body.stocks.length === 0) {
    return jsonResponse(
      { error: 'Thiếu dữ liệu rổ cổ phiếu để AI tổng hợp gợi ý theo nhóm ngành.' },
      400
    );
  }

  const liveNews = await getLiveNewsSnapshot(false);
  const focusSector =
    typeof body.focusSector === 'string' ? body.focusSector.trim().slice(0, 40) : 'ALL';
  const userFocus =
    typeof body.userFocus === 'string' ? body.userFocus.trim().slice(0, 300) : '';

  const topHeadlinesForAi = liveNews.articles.slice(0, 32).map((a) => ({
    source: a.source,
    title: a.title,
    sentiment: a.sentiment,
    score: a.sentimentScore,
    sectors: a.sectors,
    tickers: a.tickers,
  }));

  const sanitizedStocks = body.stocks.slice(0, 45).map((s) => ({
    ticker: String(s.ticker || '').toUpperCase().slice(0, 10),
    name: String(s.name || '').slice(0, 70),
    sector: String(s.sector || '').slice(0, 40),
    price: Math.round(Number(s.price) || 0),
    changePct: Number((Number(s.changePct) || 0).toFixed(2)),
    totalScore: Math.round(Number(s.totalScore) || 0),
    newsPoints: Math.round(Number(s.newsPoints) || 0),
    pivotPrice: Math.round(Number(s.pivotPrice) || 0),
    stopLossRef: Math.round(Number(s.stopLossRef) || 0),
    aboveMa20: Boolean(s.aboveMa20),
    aboveMa50: Boolean(s.aboveMa50),
    rs3M: Math.round(Number(s.rs3M) || 50),
    classification: String(s.classification || 'WATCH').slice(0, 20),
    riskFlags: Array.isArray(s.riskFlags) ? s.riskFlags.slice(0, 3) : [],
  }));

  const systemInstruction = `Bạn là Giám đốc Nghiên cứu Tin tức & Chiến lược Đầu tư theo Nhóm ngành tại thị trường Chứng khoán Việt Nam.
Nhiệm vụ: Đọc dòng tin tức trực tuyến mới nhất từ các nguồn tin cậy (CafeF, Vietstock, VnEconomy, VnExpress), kết hợp điểm tin tức từng ngành và bảng chấm điểm hợp lưu thực tế của rổ cổ phiếu để:
1. Tổng hợp mạch tin tức vĩ mô & sự kiện đang dẫn dắt dòng tiền.
2. Phân nhóm gợi ý đầu tư theo từng NHÓM CỔ PHIẾU (sectorGroups, từ 3 đến 5 nhóm ngành nổi bật nhất; nếu người dùng chọn 1 nhóm ngành trọng tâm thì ưu tiên phân tích sâu nhóm đó đầu tiên).
3. Trong mỗi nhóm ngành, chỉ chọn các mã CP CÓ TRONG DANH SÁCH ĐẦU VÀO (không tự bịa mã hay giá), giải thích rõ tin tức/chất xúc tác nào đang hỗ trợ hoặc gây áp lực, kèm vùng giá theo dõi (watchZone), ngưỡng cắt lỗ tham chiếu (stopLossZone), vai trò (ví dụ: Dẫn sóng ngành / Hưởng lợi tin tức / Tích lũy phòng thủ) và rủi ro phản biện (riskNote).
4. Trong disciplineNote, nhấn mạnh nguyên tắc "mua khi tin đồn tích lũy - kiểm chứng bằng dòng tiền, không FOMO mua đuổi giá trần khi tin tốt đã phản ánh xong" và khẳng định đây là dữ liệu tổng hợp định lượng phục vụ tham khảo, không cam kết lợi nhuận.
5. Trả lời 100% tiếng Việt chuyên nghiệp, sắc sảo, đúng JSON schema.`;

  const inputPayload = JSON.stringify(
    {
      trangThaiThiTruong: body.regime || 'Sideway',
      nhomNganhTrongTam: focusSector === 'ALL' ? 'Toàn bộ 8 nhóm ngành chính' : focusSector,
      yeuCauBoSung:
        userFocus ||
        'Tổng hợp tin tức nóng nhất hôm nay, chấm điểm tác động theo từng nhóm ngành và gợi ý mã CP tiêu biểu theo từng nhóm.',
      diemTamLyTinTucThiTruong: liveNews.marketSentimentScore,
      diemTinTucTheoNganh: Object.values(liveNews.sectorImpacts),
      tinTucMoiNhatTuNguonTinCay: topHeadlinesForAi,
      roCoPhieuDaCapNhatDiemTinTuc: sanitizedStocks,
    },
    null,
    2
  );

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: inputPayload,
      generation_config: {
        thinking_level: 'high',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: NEWS_STRATEGY_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text;
    if (!rawText) {
      return jsonResponse(
        { error: 'AI không trả về bản tổng hợp tin tức. Vui lòng thử lại.' },
        502
      );
    }

    const parsed = JSON.parse(rawText);
    return jsonResponse({
      generatedAt: new Date().toISOString(),
      ...parsed,
    });
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 500;
    const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ AI.';
    console.error('Gemini news strategy error:', status, errMsg);
    if (status === 400 || status === 401 || status === 403) {
      return jsonResponse(
        {
          error:
            'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền. Vui lòng kiểm tra trong Secrets.',
        },
        status
      );
    }
    if (status === 429) {
      return jsonResponse(
        { error: 'Hệ thống AI đang nhận nhiều yêu cầu. Vui lòng thử lại sau vài giây.' },
        429
      );
    }
    return jsonResponse(
      { error: `Không thể chạy AI xử lý tin tức lúc này (${errMsg.slice(0, 140)}).` },
      502
    );
  }
}

async function handleTickerNewsBrief(request: Request, env: ApiRuntimeEnv): Promise<Response> {
  const apiKey = getValidApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Chưa cấu hình GEMINI_API_KEY trên máy chủ/Worker. Vui lòng thiết lập khóa trong phần Secrets.',
      },
      503
    );
  }

  const parsedBody = await parseJsonBody<{
    ticker?: string;
    regime?: string;
    stockMetrics?: {
      sector?: string;
      price?: number;
      changePct?: number;
      totalScore?: number;
      pivotPrice?: number;
      stopLossRef?: number;
      aboveMa20?: boolean;
      aboveMa50?: boolean;
      rs3M?: number;
      riskFlags?: string[];
    };
  }>(request);

  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  const ticker = String(body?.ticker || '').toUpperCase().trim();
  if (!/^[A-Z0-9]{2,10}$/.test(ticker)) {
    return jsonResponse({ error: 'Mã cổ phiếu không hợp lệ.' }, 400);
  }

  const tickerNews = await fetchTickerTrustedNews(ticker, false);

  const systemInstruction = `Bạn là Chuyên gia Phân tích Cổ phiếu & Tin tức Doanh nghiệp tại thị trường Chứng khoán Việt Nam.
Nhiệm vụ: Đọc trực tiếp các bài báo mới nhất từ các nguồn tin cậy (CafeF, Vietstock, VnEconomy, VnExpress, Tin nhanh Chứng khoán, Báo Đầu tư) về ĐÚNG mã cổ phiếu ${ticker} (${tickerNews.companyName}), kết hợp với giá thị trường, xu hướng kỹ thuật và điểm hợp lưu hiện có để:
1. Đánh giá mạch tin tức riêng mã ${ticker}: tin nào là động lực thực chất (catalystDrivers), tin nào là rủi ro hoặc đã phản ánh vào giá (riskWarnings).
2. Chấm mức cộng/trừ điểm tin tức thực tế (newsScoreDelta từ -6 đến +6) và phân loại hành động (verdict).
3. Đề xuất vùng giá theo dõi (watchZone), ngưỡng cắt lỗ quản trị rủi ro (stopLossZone) dựa trên giá thực tế ${body.stockMetrics?.price || tickerNews.price} VNĐ, và kế hoạch hành động cụ thể (actionPlan).
4. Trong disciplineNote, nhấn mạnh nguyên tắc quản trị vốn và lưu ý đây là phân tích định lượng phục vụ tham khảo, không cam kết lợi nhuận.
5. Trả lời 100% tiếng Việt chuyên nghiệp, đúng JSON schema.`;

  const inputPayload = JSON.stringify(
    {
      maCoPhieu: ticker,
      tenDoanhNghiep: tickerNews.companyName,
      san: tickerNews.exchange,
      giaHienTaiVnd: body.stockMetrics?.price || tickerNews.price,
      bienDongPhienPct: body.stockMetrics?.changePct ?? tickerNews.changePct,
      trangThaiVnIndex: body.regime || 'Sideway',
      chiSoKyThuatVaDiemHopLuu: body.stockMetrics || null,
      diemTinTucTuDong: {
        sentimentScore: tickerNews.sentimentScore,
        scoreDelta: tickerNews.scoreDelta,
      },
      danhSachTinTucMoiNhatVeMaNay: tickerNews.articles.slice(0, 18).map((a) => ({
        source: a.source,
        publishedAt: a.publishedAt,
        title: a.title,
        sentiment: a.sentiment,
        score: a.sentimentScore,
        signals: a.matchedSignals,
      })),
    },
    null,
    2
  );

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: inputPayload,
      generation_config: {
        thinking_level: 'high',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: TICKER_NEWS_BRIEF_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text;
    if (!rawText) {
      return jsonResponse(
        { error: 'AI không trả về phân tích cho mã này. Vui lòng thử lại.' },
        502
      );
    }

    const parsed = JSON.parse(rawText);
    return jsonResponse({
      generatedAt: new Date().toISOString(),
      ticker,
      companyName: tickerNews.companyName,
      ...parsed,
    });
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 500;
    const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ AI.';
    console.error(`Gemini ticker news brief error (${ticker}):`, status, errMsg);
    return jsonResponse(
      {
        error: `Không thể chạy AI phân tích mã ${ticker} lúc này (${errMsg.slice(0, 140)}).`,
      },
      status >= 400 && status < 500 ? status : 502
    );
  }
}

export async function handleApiRequest(
  request: Request,
  env: ApiRuntimeEnv = {}
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  // 1. GET /api/market/live
  if (method === 'GET' && pathname === '/api/market/live') {
    try {
      const force = url.searchParams.get('force') === '1';
      const data = await getMarketSnapshot(force);
      return jsonResponse(data, 200, { 'Cache-Control': 'public, max-age=60' });
    } catch (err) {
      console.error('Error building live market snapshot:', err);
      return jsonResponse({ error: 'Không thể tải dữ liệu thị trường lúc này.' }, 503);
    }
  }

  // 2. GET /api/market/quote/:ticker
  const quoteMatch = pathname.match(/^\/api\/market\/quote\/([^/]+)$/);
  if (method === 'GET' && quoteMatch) {
    const ticker = decodeURIComponent(quoteMatch[1]).toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(ticker)) {
      return jsonResponse({ error: 'Mã cổ phiếu không hợp lệ.' }, 400);
    }
    const [hist, info] = await Promise.all([
      fetchVndirectHistory(ticker, 30),
      fetchVndirectSymbolInfo(ticker),
    ]);
    if (!hist || !hist.c || !hist.t || hist.c.length < 2) {
      if (info) {
        return jsonResponse({
          ticker,
          name: info.name,
          exchange: info.exchange,
          type: info.type,
          price: 0,
          refPrice: 0,
          changePct: 0,
          lastDate: '',
        });
      }
      return jsonResponse({ error: `Không tìm thấy dữ liệu cho mã ${ticker}.` }, 404);
    }
    const n = hist.c.length;
    const lastK = hist.c[n - 1];
    const prevK = hist.c[n - 2];
    return jsonResponse({
      ticker,
      name: info?.name || ticker,
      exchange: info?.exchange || 'HOSE',
      type: info?.type || 'STOCK',
      price: roundToStep(lastK * 1000),
      refPrice: roundToStep(prevK * 1000),
      changePct: prevK > 0 ? Number((((lastK - prevK) / prevK) * 100).toFixed(2)) : 0,
      lastDate: formatIsoDate(hist.t[n - 1]),
    });
  }

  // 3. GET /api/market/search
  if (method === 'GET' && pathname === '/api/market/search') {
    const q = String(url.searchParams.get('q') || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{1,10}$/.test(q)) {
      return jsonResponse({ items: [] });
    }
    const searchUrl = `https://dchart-api.vndirect.com.vn/dchart/search?query=${encodeURIComponent(
      q
    )}&type=&exchange=&limit=8`;
    const raw = await fetchJsonWithTimeout<
      Array<{ symbol?: string; description?: string; exchange?: string; type?: string }>
    >(searchUrl, 5000);
    const items = (Array.isArray(raw) ? raw : [])
      .filter((x) => x.symbol && /^[A-Z0-9]{2,10}$/.test(String(x.symbol).toUpperCase()))
      .slice(0, 8)
      .map((x) => ({
        symbol: String(x.symbol).toUpperCase(),
        name: String(x.description || x.symbol).trim(),
        exchange: String(x.exchange || '').toUpperCase(),
        type: String(x.type || ''),
      }));
    return jsonResponse({ items }, 200, { 'Cache-Control': 'public, max-age=300' });
  }

  // 3b. GET /api/market/quotes?tickers=FPT,VCB,...
  if (method === 'GET' && pathname === '/api/market/quotes') {
    try {
      const rawTickers = url.searchParams.get('tickers') || '';
      const quotes = await fetchBatchTickerQuotes(rawTickers);
      return jsonResponse({ quotes, fetchedAt: new Date().toISOString() }, 200, {
        'Cache-Control': 'public, max-age=60',
      });
    } catch (err) {
      console.error('Error fetching batch custom quotes:', err);
      return jsonResponse({ error: 'Không thể cập nhật giá nhóm mã Watchlist.' }, 503);
    }
  }

  // 4. GET /api/wealth/prices
  if (method === 'GET' && pathname === '/api/wealth/prices') {
    try {
      const force = url.searchParams.get('force') === '1';
      const rawTickers = url.searchParams.get('tickers') || '';
      const data = await buildWealthPricesPayload(rawTickers, force);
      return jsonResponse(data, 200, { 'Cache-Control': 'public, max-age=60' });
    } catch (err) {
      console.error('Error building wealth live prices:', err);
      return jsonResponse(
        { error: 'Không thể cập nhật giá tài sản trực tuyến lúc này.' },
        503
      );
    }
  }

  // 5. GET /api/news/live
  if (method === 'GET' && pathname === '/api/news/live') {
    try {
      const force = url.searchParams.get('force') === '1';
      const data = await getLiveNewsSnapshot(force);
      return jsonResponse(data, 200, { 'Cache-Control': 'public, max-age=120' });
    } catch (err) {
      console.error('Error building live news snapshot:', err);
      return jsonResponse({ error: 'Không thể tải dòng tin tức tài chính lúc này.' }, 503);
    }
  }

  // 6. GET /api/news/ticker/:ticker
  const tickerNewsMatch = pathname.match(/^\/api\/news\/ticker\/([^/]+)$/);
  if (method === 'GET' && tickerNewsMatch) {
    const ticker = decodeURIComponent(tickerNewsMatch[1]).toUpperCase().trim();
    if (!/^[A-Z0-9]{2,10}$/.test(ticker)) {
      return jsonResponse({ error: 'Mã cổ phiếu không hợp lệ.' }, 400);
    }
    try {
      const force = url.searchParams.get('force') === '1';
      const data = await fetchTickerTrustedNews(ticker, force);
      return jsonResponse(data, 200, { 'Cache-Control': 'public, max-age=120' });
    } catch (err) {
      console.error(`Error fetching ticker news for ${ticker}:`, err);
      return jsonResponse(
        { error: `Không thể tải tin tức cho mã ${ticker} lúc này.` },
        503
      );
    }
  }

  // 7-10. Protected AI endpoints (Verified Firebase Sign-in + Admin Approval & Daily/Monthly Quota + Rate Limit)
  if (
    method === 'POST' &&
    (pathname === '/api/ai/wealth-review' ||
      pathname === '/api/ai/screener-advisor' ||
      pathname === '/api/ai/news-strategy' ||
      pathname === '/api/ai/ticker-news-brief')
  ) {
    const authResult = await verifyFirebaseCaller(request, env, {
      enforceEmailAllowlist: true,
      rateLimitBucket: 'ai',
      maxRequests: 15,
      windowMs: 5 * 60 * 1000,
    });
    if (!authResult.ok) {
      return jsonResponse(
        { error: authResult.error, code: authResult.status === 401 ? 'AUTH_REQUIRED' : 'ACCESS_DENIED' },
        authResult.status,
        authResult.retryAfterSec ? { 'Retry-After': String(authResult.retryAfterSec) } : {}
      );
    }

    const quotaResult = await enforceAndConsumeAiQuota(authResult.caller, authResult.rawToken, env);
    if (!quotaResult.ok) {
      return jsonResponse(
        { error: quotaResult.error, code: quotaResult.code },
        quotaResult.status
      );
    }

    if (pathname === '/api/ai/wealth-review') return handleWealthReview(request, env);
    if (pathname === '/api/ai/screener-advisor') return handleScreenerAdvisor(request, env);
    if (pathname === '/api/ai/news-strategy') return handleNewsStrategy(request, env);
    return handleTickerNewsBrief(request, env);
  }

  // 11-14. Protected Telegram & Cron endpoints (Verified Firebase Sign-in + Rate Limit)
  if (pathname.startsWith('/api/telegram/')) {
    const authResult = await verifyFirebaseCaller(request, env, {
      enforceEmailAllowlist: false,
      rateLimitBucket: 'telegram',
      maxRequests: 20,
      windowMs: 5 * 60 * 1000,
    });
    if (!authResult.ok) {
      return jsonResponse(
        { error: authResult.error, code: authResult.status === 401 ? 'AUTH_REQUIRED' : 'ACCESS_DENIED' },
        authResult.status,
        authResult.retryAfterSec ? { 'Retry-After': String(authResult.retryAfterSec) } : {}
      );
    }

    if (method === 'GET' && pathname === '/api/telegram/cron-status') {
      const botOk = TELEGRAM_BOT_TOKEN_REGEX.test(String(env.TELEGRAM_BOT_TOKEN || '').trim());
      const chatOk = TELEGRAM_CHAT_ID_REGEX.test(String(env.TELEGRAM_CHAT_ID || '').trim());
      const allowlistActive = Boolean((env.ALLOWED_AI_EMAILS || '').trim());
      return jsonResponse({
        cronConfigured: botOk && chatOk,
        hasBotSecret: botOk,
        hasChatSecret: chatOk,
        aiAllowlistActive: allowlistActive,
        schedules: ['08:35 (Thứ 2–6 · Trước phiên)', '15:15 (Thứ 2–6 · Sau phiên)'],
      });
    }

    if (method === 'POST' && pathname === '/api/telegram/run-cron-test') {
      if (!isPrimaryAdminEmail(authResult.caller.email)) {
        return jsonResponse(
          { error: 'Chỉ tài khoản quản trị chính mới được phép chạy thử bản tin tự động hệ thống.' },
          403
        );
      }
      const parsedBody = await parseJsonBody<{ slot?: 'PRE_MARKET' | 'POST_MARKET' }>(request);
      if (!parsedBody.ok) return parsedBody.response;
      const slot = parsedBody.data?.slot === 'PRE_MARKET' ? 'PRE_MARKET' : 'POST_MARKET';
      const cronExpr = slot === 'PRE_MARKET' ? '35 1 * * 1-5' : '15 8 * * 1-5';
      try {
        const res = await runScheduledTelegramBriefing(env, cronExpr);
        if (!res.sent) {
          const preview = await buildScheduledBriefingMessage(slot);
          return jsonResponse({ ok: false, error: res.reason, preview }, 400);
        }
        return jsonResponse({ ok: true, slot: res.slot, sentAt: new Date().toISOString() });
      } catch {
        return jsonResponse(
          { error: 'Không thể gửi thử bản tin tự động lúc này. Vui lòng kiểm tra Secrets trên Cloudflare.' },
          502
        );
      }
    }

    if (method === 'POST' && pathname === '/api/telegram/detect-chat') {
      return handleTelegramDetectChat(request);
    }

    if (method === 'POST' && pathname === '/api/telegram/send') {
      return handleTelegramSend(request);
    }
  }

  return jsonResponse({ error: 'Không tìm thấy endpoint API yêu cầu.' }, 404);
}

const TELEGRAM_BOT_TOKEN_REGEX = /^\d{6,15}:[A-Za-z0-9_-]{30,60}$/;
const TELEGRAM_CHAT_ID_REGEX = /^-?\d{4,20}$/;

async function handleTelegramDetectChat(request: Request): Promise<Response> {
  const parsedBody = await parseJsonBody<{ botToken?: string }>(request);
  if (!parsedBody.ok) return parsedBody.response;

  const botToken = String(parsedBody.data?.botToken || '').trim();
  if (!TELEGRAM_BOT_TOKEN_REGEX.test(botToken)) {
    return jsonResponse(
      {
        error:
          'Bot Token không đúng định dạng (ví dụ: 123456789:AAH...). Hãy copy nguyên vẹn từ @BotFather.',
      },
      400
    );
  }

  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?limit=15`, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      description?: string;
      result?: Array<{
        message?: {
          chat?: {
            id?: number;
            type?: string;
            title?: string;
            username?: string;
            first_name?: string;
            last_name?: string;
          };
        };
        channel_post?: {
          chat?: {
            id?: number;
            type?: string;
            title?: string;
            username?: string;
          };
        };
        my_chat_member?: {
          chat?: {
            id?: number;
            type?: string;
            title?: string;
            username?: string;
          };
        };
      }>;
    };

    if (!resp.ok || !data.ok) {
      return jsonResponse(
        {
          error:
            resp.status === 401
              ? 'Bot Token không hợp lệ hoặc đã bị thu hồi trên Telegram.'
              : `Telegram từ chối truy vấn (${data.description || 'Lỗi không xác định'}).`,
        },
        resp.status === 401 ? 401 : 400
      );
    }

    const chatMap = new Map<
      string,
      { chatId: string; label: string; type: string }
    >();

    for (const upd of data.result || []) {
      const chat =
        upd.message?.chat || upd.channel_post?.chat || upd.my_chat_member?.chat;
      if (!chat || chat.id === undefined) continue;
      const idStr = String(chat.id);
      if (chatMap.has(idStr)) continue;
      const fullName = [
        'first_name' in chat ? chat.first_name : '',
        'last_name' in chat ? chat.last_name : '',
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      const label =
        chat.title ||
        fullName ||
        (chat.username ? `@${chat.username}` : `Chat ${idStr}`);
      chatMap.set(idStr, {
        chatId: idStr,
        label,
        type: chat.type || 'private',
      });
    }

    const chats = Array.from(chatMap.values());
    if (chats.length === 0) {
      return jsonResponse({
        chats: [],
        hint: 'Chưa thấy tin nhắn nào gửi tới Bot. Hãy mở Bot trên Telegram, bấm nút Start (hoặc nhắn "hi") rồi thử dò lại.',
      });
    }

    return jsonResponse({ chats });
  } catch {
    return jsonResponse(
      { error: 'Không thể kết nối tới máy chủ Telegram lúc này. Vui lòng thử lại.' },
      502
    );
  }
}

async function handleTelegramSend(request: Request): Promise<Response> {
  const parsedBody = await parseJsonBody<{
    botToken?: string;
    chatId?: string;
    message?: string;
  }>(request);
  if (!parsedBody.ok) return parsedBody.response;

  const botToken = String(parsedBody.data?.botToken || '').trim();
  const chatId = String(parsedBody.data?.chatId || '').trim();
  const message = String(parsedBody.data?.message || '').trim().slice(0, 3800);

  if (!TELEGRAM_BOT_TOKEN_REGEX.test(botToken)) {
    return jsonResponse(
      { error: 'Bot Token không đúng định dạng từ @BotFather.' },
      400
    );
  }
  if (!TELEGRAM_CHAT_ID_REGEX.test(chatId)) {
    return jsonResponse(
      { error: 'Chat ID không hợp lệ (chỉ gồm số, nhóm có thể bắt đầu bằng dấu -).' },
      400
    );
  }
  if (!message) {
    return jsonResponse({ error: 'Nội dung tin nhắn không được để trống.' }, 400);
  }

  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await resp.json()) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    };

    if (!resp.ok || !data.ok) {
      const desc = data.description || 'Không gửi được tin nhắn';
      let friendly = `Telegram báo lỗi: ${desc}`;
      if (resp.status === 401) {
        friendly = 'Sai Bot Token. Vui lòng kiểm tra lại chuỗi Token từ @BotFather.';
      } else if (desc.toLowerCase().includes('chat not found') || desc.toLowerCase().includes('bot can\'t initiate')) {
        friendly =
          'Bot chưa gửi được tin cho Chat ID này. Hãy mở cuộc trò chuyện với Bot trên Telegram và nhấn nút Start trước.';
      }
      return jsonResponse({ error: friendly }, resp.status === 401 ? 401 : 400);
    }

    return jsonResponse({
      ok: true,
      messageId: data.result?.message_id ?? null,
      sentAt: new Date().toISOString(),
    });
  } catch {
    return jsonResponse(
      { error: 'Không thể kết nối tới Telegram API lúc này. Vui lòng thử lại.' },
      502
    );
  }
}
