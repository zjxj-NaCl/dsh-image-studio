# 变更记录

写法参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [0.11.11] - 2026-11-29

上一版把面板路由前缀挪到 `/plugins/dsh-image-studio` 之后，我做了本机复测，顺带把一个只在
「运气到了才出现」的测试缺陷钉死。产品代码一行没改，改的是两个测试夹具。

起因是 `test-comfy.mjs` 大约每几十次会红一次，报「无法连接 ComfyUI」——而同一台机器上根本没有
ComfyUI 参与。之前跑「300 轮全绿」「120 轮全绿」都以为它消失了，其实没有：那些轮次的 OS 没有把端口
复用给下一个用例，触发条件压根没出现，绿只是没测到。这次改成**固定端口强制复用**来复现，200 轮里
100 轮失败，拿到 `ECONNRESET`，机制才清楚：undici 的连接池按 origin 记账，上一个用例的 stub 关掉后，
它握着的空闲 keep-alive socket 仍在池里；下一个用例若拿到**同一个** `127.0.0.1:<port>`，请求就写进
了那条死连接。

顺带确认了这不是产品缺陷：模拟「ComfyUI 重启后立刻请求」200 轮，零失败——因为它重连时会新建连接，
只有池里那条已知死掉的旧 socket 才会被误用。所以修的是夹具，不是 `src/comfy.js`。

### 修复

- **测试夹具会把死 socket 留给下一个用例**：`test-comfy.mjs` 与 `test-image-api.mjs` 的 stub 现在统一
  回 `Connection: close`，每个请求都走新连接，连接池无从复用。这两个脚本都是「一个用例起一个服务器、
  用完就关」，正是最容易撞上端口复用的形状。
- **拿固定端口把偶发变成必然**：把 stub 钉在一个固定端口上，让每个用例都复用同一 origin，`test-comfy.mjs`
  200 轮失败 100 轮；换成 `Connection: close` 后同样条件下 200 轮零失败。修复前后都在同一台机器上跑，
  唯一的变量就是那行响应头。

### 变更

- 用例数与断言数都不变（合计仍是 239 项，`test-comfy.mjs` 25 项、`test-image-api.mjs` 23 项），
  stub 行为变了但用例断言没有放宽。
- 修好的 `test-comfy.mjs` 连跑 400 轮零失败，`test-image-api.mjs` 与其余八个脚本全部通过；
  `node build.mjs --check` 仍是 `Build outputs match source.`，构建戳仍为 `a2dc05720dec`。

## [0.11.10] - 2026-11-29

面板的同源路由前缀从 `/image-studio` 改成 `/plugins/dsh-image-studio`。这不是功能变更：前缀只是浏览器半调宿主半的内部地址，两者一起改就完事。改的理由是这条前缀在 DSH 里是个明显的异类 —— 插件静态资源由 `dsh-client-modules` 统一挂在 `/plugins/<插件名>/` 下，面板把自己的 API 也放到同一棵子树里，看网络面板时一眼就知道每个请求属于哪个插件，也不会和将来某个同样叫 `/image-studio` 的插件撞车。

在同一台机器上跑真实的 DSH 0.2.0-rc.2 验证过：新前缀的 `/status`、`/gallery`、`/config` 都返回 200，未知子路径仍是 404，旧前缀 `/image-studio/status` 返回 404（说明只是换了地址，没有留下两套）。`/comfy/workflows` 返回 502 是预期的 —— 这台机器上没起 ComfyUI，502 正是「连不上本机 ComfyUI」那条错误。

### 修复

- **面板路由前缀与 DSH 的插件路由惯例不一致**：`src/index.js` 的 `PANEL_ROUTE` 与 `CONVERSATION_ROUTE`、`src/conversation-host.js` 的对话路由、`src/client.js` 与 `src/studio-model.js` 的请求前缀，全部从 `/image-studio` 改为 `/plugins/dsh-image-studio`。两半在同一版里一起改，浏览器半不访问任何写死的旧地址。
- **画廊图片 URL 跟着走**：`imageUrl()` 生成的同源地址、宿主半回给面板的三处 `/image?name=` 链接，也换成新前缀。图片本身按裸文件名回传的限制不变，穿越名仍是一律 400。
- **旧前缀不再注册**：宿主半只注册新前缀，`/image-studio/*` 现在落到 404，不会出现「新旧两套都能用」的中间态。

