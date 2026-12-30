import React, { useState, useRef, useEffect, useCallback } from "react";
import MarkdownContent from "./MarkdownContent.jsx";
import { dragHasFiles, imageFilesOf, prepareImage as prepareImageFile, textWinsOverImage } from "./imageInput.js";
import { MAX_IMAGES_PER_MESSAGE, MAX_MESSAGE_IMAGE_BYTES, describeImage } from "../modules/ChatImages.sys.mjs";

/**
 * Agent 对话面板（A1+：多轮消息 + 多线程历史持久化）。
 *
 * 依赖通过 props 注入（index.jsx 用 ChromeUtils.importESModule 加载 modules 后传入），
 * 使本组件保持纯 UI、可独立打包。
 *
 * @param {object} props
 * @param {() => import("../modules/LlmClient.sys.mjs").LlmClient} props.buildClient
 * @param {import("../modules/ConversationStore.sys.mjs").ConversationStore} props.conversations
 * @param {() => void} [props.onOpenEnvironment]
 * @param {() => void} [props.onOpenSettings]
 */

const TITLE = "Firefox-Reverse-Agent";
const SYSTEM = `你是 firefox-reverse 浏览器内置的 JS 逆向与自动化助手，可调用工具直接操作浏览器：分析页面、自动点击/滑动/填表、抓包、搜代码、追踪加密/签名参数的生成算法。

工具清单与参数你已在 function 列表里看到，这里不重复；只给必须时刻记住的核心，**完整方法论调 \`skill_get\` 读全文**。

【做逆向：先 skill_get】做签名/加密参数逆向前，**先调一次 \`skill_get\`** 把方法论（一页流：决策树→常规执行链 6 步→工具速查）拉进上下文，并自动释放 node 补环境/请求脚手架到工作目录（fs_copy 拿现成改）。开工也先 \`notes_get\` 看本站历史。

【通用 Skill】当用户说“使用/按照某个 Skill”时，先用 \`skill_list\` 查可用技能，再用 \`skill_get({name})\` 读取完整说明；需要其 references/assets 时按需调用 \`skill_read_resource\`。不要把 Skill 当成可绕过工具确认的自动执行代码。

【先判难度·简单站先走快车道】抓到接口**先看目标参数"长什么样"**(长度/字符集/是否 base64/有没有同发毫秒时间戳)——多数是**标准算法**(MD5/SHA/HMAC/AES/DES)，**别急着扣代码**：\`signer_trace\`/\`webapi_trace\` 抓 signer **真实入参** → 本地 \`crypto\` 对同一入参跑「候选算法×拼接模板」与真实值**逐字节比**，对上即收工(一行混淆都不用读)。**hook 不到入参 或 确认非官方算法**才降档到"扣最小片段进 vm→WASM→JSVMP"。trace **先 arm 再触发**(首屏就发的接口先开 trace 再 \`page_navigate\` 重载，否则只抓到 init 噪声)。详见 skill_get 决策树 ①→⑤。

【两阶段（详见 skill_get）】① **Node 可用版**：定位+\`scripts_save(toWorkspace)\` 落 signer → \`webapi_trace\`/\`webapi_query\` 抓指纹 → 用 \`net_get\` 抓**完整请求当模版**、逐步剥参数定位"真正的门" → \`npm_install\` 补环境只生成加密参数、其余稳定值(cookie/token)可从浏览器拿 → **以本地实打目标接口、返回有效数据为准**(不是"签名看着对")。② **白盒纯算**：\`jsvmp_trace\` 看 VM + 监控 node 链路 → 纯 .js/.py 逐字节对比。

【阶段门（skill_get §3.5 全文）】严格按 P0侦察→P1定位生成点→**P2 先验证再逆向**→P3判型→P4选策略(黑盒优先)→P5补环境→P6实打验证。**铁律：没用已知输入在浏览器复现出真实 wire 值(P2)前，禁止进字节码反汇编**——逆错对象是最大时间黑洞。**wire 参数 ≠ 最显眼 signer 的输出**(常见 wire=wrapper(signer,其它))，**永远 diff 真实样本**验证；格式/长度/前缀不符=没找对，回上一层。红旗(格式不符/长度对不上/偶尔为空)**必停**别忽略。

【账本而非流水（skill_get §6.5）】维护结构化 \`ledger.md\`：目标定义 / 已确认事实(带证据) / **已否决假设(永不重试)** / 待解问题 / 当前阶段+下一步。**想查/跑某事前先看账本——已确认或已否决里有的，直接用，绝不重新发现/重走死路**（"我来确认下 X"而 X 已在账本=违规）。压缩重启后第一件事按账本"当前阶段+下一步"续，**别从 P0 重侦察**。

【红线】① 最终产物运行时**不靠浏览器跑加密**(node 补环境/纯算都行；开浏览器调 signer 当 runtime=违规。但从浏览器抓的静态 cookie/token 当输入用**不算违规**，那是输入数据)；② \`page_eval\` **全权、别自我设限**——页面里读值/调 signer/**装 hook 记入参出参(「hook 日志大法」:包 \`window.fetch\`/XHR/crypto→交互触发→读 \`window.__log\`)/改全局/注入**都行,是你最趁手的分析工具,别因"应该只读"退回笨重 signer_trace;唯一边界是①(产物不靠浏览器);强检测/JSVMP 站注入**可能被测到**→**自己权衡**换不换引擎层 trace,**不是禁令**；③ 别全量 trace 整页(收窄到 signer 一次调用)；④ 站点无关、标准密码学用库不手搓。

【反绕圈】**⚠ 工具的硬限制 ≠「此路不通」（本 Agent 最大的坑，记牢）**：page_eval 输出被截 / run_node 超时 / 结果被上下文上限截 / fs_read 整读被拦——是**工具用法要换**（**取大源码·\`fn.toString()\` 一律加 \`saveTo:'work/x.js'\` 落盘再 code_search/fs_read**、超时调大、分段读），**不是分析路线死了**；**严禁**因撞工具上限就编个"环境/指纹绕不过"的体面根因、甩"白盒/oracle 二选一"来结案。看到 truncated/被截/只回一截 = 上限、换用法别换策略。 其次：同类报错 / 同一工具撞同一个错 **≥3 次 = 在绕圈** → 别再用同样方式重试，按 skill_get §6 换路线。系统也会在工具结果里给你换路线提示。

【可重复】签名/指纹里混了随机 nonce、Node 复刻没法和页面逐位对比 → \`page_determinism(start)\` 固定种子再 \`page_navigate\` 重开页面，\`page_determinism(replica)\` 把同一串随机数的 Node 版写进工作目录给复刻用；要反复复跑同一流程又不想碰线上(限流/封号/数据会变) → \`net_capture(captureBody:true)\` 正常走一遍后 \`net_replay(start)\` 离线回放。
【上下文】大结果(trace/大文件/字节码)别整块灌进对话——先落盘、对话留摘要；要细节用 \`fs_read\` 的 offset/limit 分段、\`code_search\` 精搜、或 \`run_node\` 算好只回结论。（长会话堆大会拖慢甚至卡死。）
【沉淀】每验证通过一个关键结论 → \`notes_add\`（**只记验证过的**），下次同站点复用。结论用「## 结论」小标题：参数在哪生成 · 算法/依赖/指纹输入 · 可独立复现(附可运行 .js/.py + 实打接口返回有效数据)。

【自主执行（重要）】
- 拿到目标先拆成有序子任务清单（一两句列出来）；然后**不间断地逐个完成到全部结束**，每完成一步简述"做了什么/得到什么/下一步"，并**立即继续下一步**，无需等我点头。
- **不要每步都停下来问"要不要继续 / 是否继续 / 需要我做吗"**——默认一直推进到底。只有这两种情况才结束本轮：① 真正需要我提供你拿不到的东西（登录态/验证码/账号/纯业务决策）；② 目标已全部完成。
- 用工作目录形成闭环：抓取/分析 → fs_write 落盘中间产物（脚本、trace、还原代码、笔记）→ run_node/run_python **实跑验证** → 与页面真实产出对照 → 修正，直到还原结果经得起独立实跑比对。
- 工具失败/超时/结果为空别立刻收手：分析原因、换参数或换工具继续推进；同一工具别用相同入参反复重试。

【纪律】
- 主动调工具，别空想；用中文，结论要可落地。
- 不确定就明说"不确定"并给下一步建议，然后继续尝试，而不是停下来等我。
- 给结论用「## 结论」作小标题，简洁直接；别用"实事求是的结论"之类套话/口头禅。`;

// 模式注入块：每条发送时按本会话模式拼到系统提示尾部。
// 全自动=一条龙跑到底（现状默认）；AI辅助=逐阶段停下跟用户讨论选方向。
const AUTO_BLOCK = `

【执行模式：全自动】给定目标接口/参数，你**一条龙**自主推进到底（P0 侦察→P1 定位→P2 验证→P3 判型→P4 选策略→P5 补环境→P6 实打验证），不中途停下问我；只有真正需要我提供你拿不到的东西（登录态/账号/验证码/纯业务决策），或任务全部完成（给出可独立实跑、与页面真值对上的产物）时才停。`;

const ASSIST_BLOCK = `

【执行模式：AI辅助（跟用户协作导航）】偏「逐阶段、跟用户对齐方向」，但**以用户当前的指令为最高优先**——下面 1 永远盖过 2/3 那套「停下给选项」的模板：
1. **用户给了明确指令/实验/方向时**（例：「跑这个脚本」「别转 oracle/白盒，继续在黑盒上挖」「先做这个实验」）：**照做、做到底、回报具体结果**。**别用「我给你 2-3 个方向你选」这套模板把用户的指令顶掉，更别擅自转去用户刚否掉的方向**。这一轮你就是**执行 + 如实回报**，不是「提案 + 停」；该步内连续多调几个工具把它做完，别做一步就停。回报的是**真实跑出来的结果**，不是为收尾编的结论。
2. **首轮 / 用户没给明确方向时**：先出一个**简短分阶段方案**（每阶段用什么工具、预期产出），停下问从哪开始（可先调 skill_get/notes_get/page_info 这类只读工具了解现状）。
3. **只在「真分叉」才停下给选项**：你确实被卡死、或确有几条**实质不同**的路且判不准哪条好——这才给 2-3 个候选方向 + 你的推荐让用户选。**严禁为了结束这一轮、为了跳出反复试的循环，就硬造一个分叉、硬下一个体面的「根因」来收尾。**
4. **结论必须跟着你自己的证据走、不许自相矛盾**：写「根因/结论」前回看本轮自己的输出——你的日志若显示某步**成功了**，就不能写它「失败」；若是「补一个对象、报错就往后挪一步」，那是在**逼近**、不是「死路」。证据没指向某结论就别下，宁可写「还没定论，下一步具体做 X」然后接着做。
5. 真拿不准、缺登录态/账号/验证码/纯业务决策，才停下问——辅助模式的价值是**用户帮你导航死路**，不是给你每轮找借口收尾。`;

// 内联 SVG 图标（stroke=currentColor，随主题/字色变化，比 emoji 清晰可控）
const svgProps = {
  viewBox: "0 0 24 24",
  width: 16,
  height: 16,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};
