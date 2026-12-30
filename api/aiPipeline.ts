// 3-Tier Automatic AI Fallback Pipeline for VietStock Desk (Reasoning-First Architecture)
// Tier 1 (Primary, 0 VND, ultra-fast deep reasoning): Groq API (openai/gpt-oss-120b, reasoning_effort: medium)
// Tier 2 (Fallback 1, 0 VND, zero API key): Cloudflare Workers AI (env.AI.run, @cf/openai/gpt-oss-120b)
// Tier 3 (Final Fallback, backward-compatible): Google Gemini API (GEMINI_API_KEY)
//
// Guarantees 100% identical JSON schema contract across all 3 tiers so Frontend never breaks.

import { GoogleGenAI } from '@google/genai';

export interface CloudflareAiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface AiPipelineEnv {
  AI?: CloudflareAiBinding;
  CF_AI_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  GEMINI_API_KEY?: string;
}

export interface JsonSchemaSpec {
  type?: string;
  properties?: Record<string, JsonSchemaSpec>;
  items?: JsonSchemaSpec;
  required?: string[];
  enum?: string[];
  [key: string]: unknown;
}

export interface StructuredAiRequest {
  taskName: string;
  systemInstruction: string;
  input: string;
  schema: JsonSchemaSpec;
}

export type AiTierProvider = 'cloudflare-workers-ai' | 'groq' | 'gemini';

export interface StructuredAiSuccess<T = Record<string, unknown>> {
  ok: true;
  data: T;
  provider: AiTierProvider;
  model: string;
  attemptedTiers: string[];
  fallbackReasons?: string[];
}

export interface StructuredAiFailure {
  ok: false;
  status: number;
  error: string;
  attemptedTiers: string[];
}