### 变更

- 测试里的路由字面量同步更新（`test-bridge-route.mjs` 22 处、`test-tool.mjs` 2 处、`test-studio-model.mjs` 3 处），断言内容不变。`test-package.mjs` 18 → **19 项**：新增「两半对面板前缀的说法一致」，直接比对 `src/index.js`、`src/studio-model.js`、`src/client.js` 里的三个字面量与构建产物，因为浏览器半打进独立 bundle、没法 import 宿主半的常量，这条漂移在运行时只表现为全站 404。测试合计 238 → **239 项**（`test-comfy.mjs` 仍 25 项）。
- 文档同步：两份 README 的路由小节与「同源路由」表述、`ACCEPTANCE.md` 的链路图与路由表、`INSTALL.md`、`SECURITY.md`、`cordis.patch.yml` 的注释、`.github/ISSUE_TEMPLATE/bug_report.md` 里的举例，一律改用新前缀。
- 顺带确认了一件事：`test-package.mjs` 只从 `package.json` 读版本号，所以升版只需改这一个文件加 `CHANGELOG.md`，其余文档由测试反查是否写错。

## [0.11.9] - 2026-10-23

0.11.8 的发布流水线在 GitHub Actions 上红了。红的原因不是那三个修复有问题，而是工作流列表的排序依赖 `localeCompare`：它按 ICU 的默认 locale 比较，本机（中文 Windows）把 `测试_API` 排在 `anime style SDXL` 前面，CI 那台英文 Linux runner 反过来排。同一份输入在两种平台上会得到两种顺序，那条断言只可能在其中一边通过。排序改成与平台无关的比较器，顺序在哪儿都一样。

准备发版时反复跑测试，又撞见一条与排序无关的偶发失败：大约每 20 次红一次，报「无法连接 ComfyUI」。查下去是测试桩自己绑到了 `fetch` 拒绝的端口，跟产品代码没关系，一并修掉。

### 修复

- **工作流列表的排序依赖运行平台**：`src/comfy.js` 的 `listWorkflows()` 原来用 `name.localeCompare(name)`，顺序随宿主默认 locale 变化 —— 中文环境把 CJK 名排前面，英文环境把 ASCII 名排前面，`v0.11.8` 的 CI 因此红在「同名工作流加子目录前缀」这条用例上。现在改为按 Unicode 码位比较并折叠大小写，连续数字按数值比较（`AN2` 排在 `AN10` 之前），顺序处处一致；重名排序时再用 `path` 兜底，避免同名项的相对次序随输入顺序漂移。
- **那条用例顺带拆开了两件事**：「同名加前缀」测的是标签，改成断言集合；顺序由新增用例单独钉住。以后调整排序不会再被误判成标签回归。
- **测试桩会随机绑到 `fetch` 拒绝的端口**：`test-auth.mjs`、`test-comfy.mjs`、`test-host.mjs`、`test-image-api.mjs` 都用 `listen(0)` 取随机端口，而 Fetch 规范硬性拒绝一批端口（6000、6665–6669 等），本机临时端口段 1024–15000 里正好有 19 个。桩绑上去能监听，但 `fetch` 一个字节都发不出去就报 `bad port`，产品文案又把它翻译成「无法连接 ComfyUI」——于是测试随机变红，报错还指着错误的方向。四个文件现在共用 `listenOnFetchablePort()`，取到被拒端口就换一个。
  实测该端口段内被拒的 19 个端口与清单逐项吻合（无遗漏、无多余）；修复后 `test-comfy.mjs` 连跑 120 轮、其余三个各 60 轮，零失败，修复前在 21 轮内就能复现一次。

### 变更

