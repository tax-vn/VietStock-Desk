// 3-Tier Automatic AI Fallback Pipeline for VietStock Desk
// Tier 1 (Primary, 0 VND, no API key): Cloudflare Workers AI (env.AI.run)
// Tier 2 (Fallback 1, 0 VND, ultra-fast): Groq API (https://api.groq.com/openai/v1/chat/completions)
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
}

export interface StructuredAiFailure {
  ok: false;
  status: number;
  error: string;
  attemptedTiers: string[];
}

const DEFAULT_CF_PRIMARY_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const DEFAULT_CF_SECONDARY_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

function isValidSecret(raw: string | undefined, placeholder: string): string | null {
  const val = (raw || '').trim();
  if (!val || val === placeholder) return null;
  return val;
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

  // Strip ```json ... ``` or ``` ... ``` fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Attempt extracting the outermost balanced JSON object
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Recursively validates and lightly coerces JSON output against our strict endpoint schema
 * so open-weight models (Workers AI / Groq) never break frontend rendering with missing fields or wrong types.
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

    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!(reqKey in inputObj) || inputObj[reqKey] === undefined || inputObj[reqKey] === null) {
          return { ok: false, reason: `Thiếu trường bắt buộc ${path}.${reqKey}` };
        }
      }
    }

    if (schema.properties) {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        if (propKey in inputObj && inputObj[propKey] !== undefined && inputObj[propKey] !== null) {
          const check = validateAndNormalizeAgainstSchema(
            inputObj[propKey],
            propSchema,
            `${path}.${propKey}`
          );
          if (!check.ok) return check;
          outObj[propKey] = check.value;
        }
      }
    }
    return { ok: true, value: outObj };
  }

  if (expectedType === 'array') {
    if (!Array.isArray(value)) {
      return { ok: false, reason: `${path} phải là array` };
    }
    if (!schema.items) return { ok: true, value };
    const normalizedItems: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const itemCheck = validateAndNormalizeAgainstSchema(value[i], schema.items, `${path}[${i}]`);
      if (!itemCheck.ok) return itemCheck;
      normalizedItems.push(itemCheck.value);
    }
    return { ok: true, value: normalizedItems };
  }

  if (expectedType === 'number' || expectedType === 'integer') {
    let num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
    if (!Number.isFinite(num)) {
      return { ok: false, reason: `${path} phải là số hợp lệ` };
    }
    if (expectedType === 'integer') num = Math.round(num);
    return { ok: true, value: num };
  }

  if (expectedType === 'boolean') {
    if (typeof value === 'boolean') return { ok: true, value };
    if (value === 'true') return { ok: true, value: true };
    if (value === 'false') return { ok: true, value: false };
    return { ok: false, reason: `${path} phải là boolean` };
  }

  if (expectedType === 'string') {
    const str = typeof value === 'string' ? value : String(value);
    if (Array.isArray(schema.enum) && schema.enum.length > 0 && !schema.enum.includes(str)) {
      const normalizedEnum = str
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'D')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (schema.enum.includes(normalizedEnum)) {
        return { ok: true, value: normalizedEnum };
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
- Đảm bảo có ĐẦY ĐỦ tất cả các khóa bắt buộc, đúng tên trường, đúng kiểu dữ liệu (string/number/array/object) và đúng giá trị enum theo JSON Schema dưới đây:
${JSON.stringify(schema)}`;
}

function extractCloudflareAiOutput(rawResult: unknown): unknown {
  if (!rawResult || typeof rawResult !== 'object') return rawResult;
  const obj = rawResult as Record<string, unknown>;
  if ('response' in obj && obj.response !== undefined) {
    return obj.response;
  }
  if (Array.isArray(obj.choices) && obj.choices.length > 0) {
    const first = obj.choices[0] as { message?: { content?: unknown } };
    if (first?.message?.content !== undefined) {
      return first.message.content;
    }
  }
  return rawResult;
}

async function runTier1CloudflareWorkersAi(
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

  const configuredModel = (env.CF_AI_MODEL || '').trim();
  const candidateModels = configuredModel
    ? [configuredModel]
    : [DEFAULT_CF_PRIMARY_MODEL, DEFAULT_CF_SECONDARY_MODEL];

  const strictSystemPrompt = buildStrictJsonSystemPrompt(req.systemInstruction, req.schema);
  const messages = [
    { role: 'system', content: strictSystemPrompt },
    { role: 'user', content: req.input },
  ];

  const errors: string[] = [];

  for (const model of candidateModels) {
    // Attempt 1: Native JSON Schema constrained decoding on Workers AI
    // Attempt 2: Standard json_object mode if a specific model rejects json_schema
    const formatAttempts: Array<Record<string, unknown>> = [
      {
        type: 'json_schema',
        json_schema: {
          name: req.taskName,
          schema: req.schema,
        },
      },
      { type: 'json_object' },
    ];

    for (const responseFormat of formatAttempts) {
      try {
        const rawRes = await env.AI.run(model, {
          messages,
          max_tokens: 4096,
          temperature: 0.2,
          response_format: responseFormat,
        });

        const payload = extractCloudflareAiOutput(rawRes);
        const parsed = parseStructuredJson(payload);
        if (!parsed) {
          errors.push(`${model} (${String(responseFormat.type)}): JSON không hợp lệ`);
          continue;
        }

        const validated = validateAndNormalizeAgainstSchema(parsed, req.schema);
        if (!validated.ok) {
          errors.push(`${model} (${String(responseFormat.type)}): ${validated.reason}`);
          continue;
        }

        return {
          ok: true,
          data: validated.value as Record<string, unknown>,
          model,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${model} (${String(responseFormat.type)}): ${msg.slice(0, 120)}`);
        // If rate-limited, quota-exhausted, or model unavailable, move immediately to next model/tier
        if (/429|quota|limit|neuron|overloaded|timeout/i.test(msg)) {
          break;
        }
      }
    }
  }

  return {
    ok: false,
    reason: errors.join(' | ') || 'Cloudflare Workers AI không trả về kết quả hợp lệ',
  };
}