const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_FALLBACK_MODEL = 'openai/gpt-oss-20b';
const DEFAULT_CF_PRIMARY_MODEL = '@cf/openai/gpt-oss-120b';
const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_TIMEOUT_MS = 25000;
const CF_AI_TIMEOUT_MS = 35000;
const GROQ_MAX_OUTPUT_TOKENS = 8192;
const CF_AI_MAX_OUTPUT_TOKENS = 4096;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timeout sau ${Math.round(ms / 1000)}s`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isValidSecret(raw: string | undefined, placeholder: string): string | null {
  const val = (raw || '').trim();
  if (!val || val === placeholder) return null;
  return val;
}

function tryJsonParseObject(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Try stripping trailing commas before } or ] (common LLM quirk)
    try {
      const noTrailingCommas = text.replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(noTrailingCommas);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Extracts and parses a JSON object from either an already-parsed object
 * or an LLM text string (handling optional markdown code fences or stray wrapper text).
 */
function parseStructuredJson(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== 'string') return null;

  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Strip optional <think>...</think> reasoning traces if emitted by reasoning models
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Strip ```json ... ``` or ``` ... ``` fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  const direct = tryJsonParseObject(cleaned);
  if (direct) return direct;

  // Attempt extracting the outermost JSON object
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return tryJsonParseObject(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return null;
}

function normalizeToken(str: string): string {
  return str
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseFlexibleNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Handle "62/100" -> 62
  const fractionMatch = trimmed.match(/^([+-]?\d+(?:[.,]\d+)?)\s*\/\s*\d+/);
  if (fractionMatch) {
    const n = Number(fractionMatch[1].replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }

  // Strip commas when used as thousands separators, plus %, VND, spaces
  const cleaned = trimmed.replace(/,/g, '').replace(/%/g, '').trim();
  const direct = Number(cleaned);
  if (Number.isFinite(direct)) return direct;

  // Extract first signed number anywhere in string (e.g. "-47.49% (lỗ sâu)" -> -47.49)
  const numMatch = cleaned.match(/[+-]?\d+(?:\.\d+)?/);
  if (numMatch) {
    const n = Number(numMatch[0]);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function resolveEnumValue(raw: string, allowed: string[], allowFallback: boolean): string | null {
  if (allowed.includes(raw)) return raw;

  const norm = normalizeToken(raw);
  if (allowed.includes(norm)) return norm;

  // Direct prefix or contains match (e.g., "CO_CAU" -> "CO_CAU_CAT_LO", "MUA_THEM" -> "MUA_THEM_TICH_LUY")
  for (const candidate of allowed) {
    if (candidate.startsWith(norm) || norm.startsWith(candidate) || candidate.includes(norm)) {
      return candidate;
    }
  }

  // Common semantic aliases emitted by open-weight models
  const aliasMap: Record<string, string[]> = {
    // riskLevel / severity
    THAP: ['LOW', 'AN_TOAN', 'SAFE', 'NHE'],
    TRUNG_BINH: ['MEDIUM', 'MODERATE', 'VUA', 'NEUTRAL'],
    CAO: ['HIGH', 'NGUY_HIEM', 'MANH', 'CRITICAL'],
    RAT_CAO: ['VERY_HIGH', 'EXTREME', 'CRITICAL', 'KHAN_CAP'],
    LUU_Y: ['LOW', 'THAP', 'NOTE', 'INFO', 'CANH_BAO_NHE'],
    // stance
    MUA_THEM_TICH_LUY: ['MUA', 'MUA_THEM', 'TICH_LUY', 'BUY', 'ACCUMULATE'],
    TRUNG_BINH_GIA_CO_DIEU_KIEN: ['TRUNG_BINH_GIA', 'DCA', 'BINH_QUAN_GIA', 'AVERAGE_DOWN'],
    NAM_GIU_THEO_DOI: ['NAM_GIU', 'GIU', 'THEO_DOI', 'HOLD', 'WATCH'],
    CHOT_LOI_TUNG_PHAN: ['CHOT_LOI', 'TAKE_PROFIT', 'BAN_CHOT_LOI', 'TRIM'],
    CO_CAU_CAT_LO: ['CO_CAU', 'CAT_LO', 'GIAM_TY_TRONG', 'BAN', 'CUT_LOSS', 'REDUCE', 'SELL'],
    // priorityLevel
    UU_TIEN_1: ['HIGH', 'UU_TIEN', 'UU_TIEN_CAO', 'PRIORITY_1', 'TOP', 'BUY'],
    THEO_DOI_SAT: ['WATCH', 'THEO_DOI', 'MEDIUM', 'HOLD'],
    TICH_LUY: ['ACCUMULATE', 'DCA', 'MUA_TICH_LUY'],
    // news sentiment / verdict
    TICH_CUC: ['POSITIVE', 'BULLISH', 'TOT'],
    TIEU_CUC: ['NEGATIVE', 'BEARISH', 'XAU'],
    TRUNG_TINH: ['NEUTRAL', 'MIXED', 'TRUNG_LAP'],
    UU_TIEN_THEO_DOI: ['BUY', 'STRONG_WATCH', 'TICH_CUC'],
    THEO_DOI_THEM: ['WATCH', 'HOLD', 'TRUNG_TINH'],
    THAN_TRONG: ['CAUTION', 'AVOID', 'SELL', 'TIEU_CUC'],
  };

  for (const candidate of allowed) {
    const aliases = aliasMap[candidate];
    if (aliases && aliases.some((a) => norm === a || norm.includes(a))) {
      return candidate;
    }
  }

  if (allowFallback) {
    // Pick a neutral/middle option if available, otherwise first allowed value
    const preferredNeutral = allowed.find(
      (x) =>
        x === 'TRUNG_BINH' ||
        x === 'NAM_GIU_THEO_DOI' ||
        x === 'THEO_DOI_SAT' ||
        x === 'THEO_DOI_THEM' ||
        x === 'TRUNG_TINH' ||
        x === 'LUU_Y'
    );
    return preferredNeutral || allowed[0];
  }

  return null;
}

function buildSchemaDefault(schema: JsonSchemaSpec): unknown {
  if (schema.type === 'string') {
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      return resolveEnumValue('', schema.enum, true) || schema.enum[0];
    }
    return '';
  }
  if (schema.type === 'number' || schema.type === 'integer') return 0;
  if (schema.type === 'boolean') return false;
  if (schema.type === 'array') return [];
  if (schema.type === 'object') {
    const obj: Record<string, unknown> = {};
    if (schema.properties) {
      for (const [k, propSchema] of Object.entries(schema.properties)) {
        if (!schema.required || schema.required.includes(k)) {
          obj[k] = buildSchemaDefault(propSchema);
        }
      }
    }
    return obj;
  }
  return null;
}

function coerceToString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value.map(coerceToString).filter(Boolean).join('; ');
  }
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .map(coerceToString)
      .filter(Boolean)
      .join(': ');
  }
  return '';
}

/**
 * Recursively validates and resiliently normalizes JSON output against our strict endpoint schema
 * so open-weight models (Workers AI / Groq) never fail over minor formatting quirks like "47.5%",
 * enum aliases, or omitted secondary fields, while guaranteeing 100% frontend contract integrity.
 */
function validateAndNormalizeAgainstSchema(
  value: unknown,
  schema: JsonSchemaSpec,
  path = '$'
): { ok: true; value: unknown } | { ok: false; reason: string } {
  const expectedType = schema.type;

  if (expectedType === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, reason: `${path} phải là object` };
    }
    const inputObj = value as Record<string, unknown>;
    const outObj: Record<string, unknown> = { ...inputObj };

    // At root level, verify the model actually produced recognizable schema keys (at least 2 matching keys)
    if (path === '$' && schema.properties) {
      const expectedKeys = Object.keys(schema.properties);
      const matchedKeys = expectedKeys.filter(
        (k) => inputObj[k] !== undefined && inputObj[k] !== null && inputObj[k] !== ''
      );
      if (matchedKeys.length < Math.min(2, expectedKeys.length)) {
        return {
          ok: false,
          reason: `JSON thiếu hầu hết các trường chính (chỉ khớp ${matchedKeys.length}/${expectedKeys.length})`,
        };
      }
    }

    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        const propSchema = schema.properties?.[reqKey];
        const rawProp = outObj[reqKey];
        if (rawProp === undefined || rawProp === null) {
          if (propSchema) {
            outObj[reqKey] = buildSchemaDefault(propSchema);
            continue;
          }
          return { ok: false, reason: `Thiếu trường bắt buộc ${path}.${reqKey}` };
        }
      }
    }

    if (schema.properties) {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        if (propKey in outObj && outObj[propKey] !== undefined && outObj[propKey] !== null) {
          const check = validateAndNormalizeAgainstSchema(
            outObj[propKey],
            propSchema,
            `${path}.${propKey}`
          );
          if (!check.ok) {
            // For non-root nested fields, fall back to safe default rather than discarding a whole valid report
            if (path !== '$') {
              outObj[propKey] = buildSchemaDefault(propSchema);
              continue;
            }
            return check;
          }
          outObj[propKey] = check.value;
        }
      }
    }
    return { ok: true, value: outObj };
  }

  if (expectedType === 'array') {
    const arr = Array.isArray(value)
      ? value
      : value !== null && value !== undefined && typeof value === 'object'
        ? [value]
        : null;
    if (!arr) {
      return { ok: false, reason: `${path} phải là array` };
    }
    if (!schema.items) return { ok: true, value: arr };
    const normalizedItems: unknown[] = [];
    for (let i = 0; i < arr.length; i += 1) {
      const itemCheck = validateAndNormalizeAgainstSchema(arr[i], schema.items, `${path}[${i}]`);
      if (!itemCheck.ok) {
        // Skip malformed individual item if others succeed, rather than failing entire response
        continue;
      }
      normalizedItems.push(itemCheck.value);
    }
    return { ok: true, value: normalizedItems };
  }

  if (expectedType === 'number' || expectedType === 'integer') {
    let num = parseFlexibleNumber(value);
    if (num === null) {
      return { ok: false, reason: `${path} phải là số hợp lệ` };
    }
    if (expectedType === 'integer') num = Math.round(num);
    return { ok: true, value: num };
  }

  if (expectedType === 'boolean') {
    if (typeof value === 'boolean') return { ok: true, value };
    if (value === 'true' || value === 1) return { ok: true, value: true };
    if (value === 'false' || value === 0) return { ok: true, value: false };
    return { ok: false, reason: `${path} phải là boolean` };
  }

  if (expectedType === 'string') {
    const str = coerceToString(value);
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      const resolved = resolveEnumValue(str, schema.enum, true);
      if (resolved) {
        return { ok: true, value: resolved };
      }
      return {
        ok: false,
        reason: `${path} có giá trị "${str}" không thuộc enum [${schema.enum.join(', ')}]`,
      };
    }
    return { ok: true, value: str };
  }

  return { ok: true, value };
}

function buildStrictJsonSystemPrompt(systemInstruction: string, schema: JsonSchemaSpec): string {
  return `${systemInstruction}

