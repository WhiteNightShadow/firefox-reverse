/* dev/selftest-history-transfer.mjs — 历史抽屉的「全部导出」和「导入」（#7）：在办公电脑上把全部会话导出成一个文件，
 * 回家后一次导回；再导一次不重复导入；单会话文件照样能导。用真的 ConversationStore（内存模式，IOUtils 接到 node 的文件系统）
 * 和一个假的文件选择器，点按钮走完整流程。
 *
 *   node dev/selftest-history-transfer.mjs
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

process.env.NODE_ENV = "production";
const dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node });
Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
// jsdom 没有实现 dialog 的顶层显示/关闭；真实键盘和焦点行为另在 Firefox 验证。
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
  this.querySelector("button").focus();
};
dom.window.HTMLDialogElement.prototype.close = function (value = "") {
  this.returnValue = value;
  this.open = false;
  this.dispatchEvent(new window.Event("close"));
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// 文件读写走 node；ConversationStore 本身用内存模式，只有导出/导入文件时才碰 IOUtils。
globalThis.IOUtils = {
  writeUTF8: async (path, text) => writeFile(path, text, "utf8"),
  readUTF8: async path => readFile(path, "utf8"),
  stat: async path => ({ size: (await stat(path)).size }),
};
globalThis.PathUtils = {};

// 假的文件选择器：nextPath 是「用户选中的文件」，picks 记下每次打开时的标题、模式、过滤器和默认文件名。
let nextPath = null;
const picks = [];
const FilePicker = { modeOpen: 0, modeSave: 1, modeGetFolder: 2, returnOK: 0, returnCancel: 1, returnReplace: 2, filterAll: 1 };
globalThis.Ci = { nsIFilePicker: FilePicker, nsIFile: {} };
globalThis.Cc = {
  "@mozilla.org/filepicker;1": {
    createInstance: () => {
      const pick = { filters: [] };
      picks.push(pick);
      return {
        init: (_ctx, title, mode) => Object.assign(pick, { title, mode }),
        appendFilter: (_name, pattern) => pick.filters.push(pattern),
        appendFilters: () => {},
        set defaultString(v) { pick.defaultString = v; },
        set defaultExtension(v) { pick.defaultExtension = v; },
        get file() { return nextPath ? { path: nextPath } : null; },
        open: callback => setTimeout(() => callback(nextPath ? FilePicker.returnOK : FilePicker.returnCancel), 0),
      };
    },
  },
};
globalThis.Services = {
  wm: { getMostRecentWindow: () => ({ browsingContext: {} }) },
  prefs: { getBoolPref: () => true, setBoolPref() {} },
};

const session = {
  isRunning: () => false,
  getState: () => null,
  acquireThread: ids => ids[0],
  renewThread: () => true,
  releaseThread() {},
  takeOverThread: id => id,
  listRunning: () => [],
  respondConfirm() {},
  stop() {},
  run: async () => {},
};

const sidebar = fileURLToPath(new URL("../", import.meta.url));
const temp = await mkdtemp(join(sidebar, "node_modules/.history-transfer-test-"));
const files = await mkdtemp(join(tmpdir(), "frx-history-transfer-"));
let root = null;
try {
  await build({
    absWorkingDir: sidebar,
    entryPoints: ["content/AgentPanel.jsx"],
    outdir: temp,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["react", "react-dom"],
    outExtension: { ".js": ".mjs" },
    logLevel: "error",
  });
  const React = (await import("react")).default;
  const { createRoot } = await import("react-dom/client");
  const { default: AgentPanel } = await import(pathToFileURL(join(temp, "AgentPanel.mjs")));
  const { ConversationStore } = await import(pathToFileURL(join(sidebar, "modules/ConversationStore.sys.mjs")));

  const button = title => [...document.querySelectorAll("button")].find(b => b.textContent === title || b.getAttribute("title") === title);
  const click = async el => {
    el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await sleep(150);
  };
  // 打开一个会话会顺手关掉历史抽屉；点抽屉里的按钮前先确认它开着。
  const historyButton = async title => {
    if (!document.querySelector(".agent-history")) {
      await click(button("历史对话"));
    }
    return button(title);
  };
  const notice = () => [...document.querySelectorAll("span")].map(s => s.textContent).find(t => /会话/.test(t) && /导/.test(t)) || "";
  const mount = async (conversations, panelProps = {}) => {
    if (root) {
      root.unmount();
    }
    root = createRoot(document.getElementById("root"));
    root.render(React.createElement(AgentPanel, { conversations, session, store: {}, router: {}, buildClient: () => ({}), ...panelProps }));
    await sleep(300);
    await click(button("历史对话"));
  };

  // 办公电脑：两个有内容的会话，外加一个空会话
  const office = new ConversationStore({ memoryOnly: true });
  const a = await office.createThread();
  await office.appendMessage(a.id, { role: "user", content: "签名入口在哪" });
  await office.appendMessage(a.id, { role: "assistant", content: "在 sign()" });
  await office.renameThread(a.id, "签名分析");
  await office.createThread();
  const b = await office.createThread();
  await office.appendMessage(b.id, { role: "user", content: "抓一下登录请求" });
  await office.renameThread(b.id, "登录抓包");
  await mount(office);

  const exportAll = await historyButton("全部导出");
  assert(exportAll && !exportAll.disabled, "历史抽屉里有「全部导出」，有会话时可用");
  const bundlePath = join(files, "all.frx-chats.json");
  nextPath = bundlePath;
  await click(exportAll);
  const savePick = picks.at(-1);
  assert.equal(savePick.mode, FilePicker.modeSave, "导出全部打开的是保存对话框");
  assert.match(savePick.defaultString, /^firefox-reverse-conversations-\d{8}\.frx-chats\.json$/, "默认文件名带日期和 .frx-chats.json");
  assert(savePick.filters.some(f => f.includes("*.frx-chats.json") && f.includes("*.frx-chat.json")), "文件过滤器两种扩展名都认");
  const written = JSON.parse(await readFile(bundlePath, "utf8"));
  assert.equal(written.format, "firefox-reverse-conversations");
  assert.deepEqual(written.conversations.map(c => c.title), ["登录抓包", "签名分析"], "文件里是两个有内容的会话，按最近更新排序");
  assert.match(notice(), /已导出 2 个会话，1 个空会话没有导出/, "提示导出了几个、跳过了几个空会话");

  // 家里的电脑：一次导回
  const home = new ConversationStore({ memoryOnly: true });
  await mount(home);
  nextPath = bundlePath;
  await click(await historyButton("导入"));
  assert.equal(picks.at(-1).mode, FilePicker.modeOpen, "导入打开的是打开文件对话框");
  const titles = (await home.listThreads()).filter(t => t.count > 0).map(t => t.title);
  assert.deepEqual(titles, ["登录抓包", "签名分析"], "两个会话都导进来了，先后顺序不变");
  assert.match(notice(), /已导入 2 个会话/, "提示导入了几个");
  const items = [...document.querySelectorAll(".agent-history__item")].map(el => el.getAttribute("title"));
  assert(items.includes("登录抓包") && items.includes("签名分析"), "历史列表刷新出导入的会话");

  // 再导一次：不重复
  await click(await historyButton("导入"));
  assert.equal((await home.listThreads()).filter(t => t.count > 0).length, 2, "同一个文件再导一次不重复导入");
  assert.match(notice(), /这 2 个会话之前都已导入过，没有重复导入/, "提示都已导入过");

  // 单会话文件：导入过的直接打开已有的那个；新的作为新对话导入
  const singlePath = join(files, "one.frx-chat.json");
  await writeFile(singlePath, await office.exportThreadJSON(a.id), "utf8");
  nextPath = singlePath;
  await click(await historyButton("导入"));
  assert.match(notice(), /这个会话之前已导入过，没有重复导入/, "单会话文件导入过也不重复");
  await office.appendMessage(a.id, { role: "user", content: "办公室又问了一句" });
  await writeFile(singlePath, await office.exportThreadJSON(a.id), "utf8");
  await click(await historyButton("导入"));
  assert.match(notice(), /会话已作为新对话导入/, "来源更新过的单会话作为新对话导入");
  assert.equal((await home.listThreads()).filter(t => t.count > 0).length, 3);

  // 坏文件：报错，不导入
  const badPath = join(files, "bad.frx-chats.json");
  await writeFile(badPath, '{"format":"firefox-reverse-conversations","schemaVersion":1,"conversations":[{"messages":[{"role":"system","content":"x"}]}]}', "utf8");
  nextPath = badPath;
  await click(await historyButton("导入"));
  assert.match(document.querySelector(".agent-panel__error")?.textContent || "", /第 1 个会话：第 1 条消息角色无效/, "坏文件报出原因");
  assert.equal((await home.listThreads()).filter(t => t.count > 0).length, 3, "坏文件一个都不导入");

  // 只有空会话时「全部导出」不可用：新 profile 里只有挂载时建的那个空会话
  const empty = new ConversationStore({ memoryOnly: true });
  await mount(empty);
  nextPath = join(files, "nothing.frx-chats.json");
  await click(await historyButton("全部导出"));
  assert.match(document.querySelector(".agent-panel__error")?.textContent || "", /没有可导出的会话/, "全是空会话时提示没有可导出的");

  // 从中间一条回复分支后实际发送，再从历史抽屉分别打开两条会话。
  const chats = new ConversationStore({ memoryOnly: true });
  const source = await chats.createThread("周末安排", null, "assist");
  await chats.appendMessage(source.id, { role: "user", content: "周末做什么？" });
  await chats.appendMessage(source.id, { role: "assistant", content: "看展，或者爬山。" });
  await chats.appendMessage(source.id, { role: "user", content: "先聊爬山。" });
  const requests = [];
  await mount(chats, { session: null, buildClient: () => ({
    chat: async messages => { requests.push(messages); return { content: "聊聊看展。" }; },
  }) });
  await click(document.querySelector(".agent-history__item.is-current"));
  const forkButtons = document.querySelectorAll(".msg__fork");
  assert.equal(forkButtons.length, 3, "每条历史消息都有分支入口");
  for (const [i, fork] of forkButtons.entries()) {
    assert(fork.previousElementSibling.matches(".msg__content"), "分支按钮紧跟在消息气泡下方");
    assert(fork.querySelector("svg") && !fork.textContent.trim(), "按钮显示分支图标");
    assert.match(fork.title, /从这里分支/);
    assert.equal(fork.getAttribute("aria-label"), `从这里分支（第 ${i + 1} 条消息）`);
  }
  const transcript = () => [...document.querySelectorAll(".msg__content")].map(el => el.textContent);
  const chooseBranchAction = async (label, workspace = null) => {
    const threadCount = (await chats.listThreads()).length;
    const trigger = document.querySelectorAll(".msg__fork")[1];
    await click(trigger);
    const dialog = document.querySelector(".agent-panel dialog[open]");
    assert(dialog, "点击分支先在侧栏内弹出确认框");
    assert.equal((await chats.listThreads()).length, threadCount, "确认前不创建分支");
    const buttons = [...dialog.querySelectorAll("button")];
    if (workspace) {
      assert(dialog.textContent.includes(workspace), "提示中显示将要共用的原目录");
      assert.deepEqual(buttons.map(b => b.textContent), ["取消", "暂不设置", "共用工作目录"]);
    } else {
      assert.match(dialog.textContent, /原会话未设置工作目录/);
      assert.deepEqual(buttons.map(b => b.textContent), ["取消", "创建分支"]);
    }
    if (label === "Escape") {
      dialog.close();
      await sleep(50);
    } else {
      await click(buttons.find(b => b.textContent === label));
    }
    assert(!document.querySelector(".agent-panel dialog"));
    if (label === "取消" || label === "Escape") assert.equal(document.activeElement, trigger);
  };
  await chooseBranchAction("Escape");
  await chooseBranchAction("取消");
  assert.equal((await chats.listThreads()).length, 1);
  assert.deepEqual(transcript(), source.messages.map(m => m.content));
  await chooseBranchAction("创建分支");
  const [branch] = await chats.listThreads();
  assert.equal(branch.workspace, null);
  assert.deepEqual(transcript(), ["周末做什么？", "看展，或者爬山。"], "打开的新会话止于选中的消息");
  assert.equal(requests.length, 0, "分支操作本身不会请求模型");
  const textarea = document.querySelector(".agent-panel__input textarea");
  assert.equal(document.activeElement, textarea, "打开分支后可以直接输入");
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(textarea, "聊聊看展。");
  textarea.dispatchEvent(new window.Event("input", { bubbles: true }));
  await sleep(30);
  await click(button("发送"));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].slice(1, 3).map(m => m.content), ["周末做什么？", "看展，或者爬山。"]);
  assert.equal(requests[0].length, 4, "模型收到系统提示、两条历史消息和新的追问");
  assert.match(requests[0][3].content, /^聊聊看展。/);
  assert.equal((await chats.getThread(branch.id)).messages.length, 4);
  assert.equal((await chats.getThread(source.id)).messages.length, 3);
  await historyButton("历史对话");
  assert.equal(document.querySelector(".agent-history__item.is-current").title, branch.title);
  await click([...document.querySelectorAll(".agent-history__item")].find(el => el.title === source.title));
  assert.deepEqual(transcript(), ["周末做什么？", "看展，或者爬山。", "先聊爬山。"], "从历史返回原会话还能沿原话题续聊");

  nextPath = files;
  await click(document.querySelector(".agent-ws__open"));
  assert.equal((await chats.getThread(source.id)).workspace, files);
  await chooseBranchAction("取消", files);
  assert.equal((await chats.listThreads()).length, 2);
  assert.deepEqual(transcript(), source.messages.map(m => m.content), "取消后留在原会话");
  await chooseBranchAction("共用工作目录", files);
  const [shared] = await chats.listThreads();
  assert.equal(shared.workspace, files);
  assert.deepEqual(transcript(), source.messages.slice(0, 2).map(m => m.content));
  assert(document.querySelector(".agent-ws__open.is-set").title.includes(files), "打开分支即绑定共用路径");
  await chooseBranchAction("暂不设置", files);
  assert.equal((await chats.listThreads())[0].workspace, null);
  assert.equal(document.querySelector(".agent-ws__path").textContent, "打开目录");
  assert.equal((await chats.getThread(shared.id)).workspace, files, "分支留空不影响来源目录");

  // 历史对话内联修改标题（#44）：点击「修改标题」不关闭抽屉、不误切当前会话；Enter 提交持久化，Escape 取消不落盘，未改动失焦不刷排序。
  await historyButton("历史对话");
  const targetRow = [...document.querySelectorAll(".agent-history__item")].find(el => el.title === source.title);
  assert(targetRow, "历史抽屉里能找到原会话行");
  await click(targetRow.querySelector(".agent-history__edit"));
  assert(document.querySelector(".agent-history"), "点修改标题不会关闭历史抽屉");
  const renameInput = document.querySelector(".agent-history__rename-input");
  assert(renameInput && renameInput.value === source.title, "进入内联标题输入框并预填原标题");
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(renameInput, "  周末出行计划（已改名）  ");
  renameInput.dispatchEvent(new window.Event("input", { bubbles: true }));
  await sleep(30);
  renameInput.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(120);
  assert(!document.querySelector(".agent-history__rename-input"), "回车后退出编辑态");
  assert.equal((await chats.getThread(source.id)).title, "周末出行计划（已改名）", "新标题持久化进 ConversationStore");
  assert([...document.querySelectorAll(".agent-history__item")].some(el => el.title === "周末出行计划（已改名）"), "历史列表实时刷新为新标题");

  // Escape 取消修改：保留现有标题
  const renamedRow = [...document.querySelectorAll(".agent-history__item")].find(el => el.title === "周末出行计划（已改名）");
  await click(renamedRow.querySelector(".agent-history__edit"));
  const escInput = document.querySelector(".agent-history__rename-input");
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(escInput, "临时草稿不保存");
  escInput.dispatchEvent(new window.Event("input", { bubbles: true }));
  await sleep(30);
  escInput.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(80);
  assert(!document.querySelector(".agent-history__rename-input"), "Escape 退出编辑态");
  assert.equal((await chats.getThread(source.id)).title, "周末出行计划（已改名）", "Escape 取消后原标题不变");

  // 未改动直接失焦：不更新 updatedAt 排序；点击同行空白收起输入框也不会误触发 openThread 关闭抽屉
  const tsBeforeNoop = (await chats.getThread(source.id)).updatedAt;
  const noopRow = [...document.querySelectorAll(".agent-history__item")].find(el => el.title === "周末出行计划（已改名）");
  await click(noopRow.querySelector(".agent-history__edit"));
  const noopInput = document.querySelector(".agent-history__rename-input");
  const noopMeta = noopRow.querySelector(".agent-history__item-meta");
  noopMeta.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
  noopInput.blur();
  await sleep(60);
  noopMeta.dispatchEvent(new window.MouseEvent("mouseup", { bubbles: true }));
  noopMeta.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await sleep(80);
  assert(document.querySelector(".agent-history"), "点击同行非输入区域收起编辑框不会误打开会话关抽屉");
  assert.equal((await chats.getThread(source.id)).updatedAt, tsBeforeNoop, "标题未变失焦不刷新 updatedAt");

  // 跨行编辑切换竞态保护：编辑 Row A（慢速保存）时点 Row B 的「修改标题」，Row A 后台落盘且绝不清空 Row B 的新草稿
  const allRows = [...document.querySelectorAll(".agent-history__item")];
  assert(allRows.length >= 2, "至少有两条历史会话供跨行切换测试");
  const rowA = allRows[0];
  const rowB = allRows[1];
  const rowBInitialTitle = rowB.title;
  const realRename = chats.renameThread.bind(chats);
  chats.renameThread = async (id, title) => {
    await sleep(90);
    return realRename(id, title);
  };
  try {
    await click(rowA.querySelector(".agent-history__edit"));
    const inputA = document.querySelector(".agent-history__rename-input");
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(inputA, "跨行异步保存标题A");
    inputA.dispatchEvent(new window.Event("input", { bubbles: true }));
    await sleep(20);
    const editBtnB = rowB.querySelector(".agent-history__edit");
    const mdPrevented = !editBtnB.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    assert(mdPrevented, "修改标题按钮 mousedown 阻止默认失焦重排");
    await click(editBtnB);
    const inputB = document.querySelector(".agent-history__rename-input");
    assert.equal(inputB.value, rowBInitialTitle, "立即切换到 Row B 编辑框");
    await sleep(160);
    assert.equal(document.querySelector(".agent-history__rename-input")?.value, rowBInitialTitle, "Row A 后台收尾不清空 Row B 的输入草稿");
    assert([...document.querySelectorAll(".agent-history__item")].some(el => el.title === "跨行异步保存标题A") || (await chats.listThreads()).some(t => t.title === "跨行异步保存标题A"), "Row A 的修改在后台正常持久化");
    document.querySelector(".agent-history__rename-input").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await sleep(60);
  } finally {
    chats.renameThread = realRename;
  }

  // 编辑运行中会话时点击同行「删除对话」但取消 confirm：不得提前触发 onBlur 偷存未确认草稿
  await mount(chats);
  await historyButton("历史对话");
  const runningTarget = (await chats.listThreads())[0];
  const titleBeforeCancelDel = runningTarget.title;
  const origIsRunning = session.isRunning;
  const origConfirm = window.confirm;
  session.isRunning = id => id === runningTarget.id;
  window.confirm = () => false;
  try {
    const runRow = [...document.querySelectorAll(".agent-history__item")].find(el => el.title === titleBeforeCancelDel);
    await click(runRow.querySelector(".agent-history__edit"));
    const runInput = document.querySelector(".agent-history__rename-input");
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(runInput, "不应被偷存的草稿");
    runInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    await sleep(20);
    const delBtn = runRow.querySelector(".agent-history__del");
    const delMdPrevented = !delBtn.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    assert(delMdPrevented, "编辑态同行删除按钮 mousedown 阻止提前 blur");
    await click(delBtn);
    assert.equal((await chats.getThread(runningTarget.id)).title, titleBeforeCancelDel, "取消删除确认后未确认草稿未写入 Store");
    assert(document.querySelector(".agent-history__rename-input"), "取消删除后仍保持原编辑态");
    document.querySelector(".agent-history__rename-input").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await sleep(60);
    assert.equal(document.activeElement?.getAttribute("title"), "修改标题", "按 Escape 退出编辑后键盘焦点恢复至该行修改标题按钮");
  } finally {
    session.isRunning = origIsRunning;
    window.confirm = origConfirm;
  }

  console.log("history transfer selftest: all passed");
} finally {
  if (root) {
    root.unmount();
  }
  await rm(temp, { recursive: true, force: true });
  await rm(files, { recursive: true, force: true });
}
