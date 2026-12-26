# dsh-approval-popup

> **反馈与维护节奏**
>
> 仓库反馈入口：[GitHub Issues](https://github.com/BlobfishSteelLiu/dsh-approval-popup/issues)
>
> 因学业繁忙，开发者仅在寒暑假、春秋假、周末与法定节假日查看并回复反馈，平时不保证响应时间，也不保证版本发布节奏。涉及安全问题的反馈（例如高危操作被误判为常规、审批可被绕过）会优先处理，请在标题标注 [安全]。
>
> Feedback: [GitHub Issues](https://github.com/BlobfishSteelLiu/dsh-approval-popup/issues). Due to school, the developer reviews and replies to feedback only during winter/summer/spring/autumn breaks, weekends, and public holidays. Response times on ordinary days and release cadence are not guaranteed. Security-related reports (for example, a high-risk operation classified as normal, or an approval bypass) are prioritized; please prefix the title with [Security].

DeepSeek Harness 的审批与状态悬浮窗插件，**仅支持 Windows**。核心功能一眼看完：

- **高危检测**：所有 shell 命令语言（pwsh / bash / sh / cmd 等）先翻译成 PowerShell，再由真实 PowerShell AST 做三态判定：`high` / `safe` / `unknown`。**`unknown` 一律按高危处理**（含解析失败、未知命令、`python -c` 等其他语言、嵌套解释器、未知方法调用、输出重定向），不随分类开关降级；**挂起或终止进程判高危**。8 类开关（删除、注册表、系统文件、权限、磁盘、动态执行、数据外发、进程）＋可选 Agent 复核（只升不降）。
- **应用内弹窗**：全局层，任何对话的审批都会显示在 DSH 页面中央，带**会话标题**、工作区、发起工具、申请说明。
- **应用外提醒**：应用不可见时按设置选择「关闭 / 系统通知 / 顶级窗口」。默认「系统通知」在屏幕右下角滑入、不抢操作、自动消失，点击只会切回 DSH，不直接审批；右上角 × 可提前关闭。「顶级窗口」才会弹出可审批的原生 WinForms 窗口。应用在前台时只显示应用内弹窗。
- **拒绝理由**：应用内弹窗与原生窗口、预览里都能直接填写；随拒绝作为用户插话发给 Agent。
- **自动审批**（默认关闭）：只自动放行 AST 证明为 `safe` 的命令（只读白名单、无未知成员调用、无输出重定向）；**所有不确定一律转人工**。可按「只读文件命令 / Git 只读子命令 / 导航与输出」分别开启。
- **应用外提问提醒**：Agent 调用 `ask_user_question` 时，应用不可见会弹出问号气泡；点击切回 DSH 回答，不会代替你回答，可在设置中关闭。
- **操作应用审批（DSH 自动电脑操作）**：模型申请访问应用（`cua-app-access`）或申请系统键鼠（`cua-system-input`）时，宿主接管 DSH 的审批问题，走和提权审批一样的弹窗流程。提醒仍按**高危语义**（折叠悬浮窗闪红色），但弹窗样式与提示音在「权限审批」页内的独立「**操作应用审批**」模块里单独配置；弹窗**不显示原始命令**，可以填写拒绝理由，也可按设置「记住对此应用的选择」（始终允许 / 始终拒绝）。
- **Agent 状态悬浮窗**：置顶、不抢焦点、不进入任务栏和托盘；白底黑字、左侧主题色条，显示会话名、模型、Agent 状态、余额/峰谷、轮数和 token。多会话可展开，空闲会话自动隐藏；支持拖动、四角等比缩放、位置记忆与**贴边隐藏圆**（三条旋转光带）。**有提问、提权或操作应用请求时折叠圆按主题色闪烁，高危与操作应用请求闪红**；右键菜单可关闭、返回、打开设置和四个预览。
- **深浅色模式与主题色**：审批弹窗支持浅色、深色和跟随 DSH；常规请求 4 色主题；操作应用审批有独立强调色与深浅色。
- **提示音**：常规批准、高危批准、提问、操作应用各有独立开关、五种预设、0–100% 音量与试听。
- **余额与峰谷**：悬浮窗显示缓存/实时余额和高峰/低谷；余额每 15 秒重试、成功后每 60 秒刷新，峰谷按 DSH 当前定价窗口与法定节假日计算，也可在设置中手动强制高峰/低谷。

两边回答的是**同一个**待审批请求：先答者生效，另一边在下次轮询时自动关闭，不会重复审批。

## 截图

| 应用内常规 | 应用内高危 |
| --- | --- |
| ![应用内常规](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/01-normal-in-app.webp) | ![应用内高危](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/02-high-risk-in-app.webp) |

| 系统级常规 | 系统级高危 |
| --- | --- |
| ![系统级常规](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/03-normal-native.webp) | ![系统级高危](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/04-high-risk-native.webp) |

| 系统通知常规 | 系统通知高危 |
| --- | --- |
| ![系统通知常规](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/05-notification.webp) | ![系统通知高危](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/06-notification-high-risk.webp) |

**提问提醒**

![需要你的回答](https://raw.githubusercontent.com/BlobfishSteelLiu/dsh-approval-popup/main/assets/screenshots/07-question-notification.webp)

## 高危请求

删除文件、修改系统文件、注册表等高风险操作会进入**高危模式**：

- 系统弹窗：圆角浅红背景 + 顶部红色强调条，带「高危请求」徽标；
- 应用内弹窗：保留普通弹窗样式，去掉红边框，背景改为**半透明鲜红色**（`rgba(230,0,18,.82)`），带「高危请求」徽标；
- **常规请求支持键盘**：应用内和系统弹窗都可用 ←/→ 在「拒绝 / 允许一次」之间切换，Enter 按下当前选中按钮；
- **高危请求禁用键盘决定**：系统弹窗吞掉 Enter/Space/←/→，Allow 按钮退出 Tab 顺序；应用内弹窗在捕获阶段吞掉 Enter/Space/←/→，因此不会再误触聚焦的「拒绝」；Allow 按钮也不能 Tab 聚焦；
- 只能**用鼠标明确点击**「允许一次」才会批准；拒绝也建议用鼠标点击按钮；
- 应用内申请说明区：**常规请求为深色底 + 白色文字**；**高危请求为浅色底 + 黑色文字**。
- **拒绝理由两边都能填**：应用内弹窗直接显示「拒绝理由（可选）」输入框（所有类型，包括操作应用；预览里也同样显示、可输入，只是不提交）；系统原生窗口点「填写拒绝理由」后窗口向下展开一行输入区（默认收起，保持紧凑），理由随拒绝一起提交，作为用户插话发给 Agent。
- **原始命令两边都能看**：应用内弹窗有「原始命令」折叠区；系统原生窗口有「查看原始命令」入口，展开后显示等宽字体的只读源码。
- **预览放在各自样式旁边**：常规、高危、提问三种预览分别位于「权限审批」页对应的样式设置里，「预览操作应用审批」位于同一页「操作应用审批」模块的样式设置里；预览按「应用外提醒」的实际选择一并弹出系统通知或原生窗口，并使用对应样式；应用内预览同样带「填写拒绝理由」入口（只预览不提交），不产生任何审批结果。
- **会话标题实时跟随**：审批请求可能早于会话标题生成，弹窗的「对话」一开始只能显示会话 ID；标题一生成，所有待处理弹窗会自动改用真实标题，操作应用审批同样如此。
- **悬浮窗右键菜单**：关闭悬浮窗 ┊ **返回** / 返回并打开审批设置 ┊ 四个预览；鼠标停在展开按钮上会恢复普通箭头并提亮按钮，移开回到移动十字。
- **悬浮窗记得上次位置**：拖动或缩放结束后保存，下次启动回到同一位置（多显示器按保存时所在屏幕收敛）。
- **贴边隐藏**：右键菜单可把悬浮窗收成贴边圆（直径 = 卡片高度一半，贴边矩形用主题色淡底、圆心是完整鲸鱼图标）；Agent 工作时圆环换成三条等距旋转光带，空闲时恢复素色圆环；左键点圆展开回原位，隐藏状态重启后保留。
- **折叠圆告警闪烁**：有提问、提权请求或操作应用请求时，贴边圆以**主题色**脉冲闪烁（光晕、圆环与三条光带随呼吸变亮变暗）；高危提权与所有操作应用请求改为**警示红**闪烁；请求结束即恢复。
- **预览同一时间只开一个**：已有预览或真实审批在显示时，再点预览会提示「已有审批或预览在显示」；应用内预览关闭会同时收起应用外窗口/气泡，关掉应用外窗口或气泡则应用内预览一起消失。

高危判定**以实际工具调用参数为准**：宿主按审批请求的 `callId` 回溯会话里的 `tool/call` 事件，读取真实 `command` / `path` 等参数。

所有 shell 命令语言最终都交给**同一个 PowerShell AST 分析器**：

- `pwsh` / `powershell` 直接解析；
- `bash` / `sh` / `zsh` / `dash` / `ksh` / `fish` 与 `cmd` 先**翻译成等价的 PowerShell**（`rm -rf` → `Remove-Item -Recurse -Force`、`rd /s /q` → `Remove-Item …`、`kill -STOP` → `Suspend-Process`、保留 `git push` / `robocopy /MIR` / `curl -d` 等语义），并展开 `$(...)`、反引号、`bash -c`、`cmd /c`、`eval`、`xargs` 里的嵌套命令递归分析。
- 解析所有 `CommandAst` 与 `.NET` 成员调用：破坏性 cmdlet（删除 / 格式化 / 注册表 / 权限 / 磁盘）、受保护路径修改、`[System.IO.File]::Delete(...)` / `Registry ... SetValue(...)` / `NtSuspendProcess(...)`、`Invoke-Expression` / `Invoke-Command`、数据外发（上传、`git push`、`gh release` 等）、**进程挂起与终止**（`Suspend-Process`、`pssuspend`、`kill -STOP` / `SIGSTOP`、`Stop-Process` 等）。
- **三态判定**：`high` 命中已知危险；`safe` 仅当脚本里每一条命令都在只读白名单内、没有未知成员调用、也没有输出文件重定向；其他一律 `unknown`。宿主把 `unknown`（解析失败、未归类命令、`python -c` 等其他语言代码、嵌套解释器、未知方法调用…）**一律按高危处理**，且不随分类开关降级；分析器超时 / 缺失 / 异常同样是 `unknown`。
- **自动批准只认 `safe`**：`unknown`、高危、非 shell 工具一律转人工；`analysisMode` 不是「仅 AST」时也不会自动批准。

语义分析仍不能覆盖运行时拼接、编码混淆或脚本内部再删除的情况——这些落进 `unknown`，按高危处理。

每次判定会追加一行精简日志到 `$DSH_HOME/dsh-approval-popup/approvals.log`：

```json
{"ts":"...","sessionId":"...","callId":"...","tool":"bash","level":"high-risk"}
```

只记录会话、工具调用和常规/高危结果，不记录命令内容或申请说明。

## 设置

在 **设置 → 权限审批** 中：

- **启用高危识别**：总开关；关闭后不再分析命令，所有请求都按常规弹窗处理。下方识别类型通过缩进和左侧竖线明确从属于该开关，关闭时整体置灰。关闭总开关会先弹出二次确认，确认后才保存。
- **应用外申请推送**：三选一，默认「系统通知」：
  - 关闭：不显示任何应用外提示；
  - 系统通知：右下角滑入、置顶但不抢焦点，点击切回 DSH，自动消失，右上角 × 可提前关闭；
  - 顶级窗口：弹出可直接审批的原生窗口。
- **应用外提问提醒**：默认开启；Agent 提问时只用问号气泡提醒，不会弹出顶级窗口，也不会代替回答。关闭方式与审批提醒一致，直接取消勾选。
- **操作应用审批**（「权限审批」页内的独立模块）：可接管 DSH 自动电脑操作发出的审批问题；有自己的弹窗样式（强调色、深浅色）和提示音（开关、五种音色、音量、试听），不与权限提升审批共用；可单独开关「记住对此应用的选择」；带「预览操作应用审批」按钮。关闭接管后交回 DSH 原生审批卡片。
- 八类可按需开关：
  - 删除文件；
  - 注册表修改；
  - 系统文件；
  - 权限与 ACL；
  - 磁盘 / 启动 / 服务；
  - 动态执行（`Invoke-Expression` / `iex` 等无法静态分析的命令）；
  - 数据外发（上传、`git push`、远程连接等）；
  - 进程挂起与终止（`Suspend-Process`、`pssuspend`、`kill -STOP`、`Stop-Process` 等）。
- **常规请求颜色**：深海蓝、晴空蓝、翡翠绿、琥珀黄；应用内和系统弹窗同步使用。
- **高危请求颜色**：固定警示红；设置中保留红色选色框并标注“默认”，但不可修改。
- 设置保存到 `$DSH_HOME/dsh-approval-popup/settings.json`，每次审批时读取，**修改后立即生效**，无需重启。
- 关闭某一类后，AST 分析中该类命中会被过滤；其他类别仍按各自开关判定。
- 总开关关闭时不会启动 PowerShell AST 分析，审批延迟更低。

## 架构

```
approval/request
      │
      ▼
宿主插件（唯一 owner）── 原生 Windows 对话框
      │  /dsh-approval-popup/poll
      │  /dsh-approval-popup/answer
      ▼
浏览器全局层（shell.overlay）── 应用内 Modal
```

- 宿主拦截 `approval/request`，保存待审批项，不再转发给内置审批面板。
- 浏览器每 700ms 轮询 `/poll`，上报页面是否可见/聚焦。
- 宿主判断：页面不可见/软件最小化 → 打开系统弹窗；应用在前台时只保留应用内弹窗。
- 会话标题与工作区从 `session_projcache` 的 `rows.title.val` / `identity.cwd` 读取，缺失时才回退到会话 ID / 进程工作目录。
- 系统弹窗结果直接结算待审批项；浏览器下一次轮询拿到空结果后关闭应用内弹窗。
- 应用内弹窗直接 `/answer`；宿主随后关闭系统弹窗。
- 4 秒内没有浏览器轮询（浏览器关闭/未加载）时，宿主自动打开系统弹窗。

## 安全与误触

- 系统窗口没有 `AcceptButton`/`CancelButton`；只有两个按钮的 `Click` 事件能写结果；初始焦点在「拒绝」。
- 应用内弹窗没有关闭 X；遮罩、Esc 都不回答请求；只有「允许一次 / 拒绝」按钮生效；初始焦点在「拒绝」。
- 桥接路由仅接受 loopback 请求（`127.0.0.1` / `::1`），仅接受 POST JSON。
- 宿主会为每次审批启动一次 `powershell.exe` 做 AST 分析（bash / cmd 先翻译成 PowerShell），但**不会执行被审批的命令**；分析超时/失败按 `unknown` → 高危处理，不会降级。
- 操作应用审批：宿主在 `user-questions/request` 水位接管 `intent.kind === 'approval'` 的问题，只有在用户明确点击「本会话允许」时才返回 `intent.approve` 对应的选项标签；拒绝返回 `intent.reject`；勾选「记住」时使用调用方给出的 `remember` 标签。拒绝理由通过用户插话发给模型，不写进答案批次（DSH 会把自定义文本当作拒绝）。
- 设置写入 `$DSH_HOME/dsh-approval-popup/settings.json`；悬浮窗状态写入同目录 `floating.json`。
- 余额查询只在内存中读取 `DEEPSEEK_API_KEY` 并请求官方接口，不写入 settings、floating.json、余额缓存或任何日志；余额缓存只保存金额、币种和时间。
- 审批结果仍由 `dsh-user-approval` 写入会话审计日志。

## 安装

从 npm / 插件市场安装：

```powershell
dsh plugin --profile web add dsh-approval-popup
```

Desktop 用户直接在 **设置 → 插件** 中安装；profile 名不是 `web` 时替换为实际名称。

想提前试测试版，用 `next` 标签（每个 Beta 都会推到 npm 的 `next`，稳定版才进 `latest`）：

```powershell
dsh plugin --profile web add dsh-approval-popup@next
```

`@next` 指向最近的测试版；当前还没有更新的测试版时，它与 `latest` 一致。稳定版请用默认的 `latest`。

仓库内开发安装（npm 发布包不含 `scripts/`）：

```powershell
node .\scripts\install.mjs
```

脚本会创建 profile 的 junction，写入 `dependencies` 和 `dsh.profile.bundles`，并备份原 `package.json`。

安装/更新后必须让宿主重新加载该插件：插件页关闭再启用，或完全重启 DeepSeek Harness；随后刷新 Web 页面。

## 自检

```powershell
node --check .\lib\index.js
node --check .\client\client.js
node .\test\host.test.mjs
node .\test\client.test.mjs
node .\test\app-approval.test.mjs
node .\test\analyzer.test.mjs
powershell.exe -NoProfile -Command "$null = [scriptblock]::Create((Get-Content -Raw .\lib\dialog.ps1))"
powershell.exe -NoProfile -Command "$null = [scriptblock]::Create((Get-Content -Raw .\lib\overlay.ps1))"
```

## 限制

- 系统弹窗仅 Windows。
- 桥接依赖 DSH Web 服务与 loopback 访问；局域网/远程访问时只走应用内弹窗。
- 对话标题/工作区取自宿主会话对象；缺失时回退到会话 ID 与进程工作目录。
- 当前按时间顺序一次处理一个待审批项。
- 悬浮窗仅 Windows；余额需要 `DEEPSEEK_API_KEY` 或 DSH 账号登录，二者都不可用时显示 `--`。
- 操作应用审批依赖 DSH 的 `user-questions/request` 审批意图（`intent.kind === 'approval'`，DSH 0.3 起）；旧版 DSH 没有该类型的问题时此模组不生效。原生系统窗口只提供「允许 / 拒绝」，不支持「记住此选择」；需要记住选择请用应用内弹窗。若 CUA 配置了审批超时，超时仍由 DSH 判定为拒绝。

## 已知边界

- **峰谷规则依赖法定节假日表**：当前规则更新于 **2026-11**，已覆盖 2026、2027。国务院每年发布下一年放假安排并包含调休，插件每次发版都会检查当前年份是否覆盖；未覆盖时会补表并更新此日期，否则会显示错误的峰/谷时段并可能误导成本判断。也可在设置 → 悬浮窗 → 峰谷判断切到「强制高峰 / 强制低谷」手动覆盖。
- **提示音有首次启动延迟**：每次提示音会启动独立的 `powershell.exe`，首次可能延迟几百毫秒；提示音的价值在于和弹窗同时出现，迟半秒会变成“事后响一声”。系统 `SystemSounds` 是零延迟的，但不能自定义音色。
- **“跟随 DSH”不是实时重绘**：它读取 DSH 背景色亮度来决定审批框深浅色；DSH 运行中切换主题时，已经打开的审批框不会立即重绘，下一次打开才生效。
- **悬浮窗状态可能短暂滞后**：并发会话或事件丢失时，悬浮窗可能显示上一次状态，下一次会话事件到达后恢复。
- **Agent 检查不是确定性安全证明**：Agent 结论可能被命令内容影响；只用于把结果升级为高危，不用于降级或单独放行。
- **自动批准范围有限**：只覆盖固定只读白名单，命中写 `approvals.log` 的 `level: auto`；默认关闭，越界、联网、系统路径一律转人工。
- **AI 概括可能与实际命令不符**：大白话说明是补充，原始命令始终保留在折叠区；若两者冲突，以原始命令为准。

### API Key 边界

- **不存储**：`DEEPSEEK_API_KEY` 不写入 `settings.json`、`floating.json`、`balance.json`、审批日志或错误日志；`balance.json` 只保存余额数字、币种和时间。
- **会经过内存、会外发**：key 从 DSH 凭据服务（`DEEPSEEK_API_KEY`）读入内存，只作为 `Authorization: Bearer` 发往 `https://api.deepseek.com/user/balance` 查询余额；不用于其他请求、服务或日志。错误日志对 `sk-...`、`Authorization: Bearer ...` 和 `api_key=...` 做脱敏。