- `test-comfy.mjs` 24 → **25 项**：新增「工作流列表在任何机器上都是同一个顺序」，覆盖 ASCII 与 CJK 混排、数字段按值比较、大小写折叠。测试合计 237 → **238 项**。
- 已验证整条排序路径不含任何 locale API：把 `String.prototype.localeCompare` 换成会抛错的实现后，`listWorkflows()` 仍返回同样的顺序。
- 四个测试文件的桩改为只绑 `fetch` 肯连的端口，用例数与断言不变，合计仍是 238 项。
- 两份 README 与 `ACCEPTANCE.md` 的用例统计同步为 238 项（`test-comfy.mjs` 25 项）；版本号三处一致（`package.json`、`CHANGELOG.md`、`INSTALL.md` 的包名）。

## [0.11.8] - 2026-10-23

拿本机真实 `workflows/` 目录（102 个 `.json`）逐项对照面板行为时，暴露了三个「ComfyUI 自己能用、面板却不行」的差异：笔记文件被当成工作流、同名文件在下拉框里认不出来、带 UTF-8 BOM 的 JSON 直接解析失败。前两个是列表层，第三个是读取层，都修了。

### 修复

- **笔记被当成工作流列出**：`workflows/` 里除了工作流还堆着运行产物，本机就有 `运行记录.json`、`安装检查记录.json`、`验证记录.json`、`待修复数据包位置.json`。它们在列表里可选，选中后必然在运行阶段失败。现在按**文件名的结尾**判定并滤掉（中文 `记录` / `日志` / `位置` / `说明` / `清单` / `索引` / `校验` / `备注`，英文 `notes` / `record(s)` / `log(s)` / `readme` / `manifest` / `index`）。只匹配结尾、不匹配子串，所以 `C01_手部检查_裁切与蒙版.json` 这种含「检查」的真工作流不会被误滤；英文还要求是**末位整词**，否则 `endsWith('log')` 会把 `dialog`、`catalog` 一并吞掉。本机 102 个 `.json` 现在过滤后是 **31** 个（0.11.4 那次统计的 36 个仍含这些笔记）。
- **同名工作流在下拉框里无法区分**：多个实验子目录各存一份 `测试_API.json`，选项文字完全相同，用户看不出自己在选哪一个。现在只有**重名**的会加上所在子目录作为前缀（`本机实测/测试_API`），唯一名字保持原样；`path` 字段不动，运行仍指向确切文件。
- **带 UTF-8 BOM 的 JSON 读不出来**：本机实测两个文件的头三个字节是 `EF BB BF`（`D01c_Klein_参考结构局部修复.json`、`D01c_已有候选_保护与贴回.json`），`JSON.parse` 直接失败并报「工作流文件不是有效的 JSON 对象」——而 ComfyUI 自己的前端能正常打开它们（浏览器取文本时会忽略 BOM）。现在解析前丢掉开头的 U+FEFF 再试一次；BOM 出现在其它位置仍然按语法错误处理。

### 变更

- `test-comfy.mjs` 21 → **24 项**：新增「笔记文件不进选项」「同名加子目录前缀、`path` 不变」「带 BOM 的工作流仍能读」。测试合计 234 → **237 项**。
- 真机核对方式与结论写进 `ACCEPTANCE.md`（D1 改为 102 → 31），README 的用例统计与真机数字同步为 0.11.8 / 237 项 / 31 个；版本号三处一致（`package.json`、`CHANGELOG.md`、`INSTALL.md` 的包名）。

## [0.11.7] - 2026-10-22

把验收记录留在仓库里的同时，也让它跟着包走：新增 `ACCEPTANCE.md`（架构总览、14 条路由、A–G 七组验收项、真机证据、已知限制、复现命令），并纳入 `files` 白名单与部署清单，发布集合从 35 个文件变成 36 个。

### 修复

- **文档里有一段不存在的功能**：`ACCEPTANCE.md` 初稿把一条已回退的「Agent 生图通道」写成了「未发布改动」，还据此声称路由 16 条、多一个 `test-agent-channel.mjs`、发布集合会变成 36 个。实际 `STUDIO_MODES` 只有 `generate` / `edit` / `comfy`，路由 14 条，包里没有那个测试文件。现已改为记录「该改动已回退」，并补齐核对方式。