YÊU CẦU ĐỊNH DẠNG JSON NGHIÊM NGẶT (BẮT BUỘC TUÂN THỦ):
- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm lời giải thích, không bọc markdown \`\`\`json).
- Mọi trường kiểu "number" phải là SỐ THUẦN JSON (ví dụ: -47.49, 62, không thêm dấu % hay /100).
- Viết súc tích, thực chiến (mỗi trường chuỗi 1-2 câu gọn rõ) để JSON hoàn chỉnh 100%, không bị cắt giữa chừng.
- Đảm bảo có đầy đủ khóa bắt buộc, đúng kiểu dữ liệu và đúng giá trị enum theo JSON Schema sau:
${JSON.stringify(schema)}`;
}

function extractCloudflareAiOutput(rawResult: unknown): unknown {
  if (!rawResult || typeof rawResult !== 'object') return rawResult;
  const obj = rawResult as Record<string, unknown>;

  // OpenAI Responses API format (used by @cf/openai/gpt-oss-120b and @cf/openai/gpt-oss-20b)
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text;
  }
  if (Array.isArray(obj.output) && obj.output.length > 0) {
    const textParts: string[] = [];
    for (const item of obj.output) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as {
        type?: string;
        content?: Array<{ type?: string; text?: string }> | string;
        text?: string;
      };
      if (entry.type === 'reasoning') continue;
      if (typeof entry.content === 'string' && entry.content.trim()) {
        textParts.push(entry.content);
        continue;
      }
      if (Array.isArray(entry.content)) {
        for (const part of entry.content) {
          if (part && typeof part.text === 'string' && part.text.trim()) {
            textParts.push(part.text);
          }
        }
        continue;
      }
      if (typeof entry.text === 'string' && entry.text.trim()) {
        textParts.push(entry.text);
      }
    }
    if (textParts.length > 0) {
      return textParts.join('\n');
    }
  }

  // Standard Workers AI chat/text format (Llama / Qwen / Gemma)
  if ('response' in obj && obj.response !== undefined) {
    return obj.response;
  }

  // OpenAI Chat Completions format
  if (Array.isArray(obj.choices) && obj.choices.length > 0) {
    const first = obj.choices[0] as { message?: { content?: unknown } };
    if (first?.message?.content !== undefined) {
      return first.message.content;
    }
  }
  return rawResult;
}

