/* providers.sys.mjs — 内置 LLM provider 元数据 + 从 ConfigStore 构造 LlmClient。
 *
 * 与 settings/agent.example.json 对应；内置 provider 使用 OpenAI Chat Completions，
 * 自定义端点可选择 OpenAI Chat/Responses、Anthropic Messages 或 Gemini GenerateContent。React 面板用 listProviders() 渲染下拉，用
 * buildClientFromStore() 在发送时构造 LlmClient。
 */
import { LlmClient, PROTOCOLS, openCodeRequestHeaders, protocolSupportsReasoningEffort } from "./LlmClient.sys.mjs";

/** 设置页“协议”下拉的选项；reasoningEffort 标明该协议是否显示 OpenAI 形态的思考等级。 */
export const CUSTOM_PROTOCOL_OPTIONS = Object.freeze(
  [
    [PROTOCOLS.OPENAI, "OpenAI 兼容（/v1/chat/completions）"],
    [PROTOCOLS.OPENAI_RESPONSES, "OpenAI Responses API（/v1/responses）"],
    [PROTOCOLS.ANTHROPIC, "Anthropic 兼容（/v1/messages）"],
    [PROTOCOLS.GEMINI, "Google Gemini 原生（GenerateContent）"],
  ].map(([value, label]) => Object.freeze({ value, label, reasoningEffort: protocolSupportsReasoningEffort(value) }))
);
import { normalizeReasoningEffort } from "./ReasoningEffort.sys.mjs";

/** 内置 Claude 模型（Anthropic 协议自定义端点用；中转站 /v1/models 往往列不出 Claude）。
 *  首项为默认。如需别的版本，设置里仍可「手动输入」。 */
export const ANTHROPIC_MODELS = [
  "claude-opus-4-7",
  "claude-sonnet-4-6",
  "claude-opus-4-6",
  "claude-opus-4-5",
  "claude-sonnet-4-5",
  "claude-opus-4-1-20250805",
  "claude-opus-4-20250514",
  "claude-sonnet-4-20250514",
];