### 变更

- `package.json` 的 `files`、`deploy-local.ps1` 的 35 项清单（及那句件数断言）、`test-package.mjs` 的 `DOCUMENTS` 三处同步加入 `ACCEPTANCE.md`。
- 中英文 README 的导航栏与末尾链接加上验收文档入口，产物名与件数同步为 0.11.7 / 36 个文件；`INSTALL.md` 的离线包名同步。
- 测试无新增用例：仍 10 个脚本 234 项。

## [0.11.6] - 2026-10-18

0.11.5 之后剩下的一个路径问题：工作流放在 `workflows/` 的子目录里时，对话工具仍然报 404。

### 修复

- **子目录里的工作流读不到（404）**：0.11.5 只给「不含斜杠」的名字补 `workflows/` 前缀，于是 `Anima_独立测试/AN01_…json` 这种带子目录的写法被原样去请求 `/userdata/Anima_独立测试/…`，而 ComfyUI 只认 `/userdata/workflows/Anima_独立测试/…`（且整段 `%2F` 编码）。现在只要路径不是以 `workflows/` 开头就补前缀，原样路径只在 `workflows/` 未命中时作为回落。

### 变更

- `test-comfy.mjs` 20 → **21 项**：新增「不带 `workflows/` 前缀的子目录路径也只请求补全后的完整编码路径」。测试合计 233 → **234 项**。
## [0.11.5] - 2026-10-18

对话里第一次真正出图之后暴露了三个问题：裸文件名读不到工作流、面板选的工作流从不落盘、提示词被写进多段式工作流的收尾段（所以画面不变）。三个都修了，并用同一张 46 节点的工作流在真机上验过「提示词生效」。

### 修复

- **裸文件名读不到工作流（404）**：ComfyUI 把工作流放在 `workflows/` 下，而调用方通常只写文件名（`anime style SDXL.json`）。`readWorkflow` 现在对不含斜杠的名字先试 `workflows/x.json`，再按原样试一次；带路径的写法照旧。
- **面板选中的工作流从不落盘**：`workflow` 过去只在界面状态里，只有点「保存配置」才写 `config.json`，于是对话工具不传 `workflow` 时永远报「请先在「生成方式」中选择一个 ComfyUI 工作流」。现在在下拉里挑中（或手填框失焦）就 `POST /config/save` 只保存这一个字段，工具的默认值与面板选择不再脱节。
- **提示词被写进多段式工作流的收尾段**：`applyPrompt` 原来只认「采样器的 positive 直接指向文本编码节点」，而真实工作流把 conditioning 先过 `ControlNetApplyAdvanced` 之类的节点，于是它跳过了真正出图的那一段（`denoise: 1`），把提示词写进了 `denoise: 0.14` 的 inpaint 收尾段 —— 图能出来，但和提示词无关。现在先沿 `latent_image` 找出「从空 latent 起步」的采样段，取其中 `denoise` 最大的作为基准段；再顺着 conditioning 接线（`positive`/`negative`/`conditioning` 输入）走到该段的文本编码节点。`positive` 与 `negative` 各走各的一侧，`ControlNetApplyAdvanced` 同时有两个槽也不会把负向词写进正向。

### 变更

- `applyPrompt` 的返回值多了 `positiveIds` / `negativeIds`（实际写入的节点集合），`strategy` 现在是 `sampler` 或 `fallback`；旧的 `positiveId` / `negativeId` 字段保留。
- `src/comfy.js` 新增 `collectTextEncoders`、`startsFromEmptyLatent`、`baseSamplerId`、`readUserDataFile`；删掉旧的 `resolveConditioning` 与未使用的 `CONDITIONING_KEYS`。
- 面板里挑选工作流即保存，README 的 ComfyUI 链路步骤同步改写（选了就会写盘、`workflow` 可只写文件名、基准段与 Detailer 段的区别）。
- `test-comfy.mjs` 12 → **20 项**：裸文件名先查 `workflows/`、裸名在别处也能解析、多段式工作流的提示词落点（基准段而非收尾段、Detailer 段不被改写、正负不串侧、两个空 latent 段取 denoise 大者、无采样器时按序回落、每个 seed 都重掷）。测试合计 225 → **233 项**。