async function runCloudflareWorkersAiTier(
  req: StructuredAiRequest,
  env: AiPipelineEnv
): Promise<
  | { ok: true; data: Record<string, unknown>; model: string }
  | { ok: false; skipped?: boolean; reason: string }
> {
  if (!env.AI || typeof env.AI.run !== 'function') {
    return {
      ok: false,
      skipped: true,
      reason: 'Cloudflare Workers AI binding (env.AI) không khả dụng trong môi trường này',
    };
  }

  const model = (env.CF_AI_MODEL || '').trim() || DEFAULT_CF_PRIMARY_MODEL;
  const strictSystemPrompt = buildStrictJsonSystemPrompt(req.systemInstruction, req.schema);
  const isResponsesApiModel = model.includes('gpt-oss');

  try {
    const inputs: Record<string, unknown> = isResponsesApiModel
      ? {
          instructions: strictSystemPrompt,
          input: req.input,
          reasoning: { effort: 'medium' },
        }
      : {
          messages: [
            { role: 'system', content: strictSystemPrompt },
            { role: 'user', content: req.input },
          ],
          max_tokens: CF_AI_MAX_OUTPUT_TOKENS,
          temperature: 0.2,
        };

    const rawRes = await withTimeout(
      env.AI.run(model, inputs),
      CF_AI_TIMEOUT_MS,
      'Cloudflare Workers AI'
    );

    const payload = extractCloudflareAiOutput(rawRes);
    const parsed = parseStructuredJson(payload);
    if (!parsed) {
      const preview =
        typeof payload === 'string'
          ? payload.slice(0, 60).replace(/\s+/g, ' ')
          : typeof payload;
      return { ok: false, reason: `${model}: invalid-json (${preview || 'empty'})` };
    }

    const validated = validateAndNormalizeAgainstSchema(parsed, req.schema);
    if (!validated.ok) {
      return { ok: false, reason: `${model}: ${validated.reason}` };
    }

    return {
      ok: true,
      data: validated.value as Record<string, unknown>,
      model,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `${model}: ${msg.slice(0, 140)}`,
    };
  }
}