export const BUILTIN_PROVIDERS = Object.freeze({
  // 内置 Provider 当前使用 OpenAI Chat Completions；协议选择只影响自定义端点。
  // 2026 模型：deepseek-v4-flash(标准) / deepseek-v4-pro(推理/思考档)。旧名 chat/reasoner 兼容。
  // Agent 默认 deepseek-v4-flash：支持 function calling(工具调用)，是工具驱动 Agent 的必需。
  // deepseek-v4-pro 是推理/思考档：**支持工具调用**（实测能连跑上百次工具——之前"不支持 tools 会 400"的判断错了）。
  //   但思考链长，在**超长上下文 + 高频工具调用**下，到「思考完→发起调用」边界容易退化成纯文字 → drift 中断；
  //   长工具循环（逆向常上百轮）不如 flash 稳。→ pro 适合"难点单步深度分析"；**驱动这种工具重的 Agent 用 flash**（难站直接上 Claude）。
  // ★1M 上下文：V4 全线原生支持 1M，且**官方 API 默认就是 1M**（无需任何标记）→ Agent 已把
  //   deepseek-v4-* 直接识别为 1M 档。（Claude Code 那种 [1m] 标记是它中间层的约定，直连 API 不需要、还会 400。）
  deepseek: {
    label: "DeepSeek",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com",
    chatPath: "/v1/chat/completions",
    defaultModel: "deepseek-v4-flash",
    models: ["deepseek-v4-flash", "deepseek-v4-pro", "deepseek-v4-flash-vision-exp", "deepseek-chat", "deepseek-reasoner"],
  },
  // 智谱 GLM（z.ai / bigmodel，OpenAI 协议；端点是 /api/paas/v4，**不是** /v1）。
  // glm-5.1 = 推理 + 工具调用（已验证 function calling 可用，能驱动 Agent）；带 reasoning_content。
  // -turbo 更快、-air 更省。API key 直接作 Bearer（无需 JWT）。
  zhipu: {
    label: "智谱 GLM",
    protocol: "openai",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    chatPath: "/chat/completions",
    defaultModel: "glm-5.1",
    models: ["glm-5.1", "glm-5", "glm-5-turbo", "glm-4.6v", "glm-4.7", "glm-4.6", "glm-4.5-air"],
  },
  // Kimi（Moonshot AI，OpenAI 协议）。kimi-k2.6 = 最新旗舰：1T MoE 多模态 agentic 模型、256k 上下文、
  // 强工具调用 + 长程代码（适合驱动本 Agent）。★旧 kimi-k2-*(0711/turbo) 系列 2026-05-25 已下线 → 用 kimi-k2.6。
  // China 直连用 api.moonshot.cn；国际版改 baseUrl 为 https://api.moonshot.ai。API key 直接作 Bearer。
  kimi: {
    label: "Kimi (Moonshot)",
    protocol: "openai",
    baseUrl: "https://api.moonshot.cn",
    chatPath: "/v1/chat/completions",
    defaultModel: "kimi-k2.6",
    models: ["kimi-k2.6", "kimi-k2.5", "moonshot-v1-128k", "moonshot-v1-32k", "moonshot-v1-8k"],
  },
  // MiniMax（OpenAI 兼容）。MiniMax-M3 = 最新 M 系：1M 上下文、agentic 推理 + 工具调用 + 代码（支持 stream/tools）。
  // ★端点按账号地区：国际版 https://api.minimax.io（已文档确认）；China 直连用 https://api.minimaxi.com。
  // 若用中转站，改用 custom provider 填中转 baseUrl/模型名。
  minimax: {
    label: "MiniMax",
    protocol: "openai",
    baseUrl: "https://api.minimaxi.com",
    chatPath: "/v1/chat/completions",
    defaultModel: "MiniMax-M3",
    models: ["MiniMax-M4", "MiniMax-M3", "MiniMax-M2.7", "MiniMax-M2.5", "MiniMax-M2.1", "MiniMax-M2"],
  },
  // 通义千问（阿里 DashScope，OpenAI 兼容；端点是 /compatible-mode/v1，不是 /v1）。qwen3-max = 最新旗舰
  // （强工具调用，适合驱动 Agent）；qwen-plus 均衡、qwen-turbo / qwen3.5-flash 更快更省。API key 直接作 Bearer。
  // China 直连用 dashscope.aliyuncs.com；国际版改 baseUrl 为 https://dashscope-intl.aliyuncs.com/compatible-mode/v1。
  qwen: {
    label: "通义千问 (Qwen)",
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    chatPath: "/chat/completions",
    defaultModel: "qwen3-max",
    models: ["qwen3-max", "qwen3.5-flash", "qwen3-vl-plus", "qwen-max-latest", "qwen-plus", "qwen-turbo"],
  },
  // 自定义端点：URL/token/协议/模型全部在设置里填；支持 OpenAI Chat/Responses、Anthropic Messages 与 Gemini GenerateContent。
  // 视觉模型(gpt-4o 等)也通过自定义端点配置（OpenAI 协议 + 视觉模型名）。
  custom: {
    label: "自定义模型端点",
    protocol: "openai", // 实际协议由 store.getCustomProtocol() 决定
    baseUrl: "", // 用户在设置里填
    chatPath: "/v1/chat/completions",
    defaultModel: "",
    models: [], // OpenAI 协议：空 → 设置里「获取模型列表」拉取
    // Anthropic 协议：网关 /v1/models 往往只列 GPT(且未必可用)、列不出 Claude，
    // 所以内置一份 Claude 模型供选（不用拉取/不用手填）。
    anthropicModels: ANTHROPIC_MODELS,
  },
});

/**
 * 规范化用户填写的 Base URL：去空白与末尾斜杠；误贴完整 chat/models 端点时剥掉尾段，
 * 只留 API 根地址（如 …/v1/chat/completions → …/v1）。
 * @param {string} raw
 * @returns {string}
 */