## [0.11.4] - 2026-10-18

`comfyui_generate` 现在真的会出现在对话里：安装型插件过去取不到 `defineTool`，注册函数直接返回，工具在任何会话里都不存在。这一版改成交出宿主本身就能接受的原始定义。

### 修复

- **对话工具注册不上**：插件此前只能通过 VM 沙盒全局 `harness.defineTool` 或 `import('@deepseek-ai/dsh-tools')` 拿到 `defineTool`。安装型插件两条都拿不到 —— `~/.dsh/plugins/` 下面解析不到 `@deepseek-ai/*`，沙盒全局也只有动态包才有 —— 于是 `registerTool()` 一开头就 return，`comfyui_generate` 静默消失。现在：宿主给 `defineTool` 就用它的简写规格，没有就交原始定义 `{ name, description, parameters, output: { schema, render }, timeoutMs, execute }`，`parameters` 与 `output.schema` 都是标准 JSON Schema（`required` 数组、`enum`、`items` 原样保留）。
- **原始定义没有参数校验**：`tools.register()` 只校验 `output` 声明，所以在 `execute` 里自己拒绝空 `prompt`（文案与面板一致：`缺少提示词：prompt 不能为空。`），不会拿着空提示词去敲 ComfyUI。

### 变更

- `src/tool.js` 新增 `makeComfyTool()`（原始定义，安装型插件用）与 `makeComfyToolSpec()`（`defineTool` 简写），两者共用同一份执行与 render 行为；新增导出 `TOOL_PARAMETER_SPEC`、`TOOL_PARAMETERS_JSON_SCHEMA`、`OUTPUT_JSON_SCHEMA`。
- `test-tool.mjs` 18 → **23 项**：JSON Schema 编译（`required` 数组、`enum`、`items`、无残留 `required: true`）、空提示词拒绝、两份定义不共享可变 schema、原始定义与简写行为一致。测试合计 220 → **225 项**。

## [0.11.3] - 2026-10-18

真机联调一轮：接上本机真实的 ComfyUI 后暴露了四个协议细节，全部修掉，现在从生成界面选工作流、跑、看图整条链路实测通过。

### 修复

- **子目录里的工作流读不出来（404）**：真实 ComfyUI 的 user-data 路由在 `workflows/` 下只认**整条路径一次编码**（斜杠也编码成 `%2F`），按段编码一律 404；而 `/v2/userdata?path=` 对文件返回 `Requested path is not a directory`。改为先用整条路径编码读取，仅在 404 时回退旧的分段写法。
- **KSampler 的采样器和降噪权重错位**：`widgets_values` 是按位置存的，UI 在 seed 之后还多存一个 `control_after_generate`（"randomize" / "fixed"）控制框，它不是节点输入。症状是采样器读成序号、`denoise` 读到 `karras`。现在按 `control_after_generate` 声明插入占位并在转换时跳过，同时按值的类型做一次跳步（Impact 的 `DetailerForEach` 有 seed 却不声明这个控制框）。
- **自定义 socket 被当成控件**：原来用「已知连线类型」黑名单判断，`BBOX_DETECTOR` 这类第三方类型不在名单里，于是 `BboxDetectorSEGS` 把 `bbox_detector` 当控件，后面的 `threshold` / `dilation` 整体串位。改为「已知控件类型」白名单（`INT` / `FLOAT` / `STRING` / `BOOLEAN` / `COMBO`），未知类型一律视为连线。
- **排队编号**：真实 ComfyUI 不再接受调用方自带 `prompt_id`（要求规范小写 UUID），现在只发 `{ prompt, client_id }`，取服务端返回的 `prompt_id` 去轮询；没返回编号时直接报错而不是空转。
- **任务被拒时只显示 `[object Object]`**：新增 `promptRejection`，把 `error.message` / `error.details` 与 `node_errors` 里最多三个问题节点的说明拼成一行中文提示。