async function callGroqOnce(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userInput: string,
  useJsonFormat: boolean
): Promise<
  | { ok: true; content: string }
  | { ok: false; status: number; errText: string }
> {
  const payload: Record<string, unknown> = {
    model,
    temperature: 0.2,
    max_completion_tokens: GROQ_MAX_OUTPUT_TOKENS,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userInput },
    ],
  };
  if (model.includes('gpt-oss')) {
    payload.reasoning_effort = 'medium';
  }
  if (useJsonFormat) {
    payload.response_format = { type: 'json_object' };
  }

  const resp = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    return { ok: false, status: resp.status, errText };
  }

  const body = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return { ok: true, content: body?.choices?.[0]?.message?.content || '' };
}

async function runGroqApiTier(
  req: StructuredAiRequest,
  env: AiPipelineEnv
): Promise<
  | { ok: true; data: Record<string, unknown>; model: string }
  | { ok: false; skipped?: boolean; status?: number; reason: string }
> {
  const apiKey = isValidSecret(env.GROQ_API_KEY, 'MY_GROQ_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      skipped: true,
      reason: 'Chưa cấu hình GROQ_API_KEY',
    };
  }

  const configuredModel = (env.GROQ_MODEL || '').trim();
  const primaryModel = configuredModel || DEFAULT_GROQ_MODEL;
  const strictSystemPrompt = buildStrictJsonSystemPrompt(req.systemInstruction, req.schema);

  const attempts: Array<{ model: string; useJsonFormat: boolean }> = [
    { model: primaryModel, useJsonFormat: true },
  ];

  const enqueueModelIfMissing = (candidateModel: string) => {
    if (!attempts.some((a) => a.model === candidateModel)) {
      attempts.push({ model: candidateModel, useJsonFormat: true });
    }
  };

  let lastStatus = 502;
  let lastReason = 'Groq không phản hồi';

  try {
    for (let i = 0; i < attempts.length; i += 1) {
      const { model, useJsonFormat } = attempts[i];
      const res = await callGroqOnce(apiKey, model, strictSystemPrompt, req.input, useJsonFormat);

      if (!res.ok) {
        lastStatus = res.status;
        lastReason = `Groq(${model}) HTTP ${res.status}: ${res.errText.slice(0, 120)}`;

        // If a custom or legacy model returns 404 (deprecated/not accessible), fall back to active Groq production models
        if (res.status === 404) {
          if (model !== DEFAULT_GROQ_MODEL) {
            enqueueModelIfMissing(DEFAULT_GROQ_MODEL);
          }
          if (model !== GROQ_FALLBACK_MODEL) {
            enqueueModelIfMissing(GROQ_FALLBACK_MODEL);
          }
          continue;
        }
        // If Groq json_object validation tripped (HTTP 400 json_validate_failed), retry same model without response_format
        if (res.status === 400 && useJsonFormat) {
          attempts.push({ model, useJsonFormat: false });
          continue;
        }
        // If primary model hits free-tier TPM/request-size limit (413/429), try fast 20B fallback on Groq
        if ((res.status === 413 || res.status === 429) && model !== GROQ_FALLBACK_MODEL) {
          enqueueModelIfMissing(GROQ_FALLBACK_MODEL);
          continue;
        }
        continue;
      }

      const parsed = parseStructuredJson(res.content);
      if (!parsed) {
        lastStatus = 502;
        lastReason = `Groq(${model}) không trả về JSON hợp lệ`;
        if (useJsonFormat) {
          attempts.push({ model, useJsonFormat: false });
        }
        continue;
      }

      const validated = validateAndNormalizeAgainstSchema(parsed, req.schema);
      if (!validated.ok) {
        lastStatus = 502;
        lastReason = `Groq(${model}) sai cấu trúc schema: ${validated.reason}`;
        continue;
      }

      return {
        ok: true,
        data: validated.value as Record<string, unknown>,
        model,
      };
    }

    return {
      ok: false,
      status: lastStatus,
      reason: lastReason,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 502,
      reason: `Lỗi kết nối Groq API: ${msg.slice(0, 140)}`,
    };
  }
}