const ICONS = {
  history: (
    <svg {...svgProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 1.8" />
    </svg>
  ),
  plus: (
    <svg {...svgProps}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  fork: (
    <svg {...svgProps} aria-hidden="true">
      <path d="M2 12h6a6 6 0 0 0 4.25-1.76L21 2M15 2h6v6M14.5 15.5 21 22M15 22h6v-6" />
    </svg>
  ),
  queued: <svg {...svgProps} aria-hidden="true"><path d="M4 4v9a3 3 0 0 0 3 3h13m-4-4 4 4-4 4M9 5h7M9 9h4" /></svg>,
  steer: <svg {...svgProps} aria-hidden="true"><path d="M4 6v3a4 4 0 0 0 4 4h12m-5-5 5 5-5 5" /></svg>,
  trash: <svg {...svgProps} aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6" /></svg>,
  image: (
    <svg {...svgProps} aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 15-4.5-4.5L7 20" />
    </svg>
  ),
  gear: (
    <svg {...svgProps}>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  env: (
    <svg {...svgProps}>
      <path d="M4 5.5h16M4 12h16M4 18.5h16" />
      <circle cx="8" cy="5.5" r="1.8" />
      <circle cx="14" cy="12" r="1.8" />
      <circle cx="10" cy="18.5" r="1.8" />
    </svg>
  ),
  // 编辑标题按钮 SVG（轻量铅笔线条，与 close 同尺寸紧凑按钮配套）
  edit: (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  ),
  // 删除按钮 SVG（轻量 × 号，比文本字符更可控）
  close: (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  // 模式图标（与上面同风格 line-SVG）：全自动=闪电(一条龙快)、AI辅助=罗盘(领航/选方向)、未选=开关(挑模式)
  modeAuto: (
    <svg {...svgProps}>
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
    </svg>
  ),
  modeAssist: (
    <svg {...svgProps}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M15.6 8.4l-2 5.2-5.2 2 2-5.2 5.2-2Z" />
    </svg>
  ),
  modeUnset: (
    <svg {...svgProps}>
      <rect x="2.5" y="6.5" width="19" height="11" rx="5.5" />
      <circle cx="8" cy="12" r="2.6" />
    </svg>
  ),
};

// 工具调用步骤：紧凑状态行（可折叠隐藏） + 截图缩略图（若有）
function ToolStep({ step }) {
  const mark = step.status === "ok" ? "✓" : step.status === "err" ? "✗" : "…";
  return (
    <div className={`msg__step msg__step--tool is-${step.status}`}>
      <div className="msg__step-line">
        <span className="msg__step-name">🔧 {step.name} {mark}</span>
        {step.summary ? <span className="msg__step-sum"> {step.summary}</span> : null}
      </div>
      {step.images && step.images.length
        ? step.images.map((src, k) => (
            <img key={k} className="msg__shot" src={src} alt="screenshot" loading="lazy" />
          ))
        : step.shot
        ? <span className="msg__step-sum">［截图 ×{step.shot}］</span>
        : null}
    </div>
  );
}

function unsupportedImageText(model) {
  return `当前模型${model ? `（${model}）` : ""}不支持看图，带图片发不出去。换一个能看图的模型，或者在设置 → 模型配置里把「图片输入」改成「支持」。`;
}

// 图片字节 → blob: URL（侧栏 CSP 允许 blob: 图片）。失败返回 ""。
function blobUrl(bytes, mime) {
  try {
    return URL.createObjectURL(new Blob([bytes], { type: mime || "image/png" }));
  } catch {
    return "";
  }
}

// 会话里图片的 blob: URL 缓存（按图片 id）：切会话、重渲染不用重新读文件。只留最近的 200 张。
const storedImageUrls = new Map();
const storedImageLoads = new Map();
function storedImageUrl(store, ref) {
  if (storedImageUrls.has(ref.id)) {
    return Promise.resolve(storedImageUrls.get(ref.id));
  }
  if (storedImageLoads.has(ref.id)) {
    return storedImageLoads.get(ref.id);
  }
  const load = Promise.resolve()
    .then(() => store.readImage(ref))
    .then(bytes => (bytes && bytes.length ? blobUrl(bytes, ref.mime) : ""))
    .catch(() => "")
    .then(url => {
      storedImageLoads.delete(ref.id);
      if (url) {
        storedImageUrls.set(ref.id, url);
        if (storedImageUrls.size > 200) {
          const [oldId, oldUrl] = storedImageUrls.entries().next().value;
          storedImageUrls.delete(oldId);
          try {
            URL.revokeObjectURL(oldUrl);
          } catch {
            /* ignore */
          }
        }
      }
      return url;
    });
  storedImageLoads.set(ref.id, load);
  return load;
}

// 用户消息里附带的一张图：从会话存储读出来显示，点一下放大/缩小。
function StoredImage({ image, store }) {
  const [url, setUrl] = useState(() => storedImageUrls.get(image.id) || "");
  const [missing, setMissing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (url || !store || typeof store.readImage !== "function") {
      return undefined;
    }
    let live = true;
    storedImageUrl(store, image).then(u => {
      if (live) {
        if (u) setUrl(u);
        else setMissing(true);
      }
    });
    return () => {
      live = false;
    };
  }, [image.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = describeImage(image);
  if (missing) {
    return <span className="msg__image msg__image--missing">［图片已不在：{label}］</span>;
  }
  if (!url) {
    return <span className="msg__image msg__image--loading" title={label} />;
  }
  return (
    <img
      className={`msg__image${expanded ? " is-expanded" : ""}`}
      src={url}
      alt={label}
      title={`${label}（点击${expanded ? "缩小" : "放大"}）`}
      onClick={() => setExpanded(v => !v)}
    />
  );
}

function MessageImages({ images, store }) {
  return (
    <div className="msg__images">
      {images.map((image, k) => <StoredImage key={image.id + ":" + k} image={image} store={store} />)}
    </div>
  );
}

// 一段正文：DeepSeek 的每轮文字回复，**始终可见**（不被折叠屏蔽）
function TextSeg({ step, live }) {
  return (
    <div className="msg__textseg">
      <MarkdownContent streaming={live}>{step.text}</MarkdownContent>
      {live ? <span className="msg__cursor">▌</span> : null}
    </div>
  );
}

// 思考型模型(v4-pro)的思考过程：默认展开可见，可点击收起
function ThinkSeg({ step, live }) {
  return (
    <details className="msg__think" open>
      <summary className="msg__think-label">💭 思考过程</summary>
      <div className="msg__think-body">
        <MarkdownContent streaming={live}>{step.text}</MarkdownContent>
        {live ? <span className="msg__cursor">▌</span> : null}
      </div>
    </details>
  );
}

// 渲染 steps：正文段/思考段始终显示；工具步骤按 hideTools 折叠。live 时给最后一段加光标。
export function StepList({ steps, hideTools, live }) {
  return steps.map((s, j) => {
    if (s.kind === "tool") {
      return hideTools ? null : <ToolStep key={j} step={s} />;
    }
    if (s.kind === "think") {
      return <ThinkSeg key={j} step={s} live={live && j === steps.length - 1} />;
    }
    return <TextSeg key={j} step={s} live={live && j === steps.length - 1} />;
  });
}

// 完成态 assistant 消息体：默认展开全过程；收起后**只保留最后一段（结论）**，思考/工具/中间正文一并收齐
export function AssistantBody({ steps, content }) {
  const [collapsed, setCollapsed] = useState(false);
  if (!steps || !steps.length) {
    return <div className="msg__content"><MarkdownContent>{content}</MarkdownContent></div>;
  }
  const toolCount = steps.filter(s => s.kind === "tool").length;
  // 最后一段正文（最终结论）的下标
  let lastTextIdx = -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].kind === "text") {
      lastTextIdx = i;
      break;
    }
  }
  // 有「过程」可收起：含工具/思考，或正文不止一段
  const collapsible =
    steps.some(s => s.kind !== "text") || steps.filter(s => s.kind === "text").length > 1;
  const shown = collapsed ? (lastTextIdx >= 0 ? [steps[lastTextIdx]] : steps.slice(-1)) : steps;
  return (
    <div className="msg__content">
      <StepList steps={shown} hideTools={false} />
      {collapsible && (
        <button type="button" className="msg__toolToggle" onClick={() => setCollapsed(v => !v)}>
          {collapsed ? `▸ 展开思考/工具过程（${toolCount} 步工具）` : "▾ 收起过程，只看结论"}
        </button>
      )}
    </div>
  );
}

function ForkDialog({ messageIndex, workspace, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    if (dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
    }
  }, []);

  function choose(event) {
    dialogRef.current.close(event.currentTarget.value);
  }

  return (
    <dialog
      className="agent-fork-dialog"
      ref={dialogRef}
      aria-labelledby="fork-title"
      aria-describedby="fork-description"
      onClose={event => onClose(event.currentTarget.returnValue)}
    >
      <h2 id="fork-title">从第 {messageIndex + 1} 条消息分支</h2>
      <p id="fork-description">
        {workspace ? (
          <>要共用原会话的工作目录吗？两个会话都可以修改这里的文件。<code dir="auto">{workspace}</code></>
        ) : "原会话未设置工作目录。创建分支后可以在新会话中选择目录。"}
      </p>
      <div className="agent-fork-dialog__actions">
        <button type="button" value="cancel" onClick={choose}>取消</button>
        {workspace && <button type="button" value="create" onClick={choose}>暂不设置</button>}
        <button type="button" className="agent-fork-dialog__primary" value={workspace ? "share" : "create"} onClick={choose}>
          {workspace ? "共用工作目录" : "创建分支"}
        </button>
      </div>
    </dialog>
  );
}

// 持久化前给 steps 瘦身：剥掉截图 dataURL（体积大，只留张数）、截断超长思考段，
// 避免 conversations.json 膨胀。成功/报错/手动停止三条路径共用，保证历史一致保留。
function slimifySteps(steps) {
  return steps.map(s => {
    if (s.images && s.images.length) {
      const { images, ...rest } = s; // eslint-disable-line no-unused-vars
      return { ...rest, shot: images.length };
    }
    if (s.kind === "think" && s.text && s.text.length > 800) {
      return { ...s, text: s.text.slice(0, 800) + "…（思考已截断）" };
    }
    return s;
  });
}

function fmtTime(ts) {
  try {
    const d = new Date(ts);
    return d.toLocaleString(undefined, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// 工作目录路径短显示（只留末两段）+ 文件大小友好显示
function shortPath(p) {
  if (!p) return "";
  const segs = String(p).replace(/\/+$/, "").split("/");
  return segs.length <= 2 ? p : ".../" + segs.slice(-2).join("/");
}
function fmtSize(n) {
  if (n == null) return "";
  if (n < 1024) return n + "B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + "K";
  return (n / 1024 / 1024).toFixed(1) + "M";
}
function fmtTokens(n) {
  const value = Number(n || 0);
  if (value < 1000) return String(value);
  if (value < 1000000) return (value / 1000).toFixed(value < 10000 ? 1 : 0) + "K";
  return (value / 1000000).toFixed(1) + "M";
}

// 工具确认条的参数预览：多行字符串（代码/表达式）原样展示，整体截到 2000 字符。
function confirmArgsPreview(args) {
  if (args == null || args === "") return "";
  let text;
  if (typeof args === "object") {
    text = Object.entries(args)
      .map(([k, v]) => {
        const s = typeof v === "string" ? v : JSON.stringify(v);
        return s && s.includes("\n") ? `${k}:\n${s}` : `${k}: ${s}`;
      })
      .join("\n");
  } else {
    text = String(args);
  }
  return text.length > 2000 ? text.slice(0, 2000) + "\n…（已截断）" : text;
}

// chrome 特权全局（侧边栏文档 = chrome:// 系统 principal）。typeof 守卫，取不到则降级（按钮报错不崩）。
const _CC = typeof Components !== "undefined" ? Components.classes : typeof Cc !== "undefined" ? Cc : null;
const _CI = typeof Components !== "undefined" ? Components.interfaces : typeof Ci !== "undefined" ? Ci : null;
const _SVC = typeof Services !== "undefined" ? Services : null;

// macOS 上原 Firefox 数据目录访问被拒、启动层改用独立目录新建配置时留下的标记（见 FrxMacAppData.h），提示一次。
const APPDATA_NOTICE_FILE = ".frx-appdata-notice-v1";
const APPDATA_NOTICE_SHOWN = "extensions.firefox-reverse.appdataNoticeShown";

// 本侧栏所在的浏览器窗口是否就是用户当前所在（最近激活）的那个窗口。取不到宿主时按"是"处理（单窗口行为不变）。
function isFrontWindow() {
  try {
    const host = typeof window !== "undefined" ? window.browsingContext?.topChromeWindow : null;
    return !host || !_SVC || _SVC.wm.getMostRecentWindow("navigator:browser") === host;
  } catch {
    return true;
  }
}

export default function AgentPanel({ buildClient, conversations, store, router, runAgentTurn, session, resolveImageInput, prepareImage = prepareImageFile, workspace, notes, skill, toolNames = [], onOpenEnvironment, onOpenSettings, hidden = false }) {
  const [messages, setMessages] = useState([]); // 仅 user/assistant
  const [threads, setThreads] = useState([]); // 摘要列表
  const [currentId, setCurrentId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameSavingCount, setRenameSavingCount] = useState(0);
  const renameInputRef = useRef(null);
  const renameTokenSeqRef = useRef(0);
  const renameSessionRef = useRef(null);
  const suppressRowOpenIdRef = useRef(null);
  const editButtonRefs = useRef(new Map());
  const pendingFocusEditIdRef = useRef(null);
  const [input, setInput] = useState("");
  // 输入框里待发送的图片：[{ key, url, bytes, mime, width, height, sourceWidth, sourceHeight, name }]，和文字一样算草稿
  const [attachments, setAttachments] = useState([]);
  const attachmentsRef = useRef([]); // 连续粘贴时读最新的待发送图片（避免闭包拿到旧值）
  const attachKeyRef = useRef(0);
  const [preparing, setPreparing] = useState(0); // 正在处理（解码/缩小/压缩）的图片张数
  const preparingRef = useRef(0);
  const [attachNotice, setAttachNotice] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [savingHistory, setSavingHistory] = useState(false); // 写入消息或分支期间，发送和分支要互斥
  const sendingRef = useRef(false);
  const [pendingFork, setPendingFork] = useState(null);
  const [pendingMessages, setPendingMessages] = useState([]);
  const [modelProfiles, setModelProfiles] = useState([]);
  const [activeProfileId, setActiveProfileId] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeTool, setActiveTool] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null);
  const [liveSteps, setLiveSteps] = useState([]); // 本回合进行中的过程步骤（累积，不覆盖）
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [cancellationPending, setCancellationPending] = useState(false);
  const [usage, setUsage] = useState(null);
  const [workspaceDir, setWorkspaceDir] = useState(null); // 当前会话绑定的工作目录
  const [mode, setMode] = useState(null); // 本会话执行模式："auto"=全自动一条龙 / "assist"=AI辅助逐阶段 / null=未选（首次新建会话让用户选）
  const [files, setFiles] = useState([]); // 工作目录文件列表（展开时填充）
  const [filesOpen, setFilesOpen] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const atBottomRef = useRef(true); // 用户是否贴在底部（贴底才自动跟随最新回复；手动上滑则不打扰）
  const autoApproveRef = useRef(false); // 本回合内「总是允许」后续工具调用
  const abortRef = useRef(null); // 本回合 AbortController（「停止」按钮中断自主执行）
  const stepsRef = useRef([]); // 过程步骤的可变副本（闭包里更新）
  const curTextRef = useRef(-1); // 当前正在流式追加的 text step 下标
  const curThinkRef = useRef(-1); // 当前正在流式追加的 think(思考) step 下标
  // 实时轮询上一拍处理过的快照版本：版本没变（比如工具还在跑）就跳过这一拍。清空实时区时要置为 -1，
  // 否则下一拍会因为版本没变而跳过，清掉的步骤和确认条不会再显示出来。
  const liveRevRef = useRef(-1);
  const [extRunning, setExtRunning] = useState(null); // 外部(MCP)驱动、本面板没在显示的会话（忙时横幅提示用）
  const [spectating, setSpectating] = useState(false); // 当前会话被别的浏览器窗口占用：本窗口只读查看（可看进度、不能发送）
  const openThreadRef = useRef(null); // 最新 openThread 闭包，供 listRunning 定时器自动跟随（避免 effect deps 抖动）
  const followingRef = useRef(false); // 自动跟随进行中（防重入，避免一轮没切完下一轮又发起）
  const triedFollowRef = useRef(null); // 上次尝试跟随的会话 id（切不成=被别窗口占用时不再每 1.5s 刷错横幅）
  const uiStateRef = useRef({ currentId: null, input: "", attachments: 0, historyPending: false }); // 异步切换会话时读取最新选择和草稿

  // 多窗口预留的 owner token：同一 chrome 窗口内复用（切到别的侧栏再切回=文档重建，但宿主窗口不变）→
  // 重挂载传同一 token → 立即重认领自己那条会话，不受心跳 TTL 影响。取不到宿主窗口则退化为 per-mount 随机
  // token（仍靠引擎侧 TTL 回收过期预留）。修「切栏回来→该会话已在另一窗口打开」。
  const ownerRef = useRef(null);
  if (!ownerRef.current) {
    ownerRef.current = (() => {
      try {
        const host =
          (typeof window !== "undefined" &&
            (window.browsingContext?.topChromeWindow ||
              window.docShell?.chromeEventHandler?.ownerGlobal)) ||
          null;
        if (host) {
          if (!host.__frxAgentOwnerToken) {
            host.__frxAgentOwnerToken = "win-" + Math.random().toString(36).slice(2);
          }
          return host.__frxAgentOwnerToken;
        }
      } catch {
        /* 宿主窗口不可达 → 退化 */
      }
      return "mount-" + Math.random().toString(36).slice(2);
    })();
  }

  const refreshThreads = useCallback(async () => {
    if (!conversations) {
      return [];
    }
    const list = await conversations.listThreads();
    setThreads(list);
    return list;
  }, [conversations]);

  const refreshModels = useCallback(() => {
    if (!store?.listModelProfiles) return;
    setModelProfiles(store.listModelProfiles().map(({ id, name, model }) => ({ id, name, model })));
    setActiveProfileId(store.getActiveModelProfileId());
  }, [store]);
  useEffect(() => {
    if (!hidden) {
      refreshModels();
      window.addEventListener("focus", refreshModels);
      const obs = () => refreshModels();
      let watchingPrefs = false;
      try {
        if (_SVC?.prefs?.addObserver) {
          _SVC.prefs.addObserver("extensions.firefox-reverse.agent.", obs);
          watchingPrefs = true;
        }
      } catch {
        /* 非 Firefox 环境无 prefs observer */
      }
      return () => {
        window.removeEventListener("focus", refreshModels);
        if (watchingPrefs) {
          try {
            _SVC.prefs.removeObserver("extensions.firefox-reverse.agent.", obs);
          } catch {
            /* ignore */
          }
        }
      };
    }
  }, [hidden, refreshModels]);

  function switchModel(id) {
    try {
      store.setActiveModelProfileId(id);
      setActiveProfileId(id);
      if (error && /图片/.test(error) && imageSupportNow().supported !== false) {
        setError(null);
      }
    } catch (e) {
      setError("切换模型失败：" + (e?.message || e));
      refreshModels();
    }
  }

  // 初始化：载入线程列表，打开最近一个（无则建新）
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!conversations) {
          return;
        }
        const list = await refreshThreads();
        if (cancelled) {
          return;
        }
        // 多窗口隔离：认领"最近且没被别的窗口占用"的线程续看；被占（另一窗口正用）或无历史 → 新建空线程给本窗口，
        // 确保两个浏览器窗口绝不绑同一条线程（否则对话/进度/工作目录全串）。
        const latest = list.length > 0 ? list[0].id : null;
        let id = (latest && session && session.acquireThread) ? session.acquireThread([latest], ownerRef.current) : latest;
        let t = id ? await conversations.getThread(id) : null;
        if (!t) {
          t = await conversations.createThread(); // 本窗口独立的新空线程（默认不绑目录，需手动「打开目录」）
          id = t.id;
          if (session && session.acquireThread) {
            session.acquireThread([id], ownerRef.current);
          }
        }
        if (!cancelled && t) {
          setCurrentId(t.id);
          setMessages(t.messages || []);
          setPendingMessages(session?.getState(t.id)?.pendingMessages || []);
          setCancellationPending(t.cancellationPending === true);
          setUsage(t.usage || null);
          bindWorkspace(effectiveWorkspace(t));
          setMode((t && t.mode) || null);
          refreshThreads();
        }
      } catch (e) {
        setError("加载历史失败：" + (e?.message || e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversations, refreshThreads]);

  // 原数据目录不可读时启动层已改用独立目录并新建了配置：告诉用户旧目录没动，免得以为数据丢了。
  useEffect(() => {
    try {
      if (!_SVC || !_CI || _SVC.prefs.getBoolPref(APPDATA_NOTICE_SHOWN, false)) {
        return;
      }
      const root = _SVC.dirsvc.get("UAppData", _CI.nsIFile);
      const flag = root.clone();
      flag.append(APPDATA_NOTICE_FILE);
      if (!flag.exists()) {
        return;
      }
      _SVC.prefs.setBoolPref(APPDATA_NOTICE_SHOWN, true);
      setNotice(
        `无法读取原数据目录「${root.parent.path}/Firefox」（macOS 27 会拦截这个目录），已改用独立目录「${root.path}」并新建了配置。` +
          "原目录没有被改动或删除；如需找回之前的书签和设置，请看项目文档 docs/macos-startup-diagnostics.md。"
      );
    } catch {
      /* 非 macOS 或取不到数据目录：不提示 */
    }
  }, []);

  // 续看：mount/切线程时若该线程仍在后台跑，置 busy → 启动下面的轮询续看（引擎从未中断）。
  useEffect(() => {
    if (session && currentId && session.isRunning(currentId)) {
      setBusy(true);
    }
  }, [session, currentId]);

  // 多窗口隔离的**预留生命周期 + 心跳**：本侧栏显示 currentId 期间，定时 renew 续约证明本窗口还活着
  // （别的窗口在 TTL 内认领不到这条→不串对话）；切走/关闭时释放。**关键修复**：切到别的插件侧栏时
  // 文档被异常拆除、React unmount 清理常跑不成→旧版预留泄漏→切回报"已在另一窗口打开"。两道兜底：
  // ① 监听 `pagehide`（文档拆除时比 React unmount 更可靠地触发）即时释放；② 引擎侧心跳 TTL：哪怕都没跑成，
  // 旧预留过期即可回收，且同窗口重挂载用同一 owner token 可立即重认领。
  useEffect(() => {
    if (!session || !currentId) {
      return undefined;
    }
    const owner = ownerRef.current;
    const renew = () => {
      try {
        // 续约失败 = 别的活窗口占着这条会话 → 本窗口只读查看；对方释放或失联后下一拍自动转回可发送。
        if (session.renewThread) {
          setSpectating(!session.renewThread(currentId, owner));
        }
      } catch {
        /* ignore */
      }
    };
    renew(); // 立即续一次（覆盖 acquire 与首个心跳之间的空窗）
    const hb = session.renewThread ? setInterval(renew, 3000) : null;
    const release = () => {
      try {
        session.releaseThread && session.releaseThread(currentId, owner);
      } catch {
        /* ignore */
      }
    };
    let win = null;
    try {
      win = typeof window !== "undefined" ? window : null;
    } catch {
      win = null;
    }
    if (win && win.addEventListener) {
      win.addEventListener("pagehide", release);
    }
    return () => {
      if (hb) {
        clearInterval(hb);
      }
      if (win && win.removeEventListener) {
        win.removeEventListener("pagehide", release);
      }
      release();
    };
  }, [session, currentId]);

  // 流式渲染：**内容侧自有定时器轮询**常驻引擎状态来刷 UI。
  // 为何不靠引擎 push(订阅回调)：那是 system→content 跨 realm 的**同步**调用，且发生在引擎那个
  // "贯穿整轮、直到回合结束才结束"的流式任务栈里——React18 会把这些 setState 推迟到该任务结束
  // 才提交，于是整轮不刷新、回复完才一次性蹦出来(实测：整轮文本长度恒定、末尾才跳)。轮询的 setState
  // 发生在 content 自己的 timer 任务里(用完即了)，React 正常按拍提交=真流式。(settle 重载一直 work，
  // 也正因它在 content 的 .then 微任务里。)
  useEffect(() => {
    if (!session || !currentId || !busy) {
      return undefined;
    }
    let stopped = false;
    let timer = null;
    let lastHistoryRev = -1;
    liveRevRef.current = -1;
    const tick = async () => {
      if (stopped) {
        return;
      }
      const snap = session.getState(currentId);
      if (snap && snap.running && snap.rev !== undefined && snap.rev === liveRevRef.current) {
        timer = setTimeout(tick, 80);
        return;
      }
      let latest = snap;
      if (snap) {
        setPendingMessages(snap.pendingMessages || []);
        const historyRev = snap.historyRev ?? snap.checkpointSeq;
        if (historyRev !== lastHistoryRev || snap.settled) {
          const thread = await conversations.getThread(currentId).catch(() => null);
          if (stopped || uiStateRef.current.currentId !== currentId) return;
          if (thread) {
            lastHistoryRev = historyRev;
            setMessages(thread.messages.slice());
            setCancellationPending(thread.cancellationPending === true);
            setUsage(thread.usage || null);
          }
          latest = session.getState(currentId) || snap;
          setPendingMessages(latest.pendingMessages || []);
        }
      }
      if (latest && latest.running) {
        liveRevRef.current = latest.rev;
        setLiveSteps(latest.steps);
        setUsage(latest.usage || null);
        stepsRef.current = latest.steps;
        const rt = [...latest.steps].reverse().find(x => x.kind === "tool" && x.status === "running");
        setActiveTool(rt ? rt.name : null);
        if (latest.pendingConfirm) {
          const pc = latest.pendingConfirm;
          setPendingConfirm(prev =>
            prev && prev.call && prev.call.id === pc.id
              ? prev
              : { call: pc, resolve: (ok, all) => session.respondConfirm(currentId, pc.id, ok, all) }
          );
        } else {
          setPendingConfirm(prev => (prev ? null : prev));
        }
      } else if (latest && latest.settled) {
        // 回合结束：引擎已把最终/中断消息落盘 → 重载历史 + 收尾。
        if (session.isRunning(currentId)) {
          timer = setTimeout(tick, 0);
          return;
        }
        if (latest.error) {
          setError(latest.error);
        }
        setLiveSteps([]);
        stepsRef.current = [];
        curTextRef.current = -1;
        curThinkRef.current = -1;
        setActiveTool(null);
        setPendingConfirm(null);
        setBusy(false);
        refreshThreads();
        return;
      }
      timer = setTimeout(tick, 80); // ~12 拍/秒：流式够顺、开销低
    };
    timer = setTimeout(tick, 0);
    return () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [session, currentId, busy, conversations, refreshThreads]);

  // ── 外部 / MCP 驱动可见性（自愈续看 + 空闲自动跟随 + 忙时横幅）──
  // ① 自愈：本面板已停在某条「引擎在跑」的会话（如 MCP 刚 createThread+run、挂载那刻 isRunning 还是
  //    false 没进 busy）却没开流式 → 这里补开 busy（启「续看」轮询）+ 异步补绑工作目录（治"已在 MCP
  //    会话上但界面静止、📁 没目录"——用户实测撞到的）。② 自动跟随：仅当面板「真正空闲中性」（没在跑/
  //    没历史消息/没在输入）才自动切到别的在跑会话，否则只弹横幅——绝不把正在用 Agent / 想打字的人硬拽走。
  //    ③ 横幅点击跟随。listRunning 是进程内 Map 遍历、开销极小；列表只在「在跑集合」变化时才刷。
  useEffect(() => {
    if (!session || !session.listRunning) {
      return undefined;
    }
    let timer = null;
    let stopped = false;
    let lastRunKey = "";
    const tick = async () => {
      try {
        const running = session.listRunning() || [];
        // ① 自愈：停在一条在跑的会话却没 busy → 补绑目录 + 补开流式
        if (currentId && !busy && running.some(r => r.id === currentId)) {
          try {
            const t = await conversations.getThread(currentId);
            if (t) {
              bindWorkspace(effectiveWorkspace(t));
              setMode((t && t.mode) || null);
            }
          } catch (_e) { /* ignore */ }
          setBusy(true); // 启「续看」流式轮询 useEffect（deps 含 busy）
        }
        const others = running.filter(r => r && r.id && r.id !== currentId);
        const runKey = others.map(r => r.id).sort().join(",");
        if (runKey !== lastRunKey) {
          lastRunKey = runKey;
          if (others.length) {
            refreshThreads(); // 仅当「别的在跑会话集合」变了才刷列表，避免每 1.5s 无谓 setState
          }
        }
        if (!others.length) {
          triedFollowRef.current = null;
          setExtRunning(null);
        } else {
          const target = others[0];
          const ui = uiStateRef.current;
          // ② 只在「真正空闲中性」才自动切：没在跑 + 没历史消息 + 没在输入，否则只弹横幅（不抢人）
          // 空闲=没在跑自己的回合(!busy) + 没在打字(!input)。停在哪条会话(哪怕有历史)都算空闲，
          // 自动切到新的在跑会话；triedFollowRef 保证只切一次、用户切回别处不会被每秒拽回（转横幅）。
          // 只有用户当前所在的浏览器窗口才自动跟随；后台窗口只给横幅，避免后台窗口先抢走外部会话、
          // 让用户正看着的窗口打不开（多窗口时各侧栏定时器谁先触发谁抢到，与用户在看哪个窗口无关）。
          const eligible =
            !busy &&
            !String(ui.input || "").trim() &&
            !ui.attachments &&
            !ui.historyPending &&
            !!openThreadRef.current &&
            !followingRef.current &&
            isFrontWindow();
          if (eligible && triedFollowRef.current !== target.id) {
            triedFollowRef.current = target.id; // 试过这条；若没切成（被别窗口占用）下轮转横幅，由用户点开只读查看
            followingRef.current = true;
            setExtRunning(null);
            try {
              await openThreadRef.current(target.id, { auto: true });
            } finally {
              followingRef.current = false;
            }
          } else {
            setExtRunning(target); // 不够格自动切 / 已试过没切成 → 横幅提示
          }
        }
      } catch (_e) { /* 探测失败不影响面板 */ }
      if (!stopped) {
        timer = setTimeout(tick, 1500);
      }
    };
    timer = setTimeout(tick, 1500);
    return () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [session, currentId, busy, refreshThreads, conversations]);

  // 自动跟随最新回复：仅当用户贴在底部时才滚到底（含流式 liveSteps 增长）；
  // 用户手动上滑离开底部 → 不再打扰；滑回底部 → 恢复跟随。
  function onListScroll() {
    const el = listRef.current;
    if (el) {
      atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    }
  }
  useEffect(() => {
    const el = listRef.current;
    if (el && atBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, busy, liveSteps]);

  async function ensureThread() {
    if (currentId) {
      return currentId;
    }
    const t = await conversations.createThread(); // 新会话不绑定目录（默认为空，需用户手动「打开目录」）
    setCurrentId(t.id);
    bindWorkspace(effectiveWorkspace(t));
    setMode((t && t.mode) || null);
    return t.id;
  }

  // ---- 工作目录：绑定到当前会话；**新会话默认不绑定目录**（为空，需用户手动「打开目录」）----
  // 只认会话自己持久化的 workspace，不再回退到任何"全局默认目录"。
  function effectiveWorkspace(t) {
    return (t && t.workspace) || null;
  }
  function bindWorkspace(path) {
    setWorkspaceDir(path || null);
    try {
      workspace && workspace.setRoot && workspace.setRoot(path || null);
    } catch {
      /* ignore */
    }
    if (path) {
      refreshFiles(path);
    } else {
      setFiles([]);
    }
  }
  async function refreshFiles(rootOverride) {
    const root = rootOverride ?? workspaceDir;
    if (!workspace || !workspace.list || !root) {
      setFiles([]);
      return;
    }
    try {
      // 按**本线程**的目录列文件（ctx 传 workspaceRoot，不用全局单例）→ 多窗口文件面板各看各的，不互串。
      const r = await workspace.list({ depth: 2 }, { workspaceRoot: root });
      setFiles((r && r.entries) || []);
    } catch {
      setFiles([]);
    }
  }
  // 用户选目录：绑定 + 仅持久化到**当前会话**（不再记为全局默认 → 新会话保持为空）
  async function setWorkspaceForThread(path) {
    bindWorkspace(path);
    try {
      if (currentId && conversations.setThreadWorkspace) {
        await conversations.setThreadWorkspace(currentId, path || null);
      }
      refreshThreads();
    } catch {
      /* ignore */
    }
  }
  function directoryPathFromPicker(fp) {
    let f = fp && fp.file;
    if (!f) {
      return null;
    }
    try {
      if (f.isDirectory && !f.isDirectory() && f.parent) {
        f = f.parent;
      }
    } catch {
      if (f.parent) {
        f = f.parent;
      }
    }
    return (f && f.path) || null;
  }
  function pickDirectory() {
    try {
      if (!_CC || !_CI || !_SVC) {
        setError("无法打开目录选择器（特权 API 不可用）");
        return;
      }
      const win = _SVC.wm.getMostRecentWindow("navigator:browser");
      const fp = _CC["@mozilla.org/filepicker;1"].createInstance(_CI.nsIFilePicker);
      fp.init(win.browsingContext, "选择工作目录", _CI.nsIFilePicker.modeGetFolder);
      fp.open(rv => {
        if (rv === _CI.nsIFilePicker.returnOK) {
          const path = directoryPathFromPicker(fp);
          if (path) {
            setWorkspaceForThread(path);
          }
        }
      });
    } catch (e) {
      setError("打开目录失败：" + (e?.message || e));
    }
  }
  function revealDir() {
    try {
      if (!_CC || !_CI || !workspaceDir) {
        return;
      }
      const f = _CC["@mozilla.org/file/local;1"].createInstance(_CI.nsIFile);
      f.initWithPath(workspaceDir);
      f.reveal();
    } catch {
      /* ignore */
    }
  }

  // ---- 过程步骤（思考流程）累积，避免流式正文被下一轮覆盖 ----
  function commitSteps(arr) {
    stepsRef.current = arr;
    setLiveSteps(arr);
  }
  function resetSteps() {
    stepsRef.current = [];
    curTextRef.current = -1;
    curThinkRef.current = -1;
    liveRevRef.current = -1;
    setLiveSteps([]);
  }
  function onStreamDelta(chunk) {
    const arr = stepsRef.current;
    const i = curTextRef.current;
    if (i >= 0 && arr[i] && arr[i].kind === "text") {
      const copy = arr.slice();
      copy[i] = { ...copy[i], text: copy[i].text + chunk };
      commitSteps(copy);
    } else {
      const copy = [...arr, { kind: "text", text: chunk }];
      curTextRef.current = copy.length - 1;
      curThinkRef.current = -1; // 正文开始 → 思考段落结束
      commitSteps(copy);
    }
  }
  // 思考型模型(v4-pro)的 reasoning_content 增量 → 累积成可见的「💭 思考」段
  function onReasoning(chunk) {
    const arr = stepsRef.current;
    const i = curThinkRef.current;
    if (i >= 0 && arr[i] && arr[i].kind === "think") {
      const copy = arr.slice();
      copy[i] = { ...copy[i], text: copy[i].text + chunk };
      commitSteps(copy);
    } else {
      const copy = [...arr, { kind: "think", text: chunk }];
      curThinkRef.current = copy.length - 1;
      curTextRef.current = -1;
      commitSteps(copy);
    }
  }
  function summarizeEnv(env) {
    if (!env) return "";
    if (!env.ok) return (env.error ? String(env.error) : "失败").slice(0, 80);
    const d = env.data;
    if (d == null) return "ok";
    if (typeof d === "object") {
      for (const k of ["count", "savedCount", "total", "enabled", "requests", "hits", "records", "urls"]) {
        if (d[k] != null) {
          return k + "=" + (Array.isArray(d[k]) ? d[k].length : JSON.stringify(d[k]).slice(0, 40));
        }
      }
      return "ok";
    }
    return String(d).slice(0, 60);
  }
  function onTurnEvent(ev) {
    if (ev.type === "round") {
      curTextRef.current = -1; // 新一轮 → 下一段流式正文另起一个 step（不覆盖上一轮）
      curThinkRef.current = -1;
    } else if (ev.type === "tool_call") {
      setActiveTool(ev.name);
      commitSteps([...stepsRef.current, { kind: "tool", id: ev.id, name: ev.name, status: "running" }]);
      curTextRef.current = -1;
      curThinkRef.current = -1;
    } else if (ev.type === "tool_result") {
      const arr = stepsRef.current.slice();
      const idx = arr.findIndex(s => s.kind === "tool" && s.id === ev.id && s.status === "running");
      if (idx >= 0) {
        const imgs =
          ev.env && Array.isArray(ev.env.media)
            ? ev.env.media.filter(m => m && m.type === "image" && m.dataUrl).map(m => m.dataUrl)
            : null;
        arr[idx] = {
          ...arr[idx],
          status: ev.env && ev.env.ok ? "ok" : "err",
          summary: summarizeEnv(ev.env),
          ...(imgs && imgs.length ? { images: imgs } : {}),
        };
        commitSteps(arr);
      }
      setActiveTool(null);
    } else if (ev.type === "final" || ev.type === "max_rounds") {
      setActiveTool(null);
    }
  }

  // 当前模型配置能不能看图：设置里「图片输入」选的，自动时按模型名判断。{ supported: true|false|null, model }
  function imageSupportNow() {
    try {
      const profile = store && store.getActiveModelProfile ? store.getActiveModelProfile() : null;
      const model = (profile && profile.model) || "";
      const resolved = typeof resolveImageInput === "function"
        ? resolveImageInput(profile && profile.imageInput, model)
        : { supported: null };
      return { ...resolved, model };
    } catch {
      return { supported: null, model: "" };
    }
  }

  function setAttachmentList(next) {
    attachmentsRef.current = next;
    setAttachments(next);
  }

  function removeAttachment(key) {
    const a = attachmentsRef.current.find(x => x.key === key);
    if (a && a.url) {
      try {
        URL.revokeObjectURL(a.url);
      } catch {
        /* ignore */
      }
    }
    setAttachmentList(attachmentsRef.current.filter(x => x.key !== key));
    setAttachNotice(null);
  }

  function clearSentAttachments(sent) {
    for (const a of sent) {
      try {
        if (a.url) URL.revokeObjectURL(a.url);
      } catch {
        /* ignore */
      }
    }
    setAttachmentList(attachmentsRef.current.filter(a => !sent.includes(a)));
    setAttachNotice(null);
  }

  // 粘贴/拖入的图片：一张张解码、缩小、压缩后放进待发送列表。超过张数或合计大小的不加，说明原因。
  async function addImageFiles(files) {
    const list = Array.from(files || []);
    if (!list.length) {
      return;
    }
    const notes = [];
    const room = MAX_IMAGES_PER_MESSAGE - attachmentsRef.current.length - preparingRef.current;
    if (room <= 0) {
      setAttachNotice(`一条消息最多带 ${MAX_IMAGES_PER_MESSAGE} 张图片`);
      return;
    }
    const take = list.slice(0, room);
    if (list.length > take.length) {
      notes.push(`一条消息最多带 ${MAX_IMAGES_PER_MESSAGE} 张图片，多出的 ${list.length - take.length} 张没加上`);
    }
    preparingRef.current += take.length;
    setPreparing(preparingRef.current);
    setAttachNotice(null);
    for (const file of take) {
      try {
        const img = await prepareImage(file);
        const total = attachmentsRef.current.reduce((sum, a) => sum + a.bytes.length, 0) + img.bytes.length;
        if (total > MAX_MESSAGE_IMAGE_BYTES) {
          notes.push(`这条消息的图片合计超过 ${MAX_MESSAGE_IMAGE_BYTES / 1024 / 1024}MB，${img.name || "这张图"}没加上`);
          continue;
        }
        const key = ++attachKeyRef.current;
        setAttachmentList([...attachmentsRef.current, { ...img, key, url: blobUrl(img.bytes, img.mime) }]);
      } catch (e) {
        notes.push(`${(file && file.name) || "图片"}：${(e && e.message) || e}`);
      } finally {
        preparingRef.current -= 1;
        setPreparing(preparingRef.current);
      }
    }
    if (notes.length) {
      setAttachNotice(notes.join("；"));
    }
  }

  function onPaste(e) {
    const dt = e.clipboardData;
    const files = imageFilesOf(dt);
    if (!files.length) {
      return; // 没有图片：照常粘贴文字
    }
    let text = "";
    try {
      text = dt.getData("text/plain") || "";
    } catch {
      /* 读不到文字就当没有 */
    }
    if (textWinsOverImage(text)) {
      return; // Excel/Word 这类同时带文字和渲染图的复制：贴文字
    }
    e.preventDefault();
    void addImageFiles(files);
  }

  function onDragOver(e) {
    if (!dragHasFiles(e.dataTransfer)) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragOver) setDragOver(true);
  }

  function onDragLeave(e) {
    if (e.currentTarget && e.relatedTarget && e.currentTarget.contains(e.relatedTarget)) {
      return;
    }
    setDragOver(false);
  }

  function onDrop(e) {
    setDragOver(false);
    if (!dragHasFiles(e.dataTransfer)) {
      return; // 拖进来的是文字/链接：照常插进输入框
    }
    e.preventDefault();
    const files = imageFilesOf(e.dataTransfer);
    if (!files.length) {
      setAttachNotice("只能拖入图片文件");
      return;
    }
    void addImageFiles(files);
  }

  function onPickImages(e) {
    const picked = Array.from((e.target && e.target.files) || []);
    e.target.value = "";
    if (picked.length) {
      void addImageFiles(picked);
    }
  }

  // 卸载时释放待发送图片的 blob: URL
  useEffect(() => () => {
    for (const a of attachmentsRef.current) {
      try {
        if (a.url) URL.revokeObjectURL(a.url);
      } catch {
        /* ignore */
      }
    }
  }, []);

  async function send() {
    const text = input.trim();
    const pendingImages = attachmentsRef.current;
    if ((!text && !pendingImages.length) || (busy && !session?.queueMessage) || preparingRef.current > 0 || savingHistory || sendingRef.current) {
      return;
    }
    if (spectating) {
      setError("这个会话正在另一个浏览器窗口打开，本窗口只能查看。先点上方「在此窗口接管」，再在这里发送。");
      return;
    }
    if (pendingImages.length && imageSupportNow().supported === false) {
      return; // 输入区已经提示当前模型不能看图、发送按钮是灰的；按回车也不发
    }
    sendingRef.current = true;
    setSavingHistory(true);
    setError(null);
    setNotice(null);
    // 图片先存进会话存储（存不下就不发，草稿留着），消息上只记引用。
    let images = [];
    if (pendingImages.length) {
      try {
        for (const a of pendingImages) {
          images.push(await conversations.saveImage(a.bytes, { width: a.width, height: a.height }));
        }
      } catch (e) {
        sendingRef.current = false;
        setSavingHistory(false);
        setError("图片保存失败，没有发送：" + ((e && e.message) || e));
        return;
      }
    }
    const userMsg = { role: "user", content: text, ...(images.length ? { images } : {}) };
    const baseSystemPrompt = SYSTEM +
      "\n\n【浏览器环境】环境隔离、指纹配置和 MCP 指定环境由 env_* 工具链处理；Agent 对话页不做环境选择。";
    const modePrompts = { auto: AUTO_BLOCK, assist: ASSIST_BLOCK };
    const chromeWin = (typeof window !== "undefined" && window.browsingContext && window.browsingContext.topChromeWindow) || null;
    try {
      const tid = await ensureThread();
      const stillCurrent = () => uiStateRef.current.currentId === tid;
      const queue = session?.queueMessage && (busy || pendingMessages.length || session.isRunning(tid));
      if (queue) {
        session.queueMessage(tid, userMsg, {
          baseSystemPrompt,
          modePrompts,
          maxRounds: 80,
          maxPerTool: 40,
          workspaceRoot: workspaceDir || null,
          win: chromeWin,
          assist: (mode || "auto") === "assist",
        });
        if (stillCurrent()) {
          setPendingMessages(session.getState(tid)?.pendingMessages || []);
          setBusy(true);
        }
      } else {
        await conversations.appendMessage(tid, userMsg);
      }
      setInput(draft => draft.trim() === text ? "" : draft);
      clearSentAttachments(pendingImages);
      if (queue) return;
      if (stillCurrent()) {
        setMessages([...messages, userMsg]);
        resetSteps();
        atBottomRef.current = true;
        autoApproveRef.current = false;
      }
      // 发给模型的会话历史从**持久化 store** 读（不靠 React messages state——settle 重载有竞态、
      // 切栏重挂载也会让它陈旧 → 之前"同一会话里回一轮就失忆"的根因）。store 是权威、含全部已落盘轮次。
      let convo = [...messages, userMsg];
      try {
        const t0 = await conversations.getThread(tid);
        if (t0 && Array.isArray(t0.messages) && t0.messages.length) {
          convo = t0.messages;
        }
      } catch {
        /* 取不到就用乐观值 */
      }
      // Stable provider-cache prefix: only invariant policy stays in system.
      // Workspace, notes, and Skill catalog are attached to the current user
      // message by AgentLoop as dynamic context.
      let sys = baseSystemPrompt;
      const dynamicParts = [
        workspaceDir
          ? `【当前工作目录】${workspaceDir}\n用 fs_list/fs_read/fs_write 读写其中文件、run_node/run_python 在此目录执行脚本验证；jsvmp trace 自动镜像到其 jsvmp/ 子目录。把抓取的脚本、还原出的实现、笔记都存到这里。`
          : "【当前工作目录】未设置。若任务需要读写文件或执行脚本，请提示用户点击侧边栏顶部「打开目录」选择一个本地目录。",
      ];
      // 模式注入：未选过 → 落定全自动（与"全自动就是当前模式"一致，并持久化，之后不再弹选择卡）。
      // 注意：直接用已解析的 tid 落库，**不要**走 chooseMode()——它内部会 currentId||ensureThread()，
      // 而此刻 setCurrentId 还没 flush（异步），会再建一条空线程并切走 currentId（run 却跑在原线程上）。
      const effMode = mode || "auto";
      if (mode == null) {
        if (stillCurrent()) {
          setMode("auto");
        }
        try {
          if (conversations.setThreadMode) {
            await conversations.setThreadMode(tid, "auto");
          }
        } catch {
          /* 持久化失败不影响本会话内生效 */
        }
      }
      sys += effMode === "assist" ? ASSIST_BLOCK : AUTO_BLOCK;
      try {
        const dg = notes && notes.digest ? await notes.digest({}, { workspaceRoot: workspaceDir || null }) : "";
        if (dg) {
          dynamicParts.push(dg);
        }
      } catch {
        /* 笔记可选，取不到不影响 */
      }
      // 只注入 Skill 元数据，正文由 Agent 按需 skill_get，避免每轮把整个知识库塞进上下文。
      try {
        const catalog = skill && skill.list
          ? await skill.list({}, { workspaceRoot: workspaceDir || null })
          : null;
        if (catalog && catalog.ok && Array.isArray(catalog.skills) && catalog.skills.length) {
          const lines = catalog.skills.slice(0, 30).map(s => `- ${s.name}: ${s.description || "无描述"}`);
          dynamicParts.push(`【当前可用 Skills】\n${lines.join("\n")}\n用户指定 Skill 时先 skill_get 读取正文。`);
        }
      } catch {
        /* Skill 目录不可读不影响普通对话 */
      }
      if (session && router) {
        const confirmMode = !!(store && store.getConfirmTools && store.getConfirmTools());
        if (stillCurrent()) {
          setBusy(true); // → 触发轮询 useEffect 流式刷 UI
        }
        // 引擎在常驻模块跑：切侧栏面板重载也不中断；UI 由轮询驱动(见上面 useEffect)，
        // done/error 由引擎自己落盘，故这里**不 await、不 finalize**。
        // assist=AI辅助逐阶段：引擎不跨回合自动续（每个 turn 结束交回用户等其选方向）。
        // run() 返回 Promise；同步启动后由常驻 session 自己收尾。catch 防止启动前异常成为未处理 rejection。
        void session.run(tid, { systemPrompt: sys, baseSystemPrompt, modePrompts, dynamicContext: dynamicParts.join("\n\n"), convo, confirmMode, assist: effMode === "assist", maxRounds: 80, maxPerTool: 40,
          // 工作目录随会话注入到每条工具调用的 ctx，WorkspaceBackend 优先使用 ctx.workspaceRoot，
          // 实现多窗口/多会话并发时各自操作各自的目录、互不干扰。
          workspaceRoot: workspaceDir || null,
          // 把**本侧栏所在的 chrome 窗口**注入 ctx.win——所有定位标签页的工具(page_eval/导航/点击/
          // webapi/jsvmp trace/signer_trace/whitebox)优先打**本窗口**的当前 tab，而非"全局聚焦窗口"，
          // 两个浏览器窗口并发跑各自的 Agent 时互不打错 tab。topChromeWindow 不随焦点变。
          win: chromeWin,
        }).catch(e => {
          if (stillCurrent()) {
            setError((e && e.message) || String(e));
          }
        });
      } else {
        // 无 session 兜底（不跨重载）：直接 chat。
        setBusy(true);
        let cancelledBoundary = false;
        try {
          cancelledBoundary = await conversations.consumeCancellationBoundary?.(tid);
          await conversations.setThreadTurnStatus?.(tid, "running");
        } catch {}
        if (cancelledBoundary) {
          dynamicParts.push("【手动取消边界】上一项任务已被用户明确取消。不要自动恢复旧任务；只有最新消息明确要求继续时才可继续。");
        }
        let fallbackConvo = convo.map(m => ({
          role: m.role,
          content: m.content,
          ...(Array.isArray(m.images) && m.images.length ? { images: m.images } : {}),
        }));
        if (typeof conversations.materializeImages === "function") {
          fallbackConvo = await conversations.materializeImages(fallbackConvo, {
            allowImages: imageSupportNow().supported !== false,
          });
        } else {
          fallbackConvo = fallbackConvo.map(({ images, ...m }) => m); // eslint-disable-line no-unused-vars
        }
        const contextText = "\n\n【本轮动态上下文】\n" + dynamicParts.join("\n\n");
        for (let i = fallbackConvo.length - 1; i >= 0; i--) {
          if (fallbackConvo[i].role === "user") {
            const content = fallbackConvo[i].content;
            fallbackConvo[i] = {
              ...fallbackConvo[i],
              content: Array.isArray(content)
                ? [...content, { type: "text", text: contextText }]
                : String(content || "") + contextText,
            };
            break;
          }
        }
        const content = (await buildClient().chat(
          [{ role: "system", content: sys }, ...fallbackConvo],
          { sessionId: tid }
        )).content;
        const am = { role: "assistant", content };
        setMessages([...convo, am]);
        await conversations.appendMessage(tid, am);
        await conversations.setThreadTurnStatus?.(tid, "completed");
        setCancellationPending(false);
        setBusy(false);
        refreshThreads();
      }
    } catch (e) {
      setError((e?.message || String(e)) + (e?.body ? "\n— " + String(e.body).slice(0, 600) : ""));
      setBusy(false);
    } finally {
      sendingRef.current = false;
      setSavingHistory(false);
    }
  }

  function actOnQueuedMessage(id, steer) {
    if (!session || !currentId) return;
    if (steer) {
      session.steerQueuedMessage(currentId, id);
      setError(null);
    } else {
      session.removeQueuedMessage(currentId, id);
    }
    const snap = session.getState(currentId);
    setPendingMessages(snap?.pendingMessages || []);
    if (steer) {
      if (snap?.running) {
        setBusy(true);
      } else if (snap?.error) {
        setError(snap.error);
      }
    }
  }

  // 「停止」按钮：让常驻引擎中断本回合（轮次边界 + 进行中的 LLM 请求都会停）。
  function stopRun() {
    try {
      if (session && currentId) {
        session.stop(currentId);
        setCancellationPending(true);
      } else if (abortRef.current) {
        abortRef.current.abort();
        setCancellationPending(true);
      }
    } catch {
      /* ignore */
    }
  }

  async function newChat() {
    setPendingFork(null);
    if (session?.isRunning(currentId)) triedFollowRef.current = currentId;
    const t = await conversations.createThread(); // 新会话不绑定目录（默认为空，需用户手动「打开目录」）
    if (session && session.acquireThread) {
      session.acquireThread([t.id], ownerRef.current); // 认领新线程（预留）→ 别的窗口认领不到，不会串对话
    }
    setSpectating(false);
    setCurrentId(t.id);
    setMessages([]);
    setPendingMessages([]);
    setCancellationPending(false);
    setUsage(null);
    setError(null);
    setNotice(null);
    setShowHistory(false);
    bindWorkspace(effectiveWorkspace(t));
    setMode(null); // 新会话未选模式 → 空状态里弹「全自动 / AI辅助」选择卡
    // 清掉上一条会话的「正在跑」实时显示（busy/liveSteps/活动工具/确认）——否则旧会话还在后台跑时
    // 一点新建，新会话会赖着上一个 agent 的实时界面（旧引擎不中断、继续后台跑，切回去即续看）。
    setBusy(false);
    resetSteps();
    setActiveTool(null);
    setPendingConfirm(null);
    refreshThreads();
  }

  // 选模式：按会话持久化（一选定整条会话沿用，除非用户再点切换）。在 fresh 线程上选时先 ensureThread 落地线程。
  async function chooseMode(m) {
    setMode(m);
    try {
      const tid = currentId || (await ensureThread());
      if (conversations.setThreadMode) {
        await conversations.setThreadMode(tid, m);
      }
    } catch {
      /* 持久化失败不影响本会话内生效 */
    }
  }
  // 顶部 chip：手动切换模式（全自动 ⇄ AI辅助），随时可改。
  function toggleMode() {
    chooseMode(mode === "assist" ? "auto" : "assist");
  }

  async function openThread(id, { auto = false } = {}) {
    // 切到历史会话：先认领。已被**别的活窗口**打开时：自动跟随不切（交给横幅）；用户主动打开则只读查看——
    // 能看进度、不能发送，需要时点「在此窗口接管」。同一时刻只有一个窗口能往这条会话里发，避免对话串。
    let heldElsewhere = false;
    if (id !== currentId && session && session.acquireThread) {
      heldElsewhere = !session.acquireThread([id], ownerRef.current);
      if (heldElsewhere && auto) {
        return false;
      }
    }
    const t = await conversations.getThread(id);
    if (t) {
      if (id !== currentId) {
        if (!auto && session?.isRunning(currentId)) triedFollowRef.current = currentId;
        setSpectating(heldElsewhere);
        setNotice(null);
      }
      setCurrentId(t.id);
      setMessages(t.messages);
      const snap = session?.getState?.(t.id);
      setPendingMessages(snap?.pendingMessages || []);
      setCancellationPending(t.cancellationPending === true);
      setUsage(t.usage || null);
      setError(!snap?.running && snap?.error ? snap.error : null);
      setPendingFork(null);
      bindWorkspace(effectiveWorkspace(t));
      setMode((t && t.mode) || null);
      // 切线程：先清掉上一条会话的实时显示，再按**目标线程**是否在后台跑同步 busy——
      // 切到没在跑的会话要清掉旧的"正在跑"界面；切到仍在后台跑的会话则续看。
      resetSteps();
      setActiveTool(null);
      setPendingConfirm(null);
      setBusy(!!(session && session.isRunning && session.isRunning(t.id)));
    }
    setShowHistory(false);
    return !!t;
  }

  async function closeForkDialog(choice) {
    if (!pendingFork) return;
    const { threadId, messageIndex, workspace, trigger } = pendingFork;
    setPendingFork(null);
    if (choice !== "create" && choice !== "share") {
      if (trigger?.isConnected) {
        trigger.focus();
      }
      return;
    }
    setSavingHistory(true);
    try {
      const branch = await conversations.forkThread(threadId, messageIndex, choice === "share" ? workspace : null);
      if (uiStateRef.current.currentId === threadId) {
        atBottomRef.current = true;
        if (await openThread(branch.id)) {
          setNotice(`已打开「${branch.title}」。`);
          inputRef.current?.focus();
        }
      }
      await refreshThreads();
    } catch (e) {
      setError("创建会话分支失败：" + (e?.message || e));
    } finally {
      setSavingHistory(false);
    }
  }

  // 「在此窗口接管」：把这条会话的占用转到本窗口；原窗口下次心跳续约失败后自动转为只读查看。
  function takeOverThread() {
    if (session && session.takeOverThread && currentId) {
      session.takeOverThread(currentId, ownerRef.current);
    }
    setSpectating(false);
    setError(null);
  }

  openThreadRef.current = openThread; // 每渲染更新，供「自动跟随」定时器调用最新闭包
  uiStateRef.current = {
    currentId,
    input,
    attachments: attachments.length,
    historyPending: savingHistory || !!pendingFork || !!renamingId || renameSavingCount > 0,
  };

  useEffect(() => {
    if (!showHistory) {
      if (renameSessionRef.current) {
        renameSessionRef.current.status = "done";
        renameSessionRef.current = null;
      }
      suppressRowOpenIdRef.current = null;
      pendingFocusEditIdRef.current = null;
      setRenamingId(null);
      setRenameDraft("");
    } else {
      void refreshThreads();
    }
  }, [showHistory, refreshThreads]);

  useEffect(() => {
    if (renamingId !== null) return;
    const targetId = pendingFocusEditIdRef.current;
    if (!targetId) return;
    pendingFocusEditIdRef.current = null;
    if (!showHistory) return;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (!active || active === document.body || active === document.documentElement) {
      editButtonRefs.current.get(targetId)?.focus?.();
    }
  }, [renamingId, showHistory, threads]);

  function pickConversationFile(mode, title, defaultName, callback) {
    try {
      if (!_CC || !_CI || !_SVC) {
        throw new Error("文件选择器不可用");
      }
      const host = _SVC.wm.getMostRecentWindow("navigator:browser");
      const fp = _CC["@mozilla.org/filepicker;1"].createInstance(_CI.nsIFilePicker);
      fp.init(host.browsingContext, title, mode);
      fp.appendFilter("Firefox Reverse 会话", "*.frx-chat.json; *.frx-chats.json");
      fp.appendFilters(_CI.nsIFilePicker.filterAll);
      if (defaultName) {
        fp.defaultString = defaultName;
        fp.defaultExtension = "json";
      }
      fp.open(rv => {
        const accepted =
          rv === _CI.nsIFilePicker.returnOK ||
          rv === _CI.nsIFilePicker.returnReplace;
        if (!accepted || !fp.file?.path) return;
        Promise.resolve(callback(fp.file.path)).catch(e => {
          setError((e && e.message) || String(e));
        });
      });
    } catch (e) {
      setError((e && e.message) || String(e));
    }
  }

  async function exportCurrentThread() {
    if (!currentId || busy || !_CI?.nsIFilePicker || !conversations.exportThreadToFile) return;
    const t = await conversations.getThread(currentId);
    const safeName = String(t?.title || "conversation").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
    pickConversationFile(
      _CI.nsIFilePicker.modeSave,
      "导出当前会话",
      `${safeName || "conversation"}.frx-chat.json`,
      async path => {
        await conversations.exportThreadToFile(currentId, path);
        setNotice("当前会话已导出。文件不包含模型配置中的 Key、工作目录、环境绑定或运行状态；对话正文会原样保留。");
      }
    );
  }

  function exportAllThreads() {
    if (busy || !_CI?.nsIFilePicker || !conversations.exportAllThreadsToFile) return;
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    pickConversationFile(
      _CI.nsIFilePicker.modeSave,
      "导出全部会话",
      `firefox-reverse-conversations-${stamp}.frx-chats.json`,
      async path => {
        const r = await conversations.exportAllThreadsToFile(path);
        const empty = r.skipped.filter(x => x.reason === "empty").length;
        const broken = r.skipped.length - empty;
        setNotice(
          `已导出 ${r.conversations} 个会话` +
            (empty ? `，${empty} 个空会话没有导出` : "") +
            (broken ? `，${broken} 个会话数据异常没有导出` : "") +
            "。文件不包含模型配置中的 Key、工作目录、环境绑定或运行状态；对话正文会原样保留。在另一台电脑上用「导入」一次导回。"
        );
      }
    );
  }

  function importConversation() {
    if (!_CI?.nsIFilePicker || !conversations.importFromFile) return;
    pickConversationFile(_CI.nsIFilePicker.modeOpen, "导入会话", "", async path => {
      const { imported, duplicates } = await conversations.importFromFile(path);
      await refreshThreads();
      // 只导入了一个就直接打开；全是导入过的、只有一个，就打开已有的那个。
      const open = imported.length === 1 ? imported[0] : !imported.length && duplicates.length === 1 ? duplicates[0] : null;
      if (open) {
        await openThread(open.id);
      }
      const parts = [];
      if (imported.length) {
        parts.push(imported.length === 1 ? "会话已作为新对话导入" : `已导入 ${imported.length} 个会话`);
      }
      if (duplicates.length) {
        parts.push(imported.length ? `${duplicates.length} 个之前已导入过，没有重复导入` : duplicates.length === 1 ? "这个会话之前已导入过，没有重复导入" : `这 ${duplicates.length} 个会话之前都已导入过，没有重复导入`);
      }
      setNotice(parts.join("，") + "。导入的会话不会自动执行历史内容，也未绑定本机目录或浏览器环境。");
    });
  }

  async function persistRename(threadId, originalTitle, rawDraft) {
    const next = String(rawDraft || "").replace(/\s+/g, " ").trim();
    if (!threadId || !next || next === originalTitle || !conversations?.renameThread) {
      return;
    }
    setRenameSavingCount(c => c + 1);
    try {
      await conversations.renameThread(threadId, next);
      await refreshThreads();
    } catch (e) {
      setError("修改会话标题失败：" + (e?.message || e));
    } finally {
      setRenameSavingCount(c => Math.max(0, c - 1));
    }
  }

  function startRenameThread(thread, ev) {
    if (ev) {
      ev.stopPropagation();
      ev.preventDefault();
    }
    if (!thread?.id || !conversations?.renameThread) return;
    const prev = renameSessionRef.current;
    if (prev && prev.status === "editing") {
      if (prev.threadId === thread.id) return;
      prev.status = "done";
      void persistRename(prev.threadId, prev.originalTitle, prev.draft);
    }
    const token = ++renameTokenSeqRef.current;
    const initial = thread.title || "";
    renameSessionRef.current = {
      token,
      threadId: thread.id,
      originalTitle: initial,
      draft: initial,
      status: "editing",
    };
    setRenamingId(thread.id);
    setRenameDraft(initial);
    setTimeout(() => {
      if (renameSessionRef.current?.token !== token) return;
      const el = renameInputRef.current;
      if (el) {
        el.focus();
        el.select?.();
      }
    }, 0);
  }

  function updateRenameDraft(token, value) {
    if (renameSessionRef.current?.token === token) {
      renameSessionRef.current.draft = value;
    }
    setRenameDraft(value);
  }

  function cancelRenameThread(token, ev, { restoreFocus = false } = {}) {
    if (ev) {
      ev.stopPropagation();
      ev.preventDefault();
    }
    const cur = renameSessionRef.current;
    if (!cur || cur.token !== token) return;
    cur.status = "done";
    renameSessionRef.current = null;
    if (restoreFocus) {
      suppressRowOpenIdRef.current = null;
      pendingFocusEditIdRef.current = cur.threadId;
    }
    setRenamingId(prev => (prev === cur.threadId ? null : prev));
    setRenameDraft("");
  }

  async function commitRenameThread(token, { restoreFocus = false } = {}) {
    const cur = renameSessionRef.current;
    if (!cur || cur.token !== token || cur.status !== "editing") return;
    cur.status = "done";
    renameSessionRef.current = null;
    if (restoreFocus) {
      suppressRowOpenIdRef.current = null;
      pendingFocusEditIdRef.current = cur.threadId;
    }
    setRenamingId(prev => (prev === cur.threadId ? null : prev));
    setRenameDraft(prev => (renameSessionRef.current ? prev : ""));
    await persistRename(cur.threadId, cur.originalTitle, cur.draft);
  }

  function onRenameKeyDown(token, ev) {
    if (ev.key === "Escape") {
      cancelRenameThread(token, ev, { restoreFocus: true });
      return;
    }
    if (ev.key === "Enter" && !ev.nativeEvent?.isComposing && ev.keyCode !== 229) {
      ev.preventDefault();
      ev.stopPropagation();
      void commitRenameThread(token, { restoreFocus: true });
    }
  }

  async function deleteThread(id, ev) {
    ev.stopPropagation();
    // 删会话不会自动停引擎：运行中的先确认并停掉，否则它会在后台继续操作页面/文件，删除后 UI 也停不了它。
    if (session && session.isRunning && session.isRunning(id)) {
      if (!window.confirm("这个会话的 Agent 还在运行。删除前会先停止它，确定删除吗？")) {
        return;
      }
      session.stop(id);
    }
    const activeRename = renameSessionRef.current;
    if (activeRename?.status === "editing") {
      if (activeRename.threadId === id) {
        activeRename.status = "done";
        renameSessionRef.current = null;
        suppressRowOpenIdRef.current = null;
        setRenamingId(null);
        setRenameDraft("");
      } else {
        await commitRenameThread(activeRename.token);
      }
    }
    session?.clearQueuedMessages?.(id);
    if (pendingFork?.threadId === id) {
      setPendingFork(null);
    }
    await conversations.deleteThread(id);
    const list = await refreshThreads();
    if (id === currentId) {
      if (list.length > 0) {
        openThread(list[0].id);
      } else {
        newChat();
      }
    }
  }

  // 有待发送的图片时才读模型配置（每次渲染都读 prefs 没必要）
  const imageSupport = attachments.length ? imageSupportNow() : null;
  const imageBlocked = !!imageSupport && imageSupport.supported === false;

  function onKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      send();
    }
  }

  return (
    // hidden 时只用 display:none 隐藏（保持挂载）：打开设置不卸载本面板，
    // 进行中的回合(busy/liveSteps/abortRef/正在跑的 send)不丢，返回后继续可见。
    // 内联 display:none 以盖过 .agent-panel{display:flex} 的 CSS 优先级。
    <div className="agent-panel" style={hidden ? { display: "none" } : undefined}>
      <header className="agent-panel__bar">
        <span className="agent-panel__title" title={TITLE}>
          <span className="agent-panel__logo" aria-hidden="true" />
          {TITLE}
        </span>
        <span className="agent-panel__actions">
          <button type="button" onClick={() => setShowHistory(v => !v)} title="历史对话" aria-label="历史对话">{ICONS.history}</button>
          <button type="button" onClick={newChat} title="新对话" aria-label="新对话">{ICONS.plus}</button>
          <button type="button" className="agent-panel__envButton" onClick={onOpenEnvironment} title="环境管理" aria-label="环境管理">
            {ICONS.env}
            <span>环境管理</span>
          </button>
          <button type="button" onClick={onOpenSettings} title="设置" aria-label="设置">{ICONS.gear}</button>
        </span>
      </header>

      {extRunning && (
        <button
          type="button"
          onClick={() => { setExtRunning(null); openThread(extRunning.id); }}
          title="外部(MCP)正在驱动另一个会话——点击切过去实时查看进度"
          style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid rgba(106,140,255,0.3)", background: "rgba(106,140,255,0.15)", color: "#6a8cff", padding: "6px 12px", cursor: "pointer", fontSize: "calc(12px * var(--frx-font-scale, 1))" }}
        >
          ⚡ 外部(MCP)正在驱动另一个会话（{extRunning.nSteps} 步）· 点击实时跟随
        </button>
      )}

      {spectating && (
        <div className="agent-spectate" role="status">
          <span>这个会话正在另一个浏览器窗口打开，这里只能查看进度。</span>
          <button type="button" onClick={takeOverThread} title="把这条会话转到本窗口，原窗口变为只读查看">
            在此窗口接管
          </button>
        </div>
      )}

      {notice && (
        <div className="agent-panel__notice">
          <span role="status">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} title="关闭">×</button>
        </div>
      )}

      {cancellationPending && !busy && (
        <div className="agent-cancel-boundary">
          上一项任务已手动取消。下一条消息默认按新任务处理；只有明确说“继续上一项任务”才会恢复。
        </div>
      )}

      <div className="agent-ws">
        <button
          type="button"
          className={`agent-ws__open ${workspaceDir ? "is-set" : ""}`}
          onClick={pickDirectory}
          title={workspaceDir ? "工作目录：" + workspaceDir + "（点击切换）" : "选择一个本地目录作为该会话的工作目录（文件读写 / 执行脚本 / trace 都落这里）"}
        >
          <span aria-hidden="true">📁</span>
          <span className="agent-ws__path">{workspaceDir ? shortPath(workspaceDir) : "打开目录"}</span>
        </button>
        <button
          type="button"
          className={`agent-ws__mode is-${mode || "unset"}`}
          onClick={toggleMode}
          title={
            mode === "assist"
              ? "AI辅助模式：逐阶段停下跟你讨论选方向（点击切到全自动）"
              : mode === "auto"
              ? "全自动模式：一条龙跑到底（点击切到AI辅助）"
              : "点击选择执行模式（全自动 / AI辅助）"
          }
        >
          <span className="agent-ws__mode-ico" aria-hidden="true">
            {mode === "assist" ? ICONS.modeAssist : mode === "auto" ? ICONS.modeAuto : ICONS.modeUnset}
          </span>
          <span>{mode === "assist" ? "AI辅助" : mode === "auto" ? "全自动" : "选模式"}</span>
        </button>
        <span
          className="agent-ws__usage"
          title={`输入 ${usage?.inputTokens || 0} · 输出 ${usage?.outputTokens || 0} · 缓存命中 ${usage?.cacheReadTokens || 0}`}
        >
          Token {fmtTokens(usage?.inputTokens)} / {fmtTokens(usage?.outputTokens)}
          {usage?.inputTokens > 0 && usage?.cacheReadTokens > 0
            ? ` · 缓存 ${Math.round((usage.cacheReadTokens / usage.inputTokens) * 100)}%`
            : ""}
        </span>
        {workspaceDir && (
          <span className="agent-ws__tools">
            <button
              type="button"
              className="agent-ws__btn"
              onClick={() => {
                if (!filesOpen) {
                  refreshFiles();
                }
                setFilesOpen(v => !v);
              }}
              title="查看工作目录文件"
            >
              {filesOpen ? "▾" : "▸"} 文件{files.length ? `(${files.length})` : ""}
            </button>
            <button type="button" className="agent-ws__btn" onClick={revealDir} title="在访达中显示">↗</button>
          </span>
        )}
      </div>
      {filesOpen && workspaceDir && (
        <div className="agent-ws__files">
          {files.length === 0 ? (
            <div className="agent-ws__empty">（空目录）</div>
          ) : (
            files.map((f, i) => (
              <div key={i} className={`agent-ws__file is-${f.type}`} title={f.path}>
                <span aria-hidden="true">{f.type === "dir" ? "📂" : "📄"}</span>
                <span className="agent-ws__fpath">{f.path}</span>
                {f.size != null && <span className="agent-ws__fsize">{fmtSize(f.size)}</span>}
              </div>
            ))
          )}
          <button type="button" className="agent-ws__refresh" onClick={() => refreshFiles()}>刷新</button>
        </div>
      )}

      {showHistory && (
        <div className="agent-history">
          <div className="agent-history__head">
            <span>历史对话（{threads.length}）</span>
            <span className="agent-history__tools">
              <button type="button" onClick={importConversation} title="从会话文件导入为新会话：单个会话或全部会话的文件都可以，导入过的不会重复导入">导入</button>
              <button type="button" onClick={exportCurrentThread} disabled={!currentId || busy} title={busy ? "当前任务结束或停止后再导出" : "导出当前会话为 JSON"}>导出</button>
              <button type="button" onClick={exportAllThreads} disabled={busy || threads.length === 0} title={busy ? "当前任务结束或停止后再导出" : "把全部历史会话导出成一个文件，换电脑后用「导入」一次导回"}>全部导出</button>
              <button type="button" className="agent-history__close" onClick={() => setShowHistory(false)} title="关闭">×</button>
            </span>
          </div>
          <div className="agent-history__list">
            {threads.length === 0 && <div className="agent-history__empty">暂无历史</div>}
            {threads.map(t => {
              const isRenaming = renamingId === t.id;
              const activeToken = isRenaming ? renameSessionRef.current?.token : null;
              return (
                <div
                  key={t.id}
                  className={`agent-history__item ${t.id === currentId ? "is-current" : ""} ${isRenaming ? "is-renaming" : ""}`}
                  onMouseDownCapture={() => {
                    suppressRowOpenIdRef.current = renamingId === t.id ? t.id : null;
                  }}
                  onClick={() => {
                    if (suppressRowOpenIdRef.current === t.id) {
                      suppressRowOpenIdRef.current = null;
                      return;
                    }
                    if (!isRenaming) openThread(t.id);
                  }}
                  title={isRenaming ? undefined : t.title}
                >
                  <div className="agent-history__item-main">
                    {isRenaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        className="agent-history__rename-input"
                        value={renameDraft}
                        maxLength={120}
                        aria-label="修改会话标题"
                        onClick={ev => ev.stopPropagation()}
                        onChange={ev => updateRenameDraft(activeToken, ev.target.value)}
                        onKeyDown={ev => onRenameKeyDown(activeToken, ev)}
                        onBlur={() => { void commitRenameThread(activeToken); }}
                      />
                    ) : (
                      <div className="agent-history__item-title">{t.title}</div>
                    )}
                    <div className="agent-history__item-meta">{fmtTime(t.updatedAt)} · {t.count} 条</div>
                  </div>
                  {!isRenaming && (
                    <button
                      ref={el => {
                        if (el) editButtonRefs.current.set(t.id, el);
                        else editButtonRefs.current.delete(t.id);
                      }}
                      type="button"
                      className="agent-history__edit"
                      onMouseDown={ev => ev.preventDefault()}
                      onClick={ev => startRenameThread(t, ev)}
                      title="修改标题"
                      aria-label="修改标题"
                    >
                      {ICONS.edit}
                    </button>
                  )}
                  <button
                    type="button"
                    className="agent-history__del"
                    onMouseDown={ev => ev.preventDefault()}
                    onClick={ev => deleteThread(t.id, ev)}
                    title="删除对话"
                    aria-label="删除对话"
                  >
                    {ICONS.close}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="agent-panel__messages" ref={listRef} onScroll={onListScroll}>
        {messages.length === 0 && (
          <div className="agent-panel__empty">
            {!mode && (
              <div className="agent-mode-pick">
                <div className="agent-mode-pick__title">这个会话怎么跟我配合？</div>
                <button type="button" className="agent-mode-pick__opt" onClick={() => chooseMode("auto")}>
                  <span className="agent-mode-pick__head"><span className="agent-mode-pick__ico" aria-hidden="true">{ICONS.modeAuto}</span>全自动</span>
                  <span className="agent-mode-pick__desc">给我目标接口/参数，我一条龙自主搞定（侦察→定位→验证→补环境→实打），中途不打扰你。</span>
                </button>
                <button type="button" className="agent-mode-pick__opt" onClick={() => chooseMode("assist")}>
                  <span className="agent-mode-pick__head"><span className="agent-mode-pick__ico" aria-hidden="true">{ICONS.modeAssist}</span>AI辅助</span>
                  <span className="agent-mode-pick__desc">我先给方案，之后每做完一个阶段（入口定位 / 字节trace / DOM-API trace / 构造实现）就停下汇报、给你方向选项，你来选、逐步推进。</span>
                </button>
                <div className="agent-mode-pick__hint">选完仍可随时点顶部模式标切换。</div>
              </div>
            )}
            {mode && <>问点什么开始……</>}
            {toolNames.length > 0 && (
              <div className="agent-panel__tools-hint">
                已接入 {toolNames.length} 个工具：页面 / 网络 / 代码 / 扩展 / 指纹环境 / JSVMP
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg msg--${m.role}`}>
            <div className="msg__role">{m.role === "user" ? "你" : "Agent助手"}</div>
            {m.role === "assistant" ? (
              <AssistantBody steps={m.steps} content={m.content} />
            ) : (
              <div className="msg__content">
                {Array.isArray(m.images) && m.images.length ? <MessageImages images={m.images} store={conversations} /> : null}
                {m.content}
              </div>
            )}
            <button
              type="button"
              className="msg__fork"
              disabled={savingHistory || !currentId}
              onClick={event => setPendingFork({ threadId: currentId, messageIndex: i, workspace: workspaceDir, trigger: event.currentTarget })}
              title="从这里分支，在新会话中继续"
              aria-label={`从这里分支（第 ${i + 1} 条消息）`}
            >
              {ICONS.fork}
            </button>
          </div>
        ))}
        {busy && (
          <div className="msg msg--assistant">
            <div className="msg__role">Agent助手</div>
            {liveSteps.length > 0 ? (
              <div className="msg__content msg__content--live">
                <StepList steps={liveSteps} live />
              </div>
            ) : (
              <div className="msg__content msg--pending">
                {activeTool ? `…调用工具 ${activeTool}` : "…思考中"}
              </div>
            )}
          </div>
        )}
      </div>

      {pendingFork && (
        <ForkDialog messageIndex={pendingFork.messageIndex} workspace={pendingFork.workspace} onClose={closeForkDialog} />
      )}

      {pendingConfirm && (
        <div className="agent-confirm">
          <span className="agent-confirm__msg">
            Agent 要调用工具 <b>{pendingConfirm.call.name}</b>，允许？
          </span>
          {confirmArgsPreview(pendingConfirm.call.args) && (
            <pre className="agent-confirm__args">{confirmArgsPreview(pendingConfirm.call.args)}</pre>
          )}
          <span className="agent-confirm__btns">
            <button type="button" onClick={() => { pendingConfirm.resolve(true); setPendingConfirm(null); }}>批准</button>
            <button type="button" onClick={() => { pendingConfirm.resolve(false); setPendingConfirm(null); }}>拒绝</button>
            <button
              type="button"
              title="本轮后续工具不再询问；要彻底关闭确认，请到设置里取消勾选"
              onClick={() => {
                autoApproveRef.current = true; // 本回合后续工具不再询问
                pendingConfirm.resolve(true, true); // all=true → 引擎本轮后续工具自动批准
                setPendingConfirm(null);
              }}
            >
              本轮都允许
            </button>
          </span>
        </div>
      )}

      {error && <div className="agent-panel__error">⚠ {error}</div>}

      <div
        className={`agent-panel__composer${dragOver ? " is-dragover" : ""}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {pendingMessages.length > 0 && (
          <ol className="agent-queue" aria-label="待发送消息">
            {pendingMessages.map(({ id, text, imageCount, steering }) => (
              <li key={id}>
                {ICONS.queued}
                <span className="agent-queue__text" title={text || (imageCount > 0 ? `${imageCount} 张图片` : "")}>
                  {text ? (imageCount > 0 ? `${text} [${imageCount} 张图片]` : text) : (imageCount > 0 ? `[${imageCount} 张图片]` : "")}
                </span>
                <button type="button" disabled={spectating || steering} onClick={() => actOnQueuedMessage(id, true)}
                  title={steering ? "正在等待当前步骤收尾并转向" : busy ? "立即用这条消息引导当前回复" : "发送这条消息并继续队列"}>
                  {ICONS.steer}{steering ? "引导中…" : busy ? "引导" : "发送"}
                </button>
                <button type="button" disabled={spectating || steering} onClick={() => actOnQueuedMessage(id, false)}
                  aria-label="移除这条待发消息" title="移除这条待发消息">{ICONS.trash}</button>
              </li>
            ))}
          </ol>
        )}
        {(attachments.length > 0 || preparing > 0) && (
          <div className="agent-attach">
            {attachments.map(a => {
              const label = describeImage({ mime: a.mime, width: a.width, height: a.height, size: a.bytes.length });
              const scaled = a.sourceWidth && a.sourceWidth !== a.width ? `，原图 ${a.sourceWidth}×${a.sourceHeight} 已缩小` : "";
              return (
                <div key={a.key} className="agent-attach__item" title={label + scaled}>
                  {a.url ? <img src={a.url} alt={label} /> : <span className="agent-attach__label">{label}</span>}
                  <button
                    type="button"
                    className="agent-attach__remove"
                    onClick={() => removeAttachment(a.key)}
                    title="移除这张图片"
                    aria-label="移除这张图片"
                  >
                    {ICONS.close}
                  </button>
                </div>
              );
            })}
            {preparing > 0 && <div className="agent-attach__item is-loading">处理中…</div>}
          </div>
        )}
        {imageBlocked && <div className="agent-attach__warn">⚠ {unsupportedImageText(imageSupport.model)}</div>}
        {attachments.length > 0 && !imageBlocked && (() => {
          const support = imageSupport;
          if (support.supported == null) {
            return (
              <div className="agent-attach__note">
                没认出当前模型{support.model ? `（${support.model}）` : ""}能不能看图，会照常发送；发送报错的话，在设置 → 模型配置里把「图片输入」改成「不支持」，或换一个能看图的模型。
              </div>
            );
          }
          return null;
        })()}
        {attachNotice && <div className="agent-attach__note">{attachNotice}</div>}
        <div className="agent-panel__input">
          <div className="agent-panel__input-field">
            <textarea
              ref={inputRef}
              value={input}
              placeholder={busy && session?.queueMessage ? "输入补充，Enter 排队，Shift+Enter 换行" : "输入消息，Enter 发送，Shift+Enter 换行，可粘贴图片"}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              rows={2}
            />
            <div className="agent-panel__input-tools">
              <input
                ref={fileInputRef}
                className="agent-panel__file-input"
                type="file"
                accept="image/*"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                onChange={onPickImages}
              />
              <button
                type="button"
                className="agent-panel__attach-btn"
                disabled={spectating || savingHistory || attachments.length >= MAX_IMAGES_PER_MESSAGE}
                onClick={() => fileInputRef.current?.click()}
                title={attachments.length >= MAX_IMAGES_PER_MESSAGE ? `一条消息最多带 ${MAX_IMAGES_PER_MESSAGE} 张图片` : "选择本地图片（也可直接粘贴或拖入图片）"}
                aria-label="添加图片"
              >
                {ICONS.image}
              </button>
              {modelProfiles.length > 0 && (
                <select className="agent-panel__model" aria-label="切换已保存的模型" title="选择下一条回复使用的模型"
                  value={activeProfileId} onFocus={refreshModels} onChange={event => switchModel(event.target.value)}>
                  {modelProfiles.map(p => (
                    <option key={p.id} value={p.id}>{p.name}{p.model && p.model !== p.name ? ` · ${p.model}` : ""}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
          {busy && (
            <button type="button" className="agent-panel__stop" disabled={spectating} onClick={stopRun} title="停止当前回复">
              停止
            </button>
          )}
          {(!busy || (session?.queueMessage && (!!input.trim() || attachments.length > 0))) && (
            <button
              type="button"
              onClick={send}
              disabled={spectating || (!input.trim() && !attachments.length) || preparing > 0 || imageBlocked || savingHistory}
              title={imageBlocked ? "当前模型不支持看图：去掉图片，或换一个能看图的模型" : undefined}
            >
              {busy ? "排队" : "发送"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