### 变更

- 工作流下拉不再把 `metadata.json`（运行记录）与 `<名字>.before-*`（脚本备份）当成工作流：本机 102 个 `.json` 里 47 个备份 + 19 个记录，过滤后正好 36 个可用工作流。
- 新增 `test-comfy.mjs`（12 项）：路径编码与 404 回退、seed 后控制框（含未声明）的对齐、自定义 socket、服务端排队编号、拒绝文案、列表过滤。测试合计 208 → **220 项**。
- `test-host.mjs` 的 ComfyUI stub 改为自己生成排队编号（与真实服务端一致）。
## [0.11.2] - 2026-10-18

「ComfyUI 工作流」这一屏不再依赖「模型配置」：地址与工作流就放在提示词上方，填地址、读列表、选工作流，直接运行。

### 新增

- **生成界面的「ComfyUI 地址」与「工作流」两栏**：切到 `comfy` 后出现在「生成方式」下方。地址留空则用面板保存的值，再缺省回落到 `http://127.0.0.1:8188`；点「读取工作流」按当前地址拉取列表，选中的工作流随本次提交一起发出，**不必先去「模型配置」保存**。改地址后列表失效并退回手填框，避免把另一台机器的工作流名发过去。
- `GET /comfy/workflows` 支持可选的 `?baseUrl=`，把该次读取指向临时地址；非法 http(s) 地址以 400 拒绝（用户可改），连不上仍以 502 回传原因。

### 变更

- `comfyPayload` 在地址非空时把 `baseUrl` 一起提交；地址为空则**不带这个键**，让宿主回落到已保存配置（而不是直接回落到默认地址）。
- 工作流目录记住它读自哪个地址（状态层新增 `workflowsFor`），生成界面只显示与当前地址匹配的列表。
- 文档：README 中英文同步说明生成界面的这两栏、`/comfy/workflows` 的 `?baseUrl=`、以及测试项数 202 → **208** 项（`test-client.mjs` 46、`test-host.mjs` 44）。
## [0.11.1] - 2026-10-15

只动仓库与文档，插件代码一行没改：把云端首页和「别人怎么参与」补齐。随包发布的文档集也跟着变了，所以按 patch 升版本。

### 新增

- **`README.en.md`**：中文 README 的英文镜像；两份 README 互相链接，`test-package.mjs` 会检查这一点，也会检查它写对了当前 tarball 名。
- **GitHub Actions CI**（`.github/workflows/test.yml`）：`ubuntu-latest` + Node 22 上跑 `node build.mjs --check` → `npm test`，再 `npm pack`、把 tarball 解到新目录**重跑一遍 `npm test`**——用别人真正拿到的那个包自证自足。
- **`CONTRIBUTING.md`**：环境、常用命令、源码/产物约定（`lib/` 不可手改、`build.mjs` 的声明限制）、测试入口、密钥纪律、提 PR 清单。
- **`SECURITY.md`**：私密报告通道、会被受理的问题类型（密钥外泄、路径穿越、跨站写、越权读、上游地址被劫持）、明确**不算**漏洞的设计边界、密钥存放方式。
- **`.github/` 模板**：问题反馈模板（带环境表与自查清单）、功能建议模板（带影响面勾选）、`config.yml` 联系入口、PR 模板清单。
- README 顶部加徽章（CI / release / license / node / 零运行时依赖）与中英切换导航；正文新增「界面」与「常见问题」两节。

### 变更

- README 的安装段改写为可照做的三步（拿包 → 装并重启 → 配），命令统一写成跨平台的 `npm`（Windows PowerShell 若禁止运行 `npm.ps1`，改用 `npm.cmd`，`INSTALL.md` 里已注明）。
- README 末尾新增「贡献与安全」「许可证」两节，指向 `CONTRIBUTING.md`、`SECURITY.md` 与 `LICENSE`。
- `package.json`：`files` 追加 `README.en.md`，版本升到 `0.11.1`。
- `test-package.mjs` 新增两项断言（中英文 README 互链、CI 覆盖构建检查与整套测试），并把 `CONTRIBUTING.md` / `SECURITY.md` / `.github/` 纳入「不得进 tarball」的清单。测试合计 200 → **202 项**。