async function runTier3GeminiApi(
  req: StructuredAiRequest,
  env: AiPipelineEnv
): Promise<
  | { ok: true; data: Record<string, unknown>; model: string }
  | { ok: false; skipped?: boolean; status?: number; reason: string }
> {
  const apiKey = isValidSecret(env.GEMINI_API_KEY, 'MY_GEMINI_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      skipped: true,
      reason: 'Chưa cấu hình GEMINI_API_KEY',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const interaction = await ai.interactions.create({
      model: DEFAULT_GEMINI_MODEL,
      system_instruction: req.systemInstruction,
      input: req.input,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: req.schema,
      },
      store: false,
    });

    const rawText = interaction.output_text;
    const parsed = parseStructuredJson(rawText);
    if (!parsed) {
      return {
        ok: false,
        status: 502,
        reason: 'Gemini không trả về nội dung JSON hợp lệ',
      };
    }

    const validated = validateAndNormalizeAgainstSchema(parsed, req.schema);
    if (!validated.ok) {
      return {
        ok: false,
        status: 502,
        reason: `Gemini sai cấu trúc schema: ${validated.reason}`,
      };
    }

    return {
      ok: true,
      data: validated.value as Record<string, unknown>,
      model: DEFAULT_GEMINI_MODEL,
    };
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 502;
    const msg = err instanceof Error ? err.message : 'Lỗi kết nối tới dịch vụ Gemini AI.';
    return {
      ok: false,
      status: Number.isFinite(status) && status >= 400 ? status : 502,
      reason: msg.slice(0, 140),
    };
  }
}

/**
 * Executes a structured JSON AI task through the 3-Tier Automatic Fallback Pipeline:
 * 1) Groq API (openai/gpt-oss-120b, reasoning_effort: medium) — 0 VND, deep reasoning + ultra-fast
 * 2) Cloudflare Workers AI (env.AI.run, @cf/openai/gpt-oss-120b) — 0 VND, zero API key
 * 3) Google Gemini API (GEMINI_API_KEY) — backward-compatible final fallback
 */
export async function runStructuredAiWithFallback<
  T extends Record<string, unknown> = Record<string, unknown>,
