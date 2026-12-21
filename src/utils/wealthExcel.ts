import * as XLSX from 'xlsx';
import type { AssetClass, AssetPlatform, AssetUnit, WealthAsset } from '../types';

export type ImportableWealthAsset = Omit<WealthAsset, 'id' | 'ownerId'>;

export type ExcelCostMode = 'UNIT_PRICE' | 'TOTAL_COST';

export interface ExcelParseIssue {
  rowNumber: number;
  message: string;
}

export interface ExcelParseResult {
  fileName: string;
  validRows: ImportableWealthAsset[];
  issues: ExcelParseIssue[];
  totalRows: number;
  detectedCostMode: ExcelCostMode;
  detectedCostReason: string | null;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_IMPORT_ROWS = 100;

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function normalizeHeaderKey(raw: string): string {
  return stripDiacritics(raw).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function parseFlexibleNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (typeof raw !== 'string') return NaN;
  const cleaned = raw
    .trim()
    .replace(/[đ₫vnd\s]/gi, '')
    .replace(/[^\d.,-]/g, '');
  if (!cleaned) return NaN;

  // Handle Vietnamese thousand separator like "25.400" or "8.200.000"
  if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    return Number(cleaned.replace(/\./g, ''));
  }
  // Handle English thousand separator like "25,400" or "8,200,000"
  if (/^-?\d{1,3}(,\d{3})+$/.test(cleaned)) {
    return Number(cleaned.replace(/,/g, ''));
  }
  // Handle mixed "8.200.000,5" -> replace dots then comma to dot
  if (cleaned.includes('.') && cleaned.includes(',')) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastComma > lastDot) {
      return Number(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    return Number(cleaned.replace(/,/g, ''));
  }
  // Single comma decimal like "15,5"
  if (cleaned.includes(',') && !cleaned.includes('.')) {
    return Number(cleaned.replace(',', '.'));
  }
  return Number(cleaned);
}