## [0.11.0] - 2026-10-15

面向「别人也能直接部署」的一次整理：补上安装文档与打包自检，去掉所有作者本机专属的路径，并让面板数据跟着 `DSH_HOME` 走。

### 新增

- **`INSTALL.md`**：前置条件、三条安装路线（桌面版图形界面 / `dsh plugin` 命令行 / 离线 tarball 与源码）、安装后的必要配置、环境变量、卸载与升级、排错表。
- **`test-package.mjs`**：打包前自检——`files` 白名单是否覆盖 `exports` 与构建产物的每一项、`dsh.bundle.patch` 是否存在、`CHANGELOG` 顶部版本与 `package.json` 是否一致、随包发布出去的文件里是否残留作者本机绝对路径。
- **`PUBLISH.md`**（维护者用，不随包发布）：云端 Git 仓库的仓库名、About 文案（中英）、Topics、推送与打标步骤、发布检查表。
- 「模型配置」新增 **Agent 地址（可选）** 输入框。此前 `agentBaseUrl` 虽然能被宿主读取与保存，面板却没有任何入口。

### 变更

- 面板数据目录改为跟随 `DSH_HOME`：`<DSH_HOME>/cache/dsh-image-studio/`（默认仍是 `~/.dsh/cache/dsh-image-studio/`）。`DSH_IMAGE_STUDIO_DATA_DIR` 依旧优先。
- 项目 Agent 地址：去掉结尾的全部斜杠，并在保存时校验（必须是 http(s)，且不能带用户名/密码）。默认值与外层不一致时以配置为准。
- 项目 Agent 的密钥**只从环境变量** `DSH_IMAGE_STUDIO_AGENT_API_KEY` 读取（trim 后非空才使用）。此前还会回落到 `config.json` 里的 `agentApiKey`，而浏览器根本写不进那个字段，属隐藏的不一致。
- `package.json`：补 `author`、`repository`、`homepage`、`bugs`（指向 `https://github.com/zjxj-NaCl/dsh-image-studio`）；`engines.node` 保持 `>=22.19.0`（插件跑在 DSH 宿主进程里，这个下限只约束本仓库的构建与测试）；`files` 追加 `src`、`build.mjs`、`INSTALL.md`、`CHANGELOG.md`、`test-*.mjs`，让下载到的包可以自己重建与自测；`npm test` 追加 `test-package.mjs`。
- `deploy-local.ps1` 改为从 `$env:USERPROFILE` 推导安装目录（原文件把作者本机用户名与完整路径写进了两处），并在文件头注明这是维护者自用的脚本，普通用户请按 `INSTALL.md` 安装。
- README：顶部新增「安装」段指向 `INSTALL.md`；「模型接入」表补 Agent 地址与环境变量说明；「本轮验证」改写为可复现的测试与验证说明；真实 Cordis 注入测试不再写死本机绝对路径。
- README 首页重写为「一句话定位 → 能做什么 → 安装入口」，`README.md` / `INSTALL.md` 里的仓库地址换成真实地址。

### 移除

- 配置里不再出现 `agentApiKey` 字段（老配置文件里的这个键会被忽略；`/config` 也不会回传它）。

## [0.10.1] - 2026-10-15

独立仓库的起点，同时是可直接打包的基线。

- 「图像服务」与「模型」并排一行；打开面板与切换图像服务时各**自动读取一次**模型目录，读到即变成下拉（含「（未选择）」空项；不在列表里的配置值以「（当前配置，不在列表中）」保留），读不到就保留手填输入框。自动读取是静默的，带提示的失败只出现在手动点「读取模型」时。
- 打包与挂载所需的元数据齐全：`cordis.patch.yml` 里的 `insert` 声明、`dsh.bundle.patch`、`dsh.client.platform`、`files` 白名单、`main` / `exports`。
- 测试覆盖宿主路由、浏览器半、图像 API 适配器、凭据与对话工具（`npm test`，不需要 DSH 环境）。