>(req: StructuredAiRequest, env: AiPipelineEnv): Promise<StructuredAiSuccess<T> | StructuredAiFailure> {
  const attemptedTiers: string[] = [];
  const tierDiagnostics: string[] = [];
  let configuredTierCount = 0;
  let lastHttpStatus = 502;

  // Tier 1: Groq API (openai/gpt-oss-120b, reasoning_effort: medium)
  const t1 = await runGroqApiTier(req, env);
  if (t1.ok) {
    attemptedTiers.push(`tier1:groq(${t1.model}):ok`);
    return {
      ok: true,
      data: t1.data as T,
      provider: 'groq',
      model: t1.model,
      attemptedTiers,
    };
  }
  if (!t1.skipped) {
    configuredTierCount += 1;
    if (t1.status) lastHttpStatus = t1.status;
    attemptedTiers.push('tier1:groq:failed');
    tierDiagnostics.push(`T1(Groq): ${t1.reason}`);
    console.warn(`[AI Pipeline][${req.taskName}] Tier 1 (Groq) failed -> falling back to Tier 2:`, t1.reason);
  } else {
    attemptedTiers.push('tier1:groq:skipped');
  }

  // Tier 2: Cloudflare Workers AI (@cf/openai/gpt-oss-120b)
  const t2 = await runCloudflareWorkersAiTier(req, env);
  if (t2.ok) {
    attemptedTiers.push(`tier2:cf-ai(${t2.model}):ok`);
    return {
      ok: true,
      data: t2.data as T,
      provider: 'cloudflare-workers-ai',
      model: t2.model,
      attemptedTiers,
      fallbackReasons: tierDiagnostics.length > 0 ? tierDiagnostics : undefined,
    };
  }
  if (!t2.skipped) {
    configuredTierCount += 1;
    attemptedTiers.push('tier2:cf-ai:failed');
    tierDiagnostics.push(`T2(WorkersAI): ${t2.reason}`);
    console.warn(`[AI Pipeline][${req.taskName}] Tier 2 (Workers AI) failed -> falling back to Tier 3:`, t2.reason);
  } else {
    attemptedTiers.push('tier2:cf-ai:skipped');
  }

  // Tier 3: Google Gemini API
  const t3 = await runTier3GeminiApi(req, env);
  if (t3.ok) {
    attemptedTiers.push(`tier3:gemini(${t3.model}):ok`);
    return {
      ok: true,
      data: t3.data as T,
      provider: 'gemini',
      model: t3.model,
      attemptedTiers,
      fallbackReasons: tierDiagnostics.length > 0 ? tierDiagnostics : undefined,
    };
  }
  if (!t3.skipped) {
    configuredTierCount += 1;
    if (t3.status) lastHttpStatus = t3.status;
    attemptedTiers.push('tier3:gemini:failed');
    tierDiagnostics.push(`T3(Gemini): ${t3.reason}`);
    console.error(`[AI Pipeline][${req.taskName}] Tier 3 (Gemini) failed:`, t3.reason);
  } else {
    attemptedTiers.push('tier3:gemini:skipped');
  }

  if (configuredTierCount === 0) {
    return {
      ok: false,
      status: 503,
      attemptedTiers,
      error:
        'Chưa kích hoạt tầng AI nào (Cloudflare Workers AI binding env.AI, GROQ_API_KEY hoặc GEMINI_API_KEY). Vui lòng kiểm tra cấu hình trên máy chủ/Cloudflare Worker.',
    };
  }

  if (lastHttpStatus === 429 && tierDiagnostics.every((d) => d.includes('429'))) {
    return {
      ok: false,
      status: 429,
      attemptedTiers,
      error:
        'Cả 3 tầng AI dự phòng đều đang quá tải tạm thời. Vui lòng chờ vài giây rồi thử lại.',
    };
  }

  const combinedDiag = tierDiagnostics.map((d) => d.slice(0, 120)).join(' | ');
  return {
    ok: false,
    status: 502,
    attemptedTiers,
    error: `Không thể hoàn tất phân tích AI qua hệ thống dự phòng 3 tầng lúc này (${combinedDiag || 'Lỗi kết nối'}).`,
  };
}