export function normalizeBaseUrl(raw) {
  // 请求路径是拼在 base 后面的，base 带 ?query/#hash 没有意义；误贴的 Gemini 端点还会把 key 带在 ?key= 里。
  let u = String(raw || "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  // Gemini：…/models/<model>:generateContent、…/models/<model>（opencode 端点表的写法）都剥到版本根。
  u = u.replace(/\/models\/[^/]+?(?::(?:generateContent|streamGenerateContent))?$/i, "");
  u = u.replace(/:(?:generateContent|streamGenerateContent)$/i, "");
  u = u.replace(/\/(chat\/completions|completions|messages|responses|models)$/i, "");
  return u.replace(/\/+$/, "");
}

/** baseUrl 路径里是否已含版本段（/v1、/v4、/v1beta、/v1beta/openai …）。只看 path 不看 host，
 *  且不限结尾——Gemini 兼容根 …/v1beta/openai 这种版本段后还有后缀的也算（再叠 /v1 必 404）。 */
function hasVersionSegment(base) {
  const path = String(base).replace(/^https?:\/\/[^/]*/i, "");
  return /\/v\d+[a-z]*(?:\.\d+)?(?:\/|$)/i.test(path);
}

/**
 * 自定义端点的 chat 路径：baseUrl 已带版本段就不再叠 /v1（否则 …/v1/v1/chat/completions 必 404）。
 * @param {"openai"|"openai-responses"|"anthropic"|"gemini"} protocol
 * @param {string} baseUrl
 * @returns {string}
 */
export function resolveChatPath(protocol, baseUrl) {
  const versioned = hasVersionSegment(normalizeBaseUrl(baseUrl));
  if (protocol === "anthropic") {
    return versioned ? "/messages" : "/v1/messages";
  }
  if (protocol === "openai-responses") {
    return versioned ? "/responses" : "/v1/responses";
  }
  if (protocol === "gemini") {
    return versioned ? "/models" : "/v1beta/models";
  }
  return versioned ? "/chat/completions" : "/v1/chat/completions";
}

/**
 * 从配置的端点动态拉取可用模型列表。不再死拼 /v1/models：按 baseUrl 形态生成候选路径逐个探测
 * （带版本段 → 先 {base}/models 再 {base}/v1/models；否则反序），兼容 OpenAI(/v1/models)、
 * 智谱(/api/paas/v4/models)、DashScope(/compatible-mode/v1/models) 等。
 * 401/403 视为「路径已对、Key 不对」直接报 Key 问题；全部失败时列出每个尝试的 URL 与状态。
 * @param {string} baseUrl
 * @param {string} [token]
 * @returns {Promise<string[]>}
 */
export async function fetchModels(baseUrl, token, protocol = "openai") {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) {
    throw new Error("请先填写 Base URL");
  }
  if (!/^https?:\/\//i.test(base)) {
    throw new Error("Base URL 需以 http:// 或 https:// 开头");
  }
  const candidates =
    protocol === "gemini"
      ? [hasVersionSegment(base) ? base + "/models" : base + "/v1beta/models"]
      : hasVersionSegment(base)
        ? [base + "/models", base + "/v1/models"]
        : [base + "/v1/models", base + "/models"];
  // 同时带 OpenAI(Bearer) 与 Anthropic(x-api-key+version) 两套鉴权头：OpenAI 网关忽略多余头，
  // Anthropic 官方/同款网关只认 x-api-key——只发 Bearer 会把有效 key 误报成 401。
  const headers = openCodeRequestHeaders(base);
  if (token) {
    if (protocol === "gemini") {
      headers["x-goog-api-key"] = token;
    } else {
      headers.Authorization = "Bearer " + token;
      headers["x-api-key"] = token;
      headers["anthropic-version"] = "2023-06-01";
    }
  }
  const attempts = [];
  for (const url of candidates) {
    let resp;
    try {
      resp = await fetch(url, { headers });
    } catch (e) {
      attempts.push(`${url} → 网络错误：${(e && e.message) || e}`);
      continue;
    }
    const isHtml = /html/i.test(resp.headers.get("content-type") || "");
    if (resp.ok) {
      let j = null;
      try {
        j = await resp.json();
      } catch (_) {}
      const arr =
        j && (Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : Array.isArray(j) ? j : null);
      if (arr) {
        const names = arr
          .filter(
            m =>
              protocol !== "gemini" ||
              !Array.isArray(m?.supportedGenerationMethods) ||
              m.supportedGenerationMethods.includes("generateContent")
          )
          .map(m => (typeof m === "string" ? m : m && (m.id || m.name || m.model)))
          .filter(name => typeof name === "string" && name)
          .map(name => (protocol === "gemini" ? name.replace(/^models\//, "") : name));
        if (names.length) {
          return names;
        }
        attempts.push(`${url} → 200 但模型列表为空`);
      } else {
        attempts.push(`${url} → 200 但${isHtml ? "返回的是网页(HTML)，不是 API 地址" : "响应不是模型列表 JSON"}`);
      }
      continue;
    }
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(
        `API Key 无效或未填写（模型端点已找到：${url}，HTTP ${resp.status}）。` +
          `若确认 Key 无误，可能是该端点鉴权方式特殊——可直接手动输入模型名使用。`
      );
    }
    attempts.push(`${url} → HTTP ${resp.status}${isHtml ? "（返回网页，疑似不是 API 地址）" : ""}`);
  }
  throw new Error(
    "获取模型失败，已尝试：\n" +
      attempts.join("\n") +
      "\nBase URL 应为 API 服务根地址（如 https://api.deepseek.com 或 " +
      "https://dashscope.aliyuncs.com/compatible-mode/v1），而非文档/控制台页面。"
  );
}

/** 模型配置里「图片输入」的取值：auto=按模型名判断，on=支持看图，off=不支持（图片不发给模型）。 */
export const IMAGE_INPUT_SETTINGS = Object.freeze(["auto", "on", "off"]);

// 按模型名判断能不能看图。各家新模型出得快，这里只认有把握的：认不出返回 null（不知道），由设置里的
// 「图片输入」兜底。先认多模态标记，再认整个系列。
const IMAGE_MARKER = /(^|[-_.:])(vl\d*|vlm|vision|omni|ocr)([-_.:]|$)|vision/;
const IMAGE_RULES = [
  // [正则, 结果]，按顺序第一条匹配的算数
  [/(^|[./:_-])claude-(2|instant)/, false], // Bedrock 的 id 是 us.anthropic.claude-…
  [/(^|[./:_-])claude/, true],
  [/^gemini-(1\.0-pro|pro)$/, false],
  [/^gemini|^gemma-?[3-9]|^learnlm/, true],
  [/^(gpt-3\.5|gpt-4(-\d{4})?$|gpt-4-32k|gpt-oss)/, false],
  [/^(chatgpt-4o|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-4-turbo|gpt-[5-9]|codex-mini|computer-use)/, true],
  [/^(o[13]-mini|o1-preview)/, false],
  [/^(o1|o3|o4)([-.]|$)/, true],
  [/^grok-(4|[2-9]-vision|vision)/, true],
  [/^grok/, false],
  [/^(llama-?4|pixtral|mistral-(medium|small)-3|qvq|cogvlm|internvl|minicpm-v|llava)/, true],
  [/^qwen3\.\d+/, true], // qwen3.5 起原生多模态
  [/^(qwen3?-max|qwen-plus|qwen-turbo|qwen-long|qwen[\d.]*-coder|qwq|qwen[\d.]*-\d+b)/, false],
  [/^glm-[\d.]+v/, true],
  [/^glm-/, false],
  [/^(kimi-k2\.\d|kimi-latest|kimi-thinking-preview)/, true], // K2.5 起原生多模态
  [/^(kimi-k2|moonshot-v1-(8k|32k|128k|auto)$)/, false],
  [/^deepseek/, false], // 只有带 vision/vl 标记的（如 deepseek-v4-flash-vision-exp）能看图，前面已经认过
  [/^minimax-m([4-9]|\d{2})/, true], // MiniMax-M4 起原生图文多模态
  [/^(minimax-m[12]|abab)/, false],
  [/^(doubao-seed-(1\.[6-9]|[2-9])|doubao-1\.5-(vision|thinking-vision))/, true],
];

/**
 * 按模型名判断能不能看图：true 支持，false 不支持（图片发过去会被拒），null 认不出。
 * 名字可以带网关前缀（openai/gpt-4o、models/gemini-2.5-pro）和 [1m] 这类标记。
 * @param {string} model
 * @returns {boolean|null}
 */
export function imageInputSupport(model) {
  const full = String(model || "").trim().toLowerCase().replace(/\s*\[\d+[a-z]?\]\s*$/, "");
  if (!full) {
    return null;
  }
  const name = full.split("/").pop();
  if (IMAGE_MARKER.test(name)) {
    return true;
  }
  for (const [pattern, result] of IMAGE_RULES) {
    if (pattern.test(name)) {
      return result;
    }
  }
  return null;
}

/**
 * 当前配置能不能把图片发给模型。setting 是模型配置里的「图片输入」（auto/on/off），auto 时按模型名判断。
 * 返回 { supported: true|false|null, auto: 按名字判断的结果, setting }。
 * supported=false：粘贴的图片不能发，历史里的图片换成文字说明；null：不确定，允许发，发不过去会报错；
 * 截图回喂给模型只在 supported=true 时做。
 */
export function resolveImageInput(setting, model) {
  const s = IMAGE_INPUT_SETTINGS.includes(setting) ? setting : "auto";
  const auto = imageInputSupport(model);
  return { supported: s === "on" ? true : s === "off" ? false : auto, auto, setting: s };
}

/** 兼容旧调用：确定能看图才算。 */
export function isVisionModel(model) {
  return imageInputSupport(model) === true;
}

/** 给 SettingsPane 下拉用。baseUrl 供「获取模型列表」对内置 provider 动态拉取。 */
export function listProviders() {
  return Object.entries(BUILTIN_PROVIDERS).map(([id, p]) => ({
    id,
    label: p.label,
    baseUrl: p.baseUrl,
    models: p.models,
    defaultModel: p.defaultModel,
    anthropicModels: p.anthropicModels || [],
  }));
}

/**
 * 从 ConfigStore（+ 可选 overrides）构造 LlmClient。
 * @param {object} store  ConfigStore 实例
 * @param {object} [overrides] { provider, apiKey, model, baseUrl, reasoningEffort, sessionId }
 * @returns {LlmClient}
 */
export function buildClientFromStore(store, overrides = {}) {
  // vNext：优先使用当前命名模型配置；旧 ConfigStore getter 仍作为兼容兜底。
  const profile =
    !overrides.provider && store.getActiveModelProfile ? store.getActiveModelProfile() : null;
  const id = overrides.provider || (profile && profile.provider) || store.getActiveProvider();
  const p = BUILTIN_PROVIDERS[id];
  if (!p) {
    throw new Error(`unknown provider: ${id}`);
  }
  let protocol = p.protocol;
  let baseUrl = overrides.baseUrl || p.baseUrl;
  let chatPath = p.chatPath;
  let reasoningEffort = "auto";
  if (id === "custom") {
    protocol =
      (profile && profile.protocol) ||
      (store.getCustomProtocol && store.getCustomProtocol()) ||
      "openai";
    baseUrl = normalizeBaseUrl(
      overrides.baseUrl ||
        (profile && profile.baseUrl) ||
        (store.getCustomBaseUrl && store.getCustomBaseUrl()) ||
        ""
    );
    chatPath = resolveChatPath(protocol, baseUrl);
    reasoningEffort = normalizeReasoningEffort(
      overrides.reasoningEffort ??
        (profile && profile.reasoningEffort) ??
        (store.getCustomReasoningEffort && store.getCustomReasoningEffort()) ??
        "auto"
    );
  }
  if (!baseUrl) {
    throw new Error(`provider "${id}" 未配置 Base URL（请在设置里填写自定义端点地址）`);
  }
  return new LlmClient({
    protocol,
    providerId: id,
    sessionId: overrides.sessionId,
    baseUrl,
    chatPath,
    apiKey: overrides.apiKey || (profile && profile.apiKey) || store.getApiKey(id),
    model: overrides.model || (profile && profile.model) || store.getModel(id) || p.defaultModel,
    promptCacheMode:
      overrides.promptCacheMode ||
      (store.getPromptCacheMode && store.getPromptCacheMode()) ||
      "auto",
    promptCacheTtl:
      overrides.promptCacheTtl ||
      (store.getPromptCacheTtl && store.getPromptCacheTtl()) ||
      "default",
    request: {
      // Anthropic extended thinking uses a different object shape and token
      // budget contract; do not translate an OpenAI-compatible level into it.
      reasoning_effort: protocolSupportsReasoningEffort(protocol) ? reasoningEffort : "auto",
    },
  });
}