function parseFlexibleDate(raw: unknown): string {
  const fallback = new Date().toISOString().slice(0, 10);
  if (!raw) return fallback;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const yyyy = raw.getFullYear();
    const mm = String(raw.getMonth() + 1).padStart(2, '0');
    const dd = String(raw.getDate()).padStart(2, '0');
    if (yyyy >= 2000 && yyyy <= 2100) return `${yyyy}-${mm}-${dd}`;
    return fallback;
  }

  if (typeof raw === 'number' && raw > 20000 && raw < 90000) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y >= 2000 && parsed.y <= 2100) {
      const mm = String(parsed.m).padStart(2, '0');
      const dd = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${mm}-${dd}`;
    }
  }

  const str = String(raw).trim();
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(str);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const vnMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(str);
  if (vnMatch) {
    return `${vnMatch[3]}-${vnMatch[2].padStart(2, '0')}-${vnMatch[1].padStart(2, '0')}`;
  }
  return fallback;
}

function parseAssetClass(raw: unknown, code: string): AssetClass {
  const s = stripDiacritics(String(raw ?? ''));
  if (s) {
    if (s.includes('gold') || s.includes('vang') || s.includes('sjc') || s.includes('9999')) {
      return 'GOLD';
    }
    if (s.includes('fund') || s.includes('quy') || s.includes('ccq') || s.includes('etf')) {
      return 'FUND';
    }
    if (s.includes('cash') || s.includes('tien') || s.includes('tiet kiem') || s === 'vnd') {
      return 'CASH';
    }
    if (s.includes('stock') || s.includes('co phieu') || s === 'cp') {
      return 'STOCK';
    }
  }

  const upper = code.toUpperCase();
  if (upper.includes('GOLD') || upper.includes('SJC') || upper.includes('9999') || upper.includes('XAU')) {
    return 'GOLD';
  }
  if (upper.startsWith('CASH') || upper === 'VND') {
    return 'CASH';
  }
  if (
    upper.startsWith('E1VF') ||
    upper.startsWith('FUE') ||
    ['VESAF', 'DCDS', 'DCBF', 'VFF', 'VEOF', 'VIBF', 'SSISCA', 'TCBF', 'TCEF', 'VCBF-BCF'].includes(upper)
  ) {
    return 'FUND';
  }
  return 'STOCK';
}

function parsePlatform(raw: unknown, assetClass: AssetClass): AssetPlatform {
  const s = stripDiacritics(String(raw ?? ''));
  if (s.includes('vps')) return 'VPS';
  if (s.includes('ssi')) return 'SSI';
  if (s.includes('zalo')) return 'ZALOPAY';
  if (s.includes('tcbs') || s.includes('techcom')) return 'TCBS';
  if (
    s.includes('vang') ||
    s.includes('physical') ||
    s.includes('vat chat') ||
    s.includes('sjc') ||
    s.includes('pnj') ||
    s.includes('doji') ||
    s.includes('btmc')
  ) {
    return 'PHYSICAL_GOLD';
  }
  if (assetClass === 'GOLD') return 'PHYSICAL_GOLD';
  return 'OTHER';
}

function parseUnit(raw: unknown, assetClass: AssetClass): AssetUnit {
  const s = stripDiacritics(String(raw ?? ''));
  if (s === 'luong' || s === 'cay' || s.includes('luong')) return 'LUONG';
  if (s === 'chi' || s.includes('chi')) return 'CHI';
  if (s === 'ccq' || s.includes('chung chi')) return 'CCQ';
  if (s === 'vnd' || s.includes('dong')) return 'VND';
  if (s === 'cp' || s.includes('co phieu')) return 'CP';

  if (assetClass === 'GOLD') return 'CHI';
  if (assetClass === 'FUND') return 'CCQ';
  if (assetClass === 'CASH') return 'VND';
  return 'CP';
}

function pickFieldWithKey(
  rowMap: Record<string, unknown>,
  candidates: string[]
): { key: string; value: unknown } | null {
  for (const key of candidates) {
    const val = rowMap[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return { key, value: val };
    }
  }
  return null;
}

function pickField(rowMap: Record<string, unknown>, candidates: string[]): unknown {
  return pickFieldWithKey(rowMap, candidates)?.value;
}

function isSummaryRow(rawCode: unknown, rawQty: unknown, rawClass: unknown): boolean {
  const codeText = stripDiacritics(String(rawCode ?? ''));
  if (
    codeText === 'tong' ||
    codeText === 'tong cong' ||
    codeText === 'total' ||
    codeText === 'sum' ||
    codeText === 'cong'
  ) {
    return true;
  }
  // Classic Excel footer row with only a =SUM(...) cell in the cost column
  const noCode = String(rawCode ?? '').trim() === '';
  const noQty = String(rawQty ?? '').trim() === '';
  const noClass = String(rawClass ?? '').trim() === '';
  return noCode && noQty && noClass;
}

function looksLikeTotalCostRow(row: ImportableWealthAsset): boolean {
  if (row.assetClass === 'CASH' || row.quantity < 2) return false;

  if (row.assetClass === 'STOCK' || row.assetClass === 'FUND') {
    if (row.quantity < 10) return false;
    const impliedUnit = row.avgBuyPrice / row.quantity;
    // Almost no VN stock/fund has a unit price >= 500,000 VND, while total cost is typically millions+
    return row.avgBuyPrice >= 500_000 && impliedUnit >= 1_000 && impliedUnit <= 500_000;
  }

  if (row.assetClass === 'GOLD') {
    const impliedUnit = row.avgBuyPrice / row.quantity;
    if (row.unit === 'CHI') {
      return row.avgBuyPrice >= 25_000_000 && impliedUnit >= 4_000_000 && impliedUnit <= 25_000_000;
    }
    if (row.unit === 'LUONG') {
      return (
        row.avgBuyPrice >= 250_000_000 && impliedUnit >= 40_000_000 && impliedUnit <= 250_000_000
      );
    }
  }
  return false;
}

export function applyExcelCostMode(
  rows: ImportableWealthAsset[],
  costMode: ExcelCostMode
): ImportableWealthAsset[] {
  if (costMode !== 'TOTAL_COST') return rows;
  return rows.map((row) => {
    if (row.assetClass === 'CASH' || row.quantity <= 0) return row;
    const unitPrice = Math.max(1, Math.round(row.avgBuyPrice / row.quantity));
    return {
      ...row,
      avgBuyPrice: unitPrice,
    };
  });
}

const EXPLICIT_TOTAL_COST_KEYS = [
  'tong_gia_von_vnd',
  'tong_gia_von',
  'tong_von_vnd',
  'tong_von',
  'gia_tri_von',
  'gia_tri_mua',
  'thanh_tien',
  'total_cost',
  'cost_value',
];

const UNIT_OR_AMBIGUOUS_COST_KEYS = [
  'gia_von_tb_vnd',
  'gia_von_tb',
  'don_gia_von_vnd',
  'don_gia_von',
  'don_gia_mua',
  'gia_mua_tb',
  'gia_tb',
  'gia_von_vnd',
  'gia_von',
  'gia_mua',
  'avg_buy_price',
  'avg_price',
  'unit_price',
  'price',
];

export async function parseWealthExcelFile(file: File): Promise<ExcelParseResult> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('Dung lượng file vượt quá giới hạn 5 MB.');
  }
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls') && !lowerName.endsWith('.csv')) {
    throw new Error('Chỉ hỗ trợ định dạng file Excel (.xlsx, .xls) hoặc .csv.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel không có trang tính (sheet) nào.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
  });

  if (rawObjects.length === 0) {
    throw new Error('Trang tính đầu tiên đang trống, không tìm thấy dòng dữ liệu nào.');
  }

  const validRows: ImportableWealthAsset[] = [];
  const issues: ExcelParseIssue[] = [];
  const rowsToProcess = rawObjects.slice(0, MAX_IMPORT_ROWS);
  let explicitTotalColHits = 0;

  if (rawObjects.length > MAX_IMPORT_ROWS) {
    issues.push({
      rowNumber: MAX_IMPORT_ROWS + 2,
      message: `File có ${rawObjects.length} dòng; hệ thống chỉ xử lý tối đa ${MAX_IMPORT_ROWS} dòng mỗi lần nhập.`,
    });
  }

  rowsToProcess.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + row offset
    const normMap: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawRow)) {
      normMap[normalizeHeaderKey(k)] = v;
    }

    // Skip completely empty rows
    const hasAnyValue = Object.values(normMap).some((v) => String(v ?? '').trim() !== '');
    if (!hasAnyValue) return;

    const rawCode = pickField(normMap, [
      'ma',
      'ma_tai_san',
      'ma_cp',
      'ma_ccq',
      'ticker',
      'code',
      'symbol',
    ]);
    const rawName = pickField(normMap, ['ten_tai_san', 'ten', 'name', 'mo_ta', 'tai_san']);
    const rawClass = pickField(normMap, ['loai', 'loai_tai_san', 'nhom', 'asset_class', 'type']);
    const rawPlatform = pickField(normMap, [
      'san_luu_giu',
      'san',
      'nen_tang',
      'noi_luu_giu',
      'ctck',
      'platform',
      'broker',
    ]);
    const rawQty = pickField(normMap, ['so_luong', 'khoi_luong', 'sl', 'kl', 'quantity', 'qty']);
    const rawUnit = pickField(normMap, ['don_vi', 'dvt', 'unit']);

    // Silently ignore Excel SUM/Total footer rows
    if (isSummaryRow(rawCode, rawQty, rawClass)) {
      return;
    }

    const unitCostHit = pickFieldWithKey(normMap, UNIT_OR_AMBIGUOUS_COST_KEYS);
    const totalCostHit = pickFieldWithKey(normMap, EXPLICIT_TOTAL_COST_KEYS);
    const rawAvgBuy = unitCostHit ? unitCostHit.value : totalCostHit?.value;
    if (!unitCostHit && totalCostHit) {
      explicitTotalColHits += 1;
    }

    const rawManualPrice = pickField(normMap, [
      'gia_hien_tai_tu_nhap',
      'gia_tu_nhap',
      'manual_price',
      'gia_thi_truong_tu_nhap',
    ]);
    const rawBuyDate = pickField(normMap, ['ngay_mua', 'buy_date', 'ngay', 'date']);
    const rawNote = pickField(normMap, ['ghi_chu', 'note', 'ly_do', 'muc_tieu']);

    let cleanCode = String(rawCode ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 20);

    // Friendly alias mapping for Gold rows if user typed Vietnamese in code column
    const rawCodeNorm = stripDiacritics(String(rawCode ?? ''));
    if (!cleanCode || rawCodeNorm.includes('sjc')) {
      if (rawCodeNorm.includes('sjc')) cleanCode = 'GOLD_SJC';
      else if (rawCodeNorm.includes('9999') || rawCodeNorm.includes('nhan')) cleanCode = 'GOLD_9999';
      else if (rawCodeNorm.includes('vang')) cleanCode = 'GOLD_9999';
    }

    if (cleanCode.length < 2) {
      issues.push({
        rowNumber,
        message: 'Thiếu hoặc sai định dạng cột Mã (cần ít nhất 2 ký tự chữ/số, VD: FPT, VESAF, GOLD_9999).',
      });
      return;
    }

    const assetClass = parseAssetClass(rawClass, cleanCode);
    const platform = parsePlatform(rawPlatform, assetClass);
    const unit = parseUnit(rawUnit, assetClass);

    const quantity = parseFlexibleNumber(rawQty);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000_000) {
      issues.push({
        rowNumber,
        message: `Mã ${cleanCode}: Số lượng không hợp lệ (${String(rawQty ?? 'trống')}).`,
      });
      return;
    }

    const avgBuyPrice = assetClass === 'CASH' ? 1 : parseFlexibleNumber(rawAvgBuy);
    if (!Number.isFinite(avgBuyPrice) || avgBuyPrice <= 0 || avgBuyPrice > 1_000_000_000_000) {
      issues.push({
        rowNumber,
        message: `Mã ${cleanCode}: Giá vốn không hợp lệ (${String(rawAvgBuy ?? 'trống')}).`,
      });
      return;
    }

    const parsedManual = parseFlexibleNumber(rawManualPrice);
    const manualPrice =
      Number.isFinite(parsedManual) && parsedManual > 0 && parsedManual <= 1_000_000_000_000
        ? parsedManual
        : 0;

    const buyDate = parseFlexibleDate(rawBuyDate);
    const name = String(rawName ?? cleanCode).trim().slice(0, 120) || cleanCode;
    const note = String(rawNote ?? '').trim().slice(0, 500);

    validRows.push({
      assetClass,
      platform,
      code: cleanCode,
      name,
      unit,
      quantity,
      avgBuyPrice,
      buyDate,
      manualPrice,
      note,
    });
  });

  // Auto-detect whether user entered Total Cost instead of Unit Price
  const nonCashRows = validRows.filter((r) => r.assetClass !== 'CASH');
  const suspectedTotalRows = nonCashRows.filter(looksLikeTotalCostRow);

  let detectedCostMode: ExcelCostMode = 'UNIT_PRICE';
  let detectedCostReason: string | null = null;

  if (explicitTotalColHits > 0 && explicitTotalColHits >= validRows.length / 2) {
    detectedCostMode = 'TOTAL_COST';
    detectedCostReason =
      'File sử dụng cột Tổng giá vốn nên hệ thống tự động chia cho Số lượng để ra Giá vốn TB/đơn vị.';
  } else if (
    nonCashRows.length > 0 &&
    (suspectedTotalRows.length >= Math.ceil(nonCashRows.length * 0.5) ||
      suspectedTotalRows.length >= 2)
  ) {
    const sample = suspectedTotalRows[0];
    const sampleUnit = Math.round(sample.avgBuyPrice / sample.quantity);
    detectedCostMode = 'TOTAL_COST';
    detectedCostReason = `Hệ thống phát hiện cột Giá vốn trong file là Tổng số tiền bỏ ra (VD: ${sample.code} ${sample.quantity.toLocaleString('vi-VN')} ${sample.unit} có Giá vốn ${sample.avgBuyPrice.toLocaleString('vi-VN')} đ → Đơn giá TB ~${sampleUnit.toLocaleString('vi-VN')} đ) nên đã tự động bật chế độ chia cho Số lượng.`;
  }

  return {
    fileName: file.name,
    validRows,
    issues,
    totalRows: rawObjects.length,
    detectedCostMode,
    detectedCostReason,
  };
}

export function downloadWealthExcelTemplate(): void {
  const sampleRows = [
    {
      Ma: 'MBB',
      Ten_Tai_San: 'Ngân hàng TMCP Quân Đội (MBB)',
      Loai: 'Cổ phiếu',
      San_Luu_Giu: 'VPS',
      So_Luong: 5000,
      Don_Vi: 'CP',
      Gia_Von_TB_VND: 24500,
      Gia_Hien_Tai_Tu_Nhap: 0,
      Ngay_Mua: '2026-06-15',
      Ghi_Chu: 'Nhập ĐƠN GIÁ mua trung bình 1 CP (VD: 24500, KHÔNG nhập tổng tiền)',
    },
    {
      Ma: 'VESAF',
      Ten_Tai_San: 'Quỹ mở cổ phiếu VinaCapital VESAF',
      Loai: 'Chứng chỉ quỹ',
      San_Luu_Giu: 'ZaloPay',
      So_Luong: 2500,
      Don_Vi: 'CCQ',
      Gia_Von_TB_VND: 28200,
      Gia_Hien_Tai_Tu_Nhap: 0,
      Ngay_Mua: '2026-05-10',
      Ghi_Chu: 'Mua định kỳ hàng tháng trên ZaloPay',
    },
    {
      Ma: 'E1VFVN30',
      Ten_Tai_San: 'Quỹ ETF DCVFMVN30',
      Loai: 'Chứng chỉ quỹ',
      San_Luu_Giu: 'SSI',
      So_Luong: 3000,
      Don_Vi: 'CP',
      Gia_Von_TB_VND: 22100,
      Gia_Hien_Tai_Tu_Nhap: 0,
      Ngay_Mua: '2026-04-02',
      Ghi_Chu: 'ETF VN30 trên tài khoản SSI',
    },
    {
      Ma: 'VFF',
      Ten_Tai_San: 'Quỹ trái phiếu VinaCapital VFF',
      Loai: 'Chứng chỉ quỹ',
      San_Luu_Giu: 'TCBS',
      So_Luong: 4000,
      Don_Vi: 'CCQ',
      Gia_Von_TB_VND: 25800,
      Gia_Hien_Tai_Tu_Nhap: 0,
      Ngay_Mua: '2026-03-18',
      Ghi_Chu: 'Quỹ trái phiếu phòng thủ tại TCBS',
    },
    {
      Ma: 'GOLD_9999',
      Ten_Tai_San: 'Vàng nhẫn trơn 9999',
      Loai: 'Vàng vật chất',
      San_Luu_Giu: 'Vàng vật chất',
      So_Luong: 10,
      Don_Vi: 'Chỉ',
      Gia_Von_TB_VND: 8300000,
      Gia_Hien_Tai_Tu_Nhap: 0,
      Ngay_Mua: '2026-02-20',
      Ghi_Chu: 'Đơn giá 1 chỉ vàng nhẫn 9999 (dùng GOLD_SJC cho vàng miếng SJC)',
    },
  ];

  const guideRows = [
    {
      Cot: 'Ma',
      Bat_Buoc: 'Có',
      Gia_Tri_Hop_Le: 'Mã cổ phiếu (FPT, MBB, SSI...), mã CCQ (VESAF, DCDS, VFF...), GOLD_SJC, GOLD_9999, CASH_VND',
    },
    {
      Cot: 'Gia_Von_TB_VND',
      Bat_Buoc: 'Có',
      Gia_Tri_Hop_Le: 'ĐƠN GIÁ mua trung bình của 1 CP / 1 CCQ / 1 Chỉ (VD: 28505). Nếu muốn nhập Tổng số tiền đã bỏ ra, hãy đổi tên cột thành Tong_Gia_Von_VND hoặc chọn chế độ Tổng giá vốn khi xem trước Import.',
    },
    {
      Cot: 'Loai',
      Bat_Buoc: 'Tự suy luận nếu trống',
      Gia_Tri_Hop_Le: 'Cổ phiếu | Chứng chỉ quỹ | Vàng vật chất | Tiền mặt',
    },
    {
      Cot: 'San_Luu_Giu',
      Bat_Buoc: 'Khuyến nghị',
      Gia_Tri_Hop_Le: 'VPS | SSI | ZaloPay | TCBS | Vàng vật chất | Nơi khác',
    },
    {
      Cot: 'Don_Vi',
      Bat_Buoc: 'Tự suy luận nếu trống',
      Gia_Tri_Hop_Le: 'CP | CCQ | Chỉ | Lượng | VND',
    },
    {
      Cot: 'Gia_Hien_Tai_Tu_Nhap',
      Bat_Buoc: 'Không',
      Gia_Tri_Hop_Le: 'Để 0 hoặc trống để hệ thống tự cập nhật giá trực tuyến; nhập số VNĐ nếu muốn cố định giá riêng.',
    },
    {
      Cot: 'Ngay_Mua',
      Bat_Buoc: 'Không',
      Gia_Tri_Hop_Le: 'Định dạng YYYY-MM-DD hoặc DD/MM/YYYY (VD: 2026-06-15 hoặc 15/06/2026)',
    },
  ];

  const wb = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.json_to_sheet(sampleRows);
  dataSheet['!cols'] = [
    { wch: 14 },
    { wch: 36 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
    { wch: 10 },
    { wch: 18 },
    { wch: 20 },
    { wch: 14 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Tong_Tai_San');

  const guideSheet = XLSX.utils.json_to_sheet(guideRows);
  guideSheet['!cols'] = [{ wch: 22 }, { wch: 22 }, { wch: 84 }];
  XLSX.utils.book_append_sheet(wb, guideSheet, 'Huong_Dan');

  XLSX.writeFile(wb, 'mau-import-tong-tai-san.xlsx');
}