async function runTier2GroqApi(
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

  const model = (env.GROQ_MODEL || '').trim() || DEFAULT_GROQ_MODEL;
  const strictSystemPrompt = buildStrictJsonSystemPrompt(req.systemInstruction, req.schema);

  try {
    const resp = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 4096,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: strictSystemPrompt },
          { role: 'user', content: req.input },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        status: resp.status,
        reason: `Groq HTTP ${resp.status}: ${errText.slice(0, 140)}`,
      };
    }

    const body = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = body?.choices?.[0]?.message?.content;
    const parsed = parseStructuredJson(content);
    if (!parsed) {
      return {
        ok: false,
        status: 502,
        reason: 'Groq không trả về đối tượng JSON hợp lệ',
      };
    }

    const validated = validateAndNormalizeAgainstSchema(parsed, req.schema);
    if (!validated.ok) {
      return {
        ok: false,
        status: 502,
        reason: `Groq sai cấu trúc schema: ${validated.reason}`,
      };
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
        thinking_level: 'high',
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
      reason: msg.slice(0, 160),
    };
  }
}

/**
 * Executes a structured JSON AI task through the 3-Tier Automatic Fallback Pipeline:
 * 1) Cloudflare Workers AI (env.AI.run) — 0 VND, zero API key
 * 2) Groq API (GROQ_API_KEY) — 0 VND free tier, ultra-fast
 * 3) Google Gemini API (GEMINI_API_KEY) — backward-compatible final fallback
 */
export async function runStructuredAiWithFallback<
  T extends Record<string, unknown> = Record<string, unknown>,
>(req: StructuredAiRequest, env: AiPipelineEnv): Promise<StructuredAiSuccess<T> | StructuredAiFailure> {
  const attemptedTiers: string[] = [];
  const tierDiagnostics: string[] = [];
  let configuredTierCount = 0;
  let lastHttpStatus = 502;

  // Tier 1: Cloudflare Workers AI
  const t1 = await runTier1CloudflareWorkersAi(req, env);
  if (t1.ok) {
    attemptedTiers.push(`tier1:cf-ai(${t1.model}):ok`);
    return {
      ok: true,
      data: t1.data as T,
      provider: 'cloudflare-workers-ai',
      model: t1.model,
      attemptedTiers,
    };
  }
  if (!t1.skipped) {
    configuredTierCount += 1;
    attemptedTiers.push('tier1:cf-ai:failed');
    tierDiagnostics.push(`Tầng 1 (Workers AI): ${t1.reason}`);
    console.warn(`[AI Pipeline][${req.taskName}] Tier 1 (Workers AI) failed -> falling back to Tier 2:`, t1.reason);
  } else {
    attemptedTiers.push('tier1:cf-ai:skipped');
  }

  // Tier 2: Groq API
  const t2 = await runTier2GroqApi(req, env);
  if (t2.ok) {
    attemptedTiers.push(`tier2:groq(${t2.model}):ok`);
    return {
      ok: true,
      data: t2.data as T,
      provider: 'groq',
      model: t2.model,
      attemptedTiers,
    };
  }
  if (!t2.skipped) {
    configuredTierCount += 1;
    if (t2.status) lastHttpStatus = t2.status;
    attemptedTiers.push('tier2:groq:failed');
    tierDiagnostics.push(`Tầng 2 (Groq): ${t2.reason}`);
    console.warn(`[AI Pipeline][${req.taskName}] Tier 2 (Groq) failed -> falling back to Tier 3:`, t2.reason);
  } else {
    attemptedTiers.push('tier2:groq:skipped');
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
    };
  }
  if (!t3.skipped) {
    configuredTierCount += 1;
    if (t3.status) lastHttpStatus = t3.status;
    attemptedTiers.push('tier3:gemini:failed');
    tierDiagnostics.push(`Tầng 3 (Gemini): ${t3.reason}`);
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

  if (lastHttpStatus === 429) {
    return {
      ok: false,
      status: 429,
      attemptedTiers,
      error:
        'Cả 3 tầng AI dự phòng đều đang quá tải tạm thời. Vui lòng chờ vài giây rồi thử lại.',
    };
  }

  return {
    ok: false,
    status: lastHttpStatus >= 400 && lastHttpStatus < 500 ? lastHttpStatus : 502,
    attemptedTiers,
    error: `Không thể hoàn tất phân tích AI qua hệ thống dự phòng 3 tầng lúc này (${tierDiagnostics.slice(-1)[0]?.slice(0, 140) || 'Lỗi kết nối'}).`,
  };
}
