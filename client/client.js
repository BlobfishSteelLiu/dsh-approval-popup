/**
 * dsh-approval-popup — global in-app layer.
 *
 * The host owns the pending approval. This layer polls the host bridge so the
 * modal appears globally for any conversation. The native Windows dialog is
 * opened by the host when this poll reports a hidden window; whichever surface
 * answers first wins, and the other disappears on the next poll.
 */
window.__ModuleLoader__.load({
	id: "dsh-approval-popup",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		const React = require("react");
		const h = React.createElement;
		const { useEffect, useRef, useState } = React;
		const NS = "approvalPopup";

		const zh = {
			title: "权限提升请求",
			lead: "模型请求以更高权限执行本次操作。批准只对这一次生效。",
			badge: "仅本次生效",
			reason: "申请说明",
			tool: "发起工具",
			conversation: "对话",
			workspace: "工作区",
			allow: "允许一次",
			reject: "拒绝",
			highRisk: "高危请求",
			highRiskHint: "高危请求：请用鼠标点击「允许一次」。",
			hint: "←/→ 选择 · Enter 确认，也可鼠标点击",
			submitting: "处理中…",
			error: "提交失败，请求仍在等待。请重试。",
			fallbackReason: "工具请求越权执行本次操作。",
			"settings.title": "权限审批",
			"settings.desc": "控制哪些提权请求会以高危模式呈现；关闭识别后所有请求都按常规处理。",
			"settings.enabled": "启用高危识别",
			"settings.enabledDesc": "总开关；关闭后不再分析命令，也不显示高危样式。",
			"settings.delete": "删除文件",
			"settings.deleteDesc": "Remove-Item、del、rm、.NET Delete 等。",
			"settings.registry": "注册表修改",
			"settings.registryDesc": "reg add/delete、HKLM/HKCU、Registry SetValue 等。",
			"settings.systemFiles": "系统文件",
			"settings.systemFilesDesc": "System32、Windows、Program Files、ProgramData、hosts 等。",
			"settings.permissions": "权限与 ACL",
			"settings.permissionsDesc": "takeown、icacls、Set-Acl、Set-ExecutionPolicy 等。",
			"settings.disk": "磁盘/启动/服务",
			"settings.diskDesc": "diskpart、format、bcdedit、shutdown、sc delete 等。",
			"settings.dynamic": "动态执行",
			"settings.dynamicDesc": "Invoke-Expression、iex 等无法静态分析的命令。",
			"settings.outbound": "数据外发",
			"settings.outboundDesc": "上传、git push、远程复制/连接等不可收回的操作。",
			"settings.saved": "已保存",
			"settings.saving": "保存中…",
			"settings.error": "保存失败，请重试。",
			"settings.loading": "加载中…",
			"settings.off": "高危识别已关闭",
			"settings.types": "识别类型",
			"settings.colors": "常规请求颜色",
			"settings.highRiskColor": "高危请求颜色",
			"settings.color.deepBlue": "深海蓝",
			"settings.color.skyBlue": "晴空蓝",
			"settings.color.emerald": "翡翠绿",
			"settings.color.amber": "琥珀黄",
			"settings.color.alertRed": "警示红",
			"settings.colorDefault": "默认",
			"settings.colorHint": "高危请求固定使用警示红，不可修改。",
			"settings.outside": "应用外申请推送",
			"settings.outside.off": "关闭",
			"settings.outside.offDesc": "不显示任何应用外提示，回到应用后再处理。",
			"settings.outside.notification": "系统通知",
			"settings.outside.notificationDesc": "右下角滑入通知，点击切回 DSH；不直接审批，会自动消失。",
			"settings.outside.window": "顶级窗口",
			"settings.outside.windowDesc": "弹出可审批的原生窗口。",
			"settings.questionNotify": "应用外提问提醒",
			"settings.questionNotifyDesc": "应用不可见时，用消息气泡提醒 Agent 提问；点击气泡回到 DSH 回答。",
			"settings.section.theme": "深浅色模式",
			"settings.section.highRisk": "高危相关设置",
			"settings.section.color": "主题色",
			"settings.section.approval": "批准提醒样式",
			"settings.section.question": "提问提醒方式",
			"settings.section.floating": "Agent 状态悬浮窗",
			"settings.theme.light": "浅色",
			"settings.theme.dark": "深色",
			"settings.theme.system": "跟随 DSH",
			"settings.theme.lightDesc": "审批弹窗使用白色浅色界面",
			"settings.theme.darkDesc": "审批弹窗使用当前深色界面",
			"settings.theme.systemDesc": "跟随 DSH 当前外观",
			"settings.question.off": "关闭",
			"settings.question.offDesc": "应用不可见时不提醒 Agent 提问",
			"settings.question.bubble": "消息气泡",
			"settings.question.bubbleDesc": "用问号气泡提醒，点击回到 DSH 回答",
			"settings.floating.enabled": "启用悬浮窗",
			"settings.floating.enabledDesc": "置顶显示 Agent 状态，不抢操作，不进入任务栏和托盘",
			"settings.floating.width": "悬浮窗宽度",
			"settings.floating.widthDesc": "高度按比例自动计算；多会话展开时成倍增高",
			"settings.floating.condition": "显示条件",
			"settings.floating.hidden": "仅应用不在顶端时",
			"settings.floating.hiddenDesc": "DSH 在前台时隐藏悬浮窗",
			"settings.floating.always": "一律显示",
			"settings.floating.alwaysDesc": "无论 DSH 是否在前台都显示",
			"settings.floating.period": "峰谷判断",
			"settings.floating.periodAuto": "自动",
			"settings.floating.periodAutoDesc": "按 DSH 定价规则和节假日表",
			"settings.floating.periodPeak": "强制高峰",
			"settings.floating.periodPeakDesc": "手动覆盖为高峰",
			"settings.floating.periodOffpeak": "强制低谷",
			"settings.floating.periodOffpeakDesc": "手动覆盖为低谷",
			"settings.floating.periodRule": "峰谷规则更新于 2026-11",
			"settings.holiday.import": "导入 .dat",
			"settings.holiday.export": "导出",
			"settings.holiday.preview": "导入预览：{records} 条",
			"settings.holiday.apply": "应用此表",
			"settings.holiday.errors": "校验失败",
			"settings.holiday.applied": "已应用",
			"settings.holiday.empty": "尚未导入手动表",
			"settings.holiday.reset": "恢复自动",
			"settings.holiday.title": "手动节假日表",
			"settings.holiday.hint": "维护手动表；.dat 格式见 README",
			"settings.advanced": "高级：判定与放行",
			"settings.autoApprove": "常规自动批准",
			"settings.autoApproveDesc": "仅命中只读白名单、不越工作区、不联网、不触系统路径时自动允许；默认关闭。",
			"settings.autoApproveReadOnly": "允许只读文件命令",
			"settings.autoApproveReadOnlyDesc": "ls、dir、Get-ChildItem、cat、Get-Content（不含 -Recurse）",
			"settings.autoApproveGit": "允许 Git 只读子命令",
			"settings.autoApproveGitDesc": "git status、git log、git diff",
			"settings.autoApproveNavigation": "允许导航与输出",
			"settings.autoApproveNavigationDesc": "pwd、cd、echo",
			"settings.autoApproveTypes": "自动批准类型",
			"settings.analysisMode": "高危检查模式",
			"settings.analysisMode.ast": "仅 AST",
			"settings.analysisMode.agent": "仅 Agent",
			"settings.analysisMode.both": "AST + Agent",
			"settings.analysisMode.astDesc": "确定性、零延迟，默认",
			"settings.analysisMode.agentDesc": "模型复核，可能延迟/误判",
			"settings.analysisMode.bothDesc": "两者取更保守结果",
			"settings.preview": "提醒预览",
			"settings.preview.normal": "预览常规提醒",
			"settings.preview.highRisk": "预览高危提醒",
			"settings.preview.question": "预览提问提醒",
			"settings.preview.desc": "按当前「应用外提醒」和主题设置，各展示一次不会产生审批结果的预览",
			"settings.preview.busy": "已有审批或预览在显示，暂时无法预览",
			"settings.preview.questionOff": "提问提醒已关闭，预览不显示",
			"settings.preview.close": "关闭预览",
			"dialog.addReason": "填写拒绝理由",
			"dialog.hideReason": "收起拒绝理由",
			"dialog.reasonPlaceholder": "可选，告诉 Agent 为什么拒绝",
			"dialog.command": "原始命令",
			"dialog.agentReason": "Agent 复核意见",
			"settings.sound.normal": "常规批准提示音",
			"settings.sound.highRisk": "高危批准提示音",
			"settings.sound.question": "提问提示音",
			"settings.sound.normalDesc": "出现常规审批时播放",
			"settings.sound.highRiskDesc": "出现高危审批时播放",
			"settings.sound.questionDesc": "出现 Agent 提问时播放",
			"settings.sound.preview": "试听",
			"settings.sound.previewing": "试听中…",
			"settings.sound.volume": "音量",
			"settings.sound.chime": "清脆",
			"settings.sound.rise": "上扬",
			"settings.sound.soft": "柔和",
			"settings.sound.low": "低鸣",
			"settings.sound.alert": "警示",
			"settings.disableHighRiskTitle": "关闭高危识别？",
			"settings.disableHighRiskBody": "关闭后，所有权限请求都会按常规处理：不再标红、不再禁用键盘批准，也不区分高危类别。",
			"settings.cancel": "取消",
			"settings.confirmDisable": "确认关闭",
			"settings.closePanel": "关闭设置",
			"settings.process": "进程挂起与终止",
			"settings.processDesc": "Suspend-Process、pssuspend、kill -STOP/SIGSTOP、Stop-Process 等。",
			"settings.section.app": "操作应用审批",
			"settings.app.enabled": "接管操作应用审批",
			"settings.app.enabledDesc": "模型申请操作应用时，用本插件的弹窗、提示音与拒绝理由接管 DSH 的审批；关闭后交回 DSH 原生卡片。",
			"settings.app.remember": "允许「记住对此应用的选择」",
			"settings.app.rememberDesc": "允许时勾选可写成始终允许，拒绝时勾选可写成始终拒绝；后续会话沿用。",
			"settings.app.hint": "操作应用请求仍按高危语义提醒：折叠悬浮窗闪红色；弹窗不显示原始命令，可填拒绝理由。样式与提示音在下方单独设置。",
			"settings.app.preview": "预览操作应用审批",
			"app.title": "操作应用请求",
			"app.lead": "模型请求使用自动电脑操作访问以下应用。允许后，它可以在本次会话中查看并控制该应用。",
			"app.question": "允许智能体操作此应用吗？",
			"app.allow": "本会话允许",
			"app.remember": "记住对此应用的选择（后续会话沿用）",
			"app.noCode": "不显示原始命令",
			"appPage.title": "操作应用审批",
			"appPage.desc": "模型申请操作应用（自动电脑操作）时的独立设置：有自己的提示音和弹窗样式，不影响权限提升审批。",
			"appPage.style": "弹窗样式",
			"appPage.styleAccent": "强调色",
			"appPage.styleAccent.theme": "跟随主题色",
			"appPage.styleAccentDesc": "只影响操作应用弹窗的顶部色条、按钮与徽标",
			"appPage.styleTheme": "深浅色",
			"appPage.styleTheme.follow": "跟随权限审批",
			"appPage.styleTheme.light": "浅色",
			"appPage.styleTheme.dark": "深色",
			"appPage.sound": "提示音",
			"appPage.soundDesc": "独立于常规、高危与提问提示音",
			"appPage.save": "修改后立即生效；预览按当前样式与「应用外申请推送」策略显示。"
		};

		const en = {
			title: "Permission escalation request",
			lead: "The model wants to run this operation with wider permissions. Approval applies to this one call only.",
			badge: "This call only",
			reason: "Reason",
			tool: "Requested by",
			conversation: "Conversation",
			workspace: "Workspace",
			allow: "Allow once",
			reject: "Reject",
			highRisk: "HIGH RISK",
			highRiskHint: "High-risk: use the mouse to click Allow once.",
			hint: "←/→ select · Enter confirm, or click",
			submitting: "Submitting…",
			error: "Could not submit the decision; the request is still waiting. Try again.",
			fallbackReason: "A tool requests privileged execution for this operation.",
			"settings.title": "Permission approvals",
			"settings.desc": "Choose which escalation requests use the high-risk presentation. Turning detection off makes every request normal.",
			"settings.enabled": "Enable high-risk detection",
			"settings.enabledDesc": "Master switch; when off, commands are not analyzed and no high-risk styling is shown.",
			"settings.delete": "File deletion",
			"settings.deleteDesc": "Remove-Item, del, rm, .NET Delete, and similar.",
			"settings.registry": "Registry changes",
			"settings.registryDesc": "reg add/delete, HKLM/HKCU, Registry SetValue, and similar.",
			"settings.systemFiles": "System files",
			"settings.systemFilesDesc": "System32, Windows, Program Files, ProgramData, hosts, and similar.",
			"settings.permissions": "Permissions and ACLs",
			"settings.permissionsDesc": "takeown, icacls, Set-Acl, Set-ExecutionPolicy, and similar.",
			"settings.disk": "Disk, boot, and services",
			"settings.diskDesc": "diskpart, format, bcdedit, shutdown, sc delete, and similar.",
			"settings.dynamic": "Dynamic execution",
			"settings.dynamicDesc": "Invoke-Expression, iex, and other commands that cannot be statically analyzed.",
			"settings.outbound": "Data exfiltration",
			"settings.outboundDesc": "Uploads, git push, remote copy/connect and other hard-to-reverse transfers.",
			"settings.saved": "Saved",
			"settings.saving": "Saving…",
			"settings.error": "Could not save. Try again.",
			"settings.loading": "Loading…",
			"settings.off": "High-risk detection is off",
			"settings.types": "Detection types",
			"settings.colors": "Normal request color",
			"settings.highRiskColor": "High-risk request color",
			"settings.color.deepBlue": "Deep blue",
			"settings.color.skyBlue": "Sky blue",
			"settings.color.emerald": "Emerald",
			"settings.color.amber": "Amber",
			"settings.color.alertRed": "Alert red",
			"settings.colorDefault": "Default",
			"settings.colorHint": "High-risk requests always use Alert red; this cannot be changed.",
			"settings.outside": "Outside-app approval alerts",
			"settings.outside.off": "Off",
			"settings.outside.offDesc": "Show nothing outside the app; handle the request when you return.",
			"settings.outside.notification": "System notification",
			"settings.outside.notificationDesc": "Slide in at the bottom-right and click to return to DSH. It never approves and closes automatically.",
			"settings.outside.window": "Top-level window",
			"settings.outside.windowDesc": "Open the native window where the request can be approved.",
			"settings.questionNotify": "Outside question alerts",
			"settings.questionNotifyDesc": "When the app is hidden, show a message bubble for an Agent question; click it to return to DSH and answer.",
			"settings.section.theme": "Light / dark mode",
			"settings.section.highRisk": "High-risk settings",
			"settings.section.color": "Accent color",
			"settings.section.approval": "Approval alert style",
			"settings.section.question": "Question alert style",
			"settings.section.floating": "Agent status overlay",
			"settings.theme.light": "Light",
			"settings.theme.dark": "Dark",
			"settings.theme.system": "Follow DSH",
			"settings.theme.lightDesc": "Use a white approval dialog",
			"settings.theme.darkDesc": "Use the current dark approval dialog",
			"settings.theme.systemDesc": "Follow DSH's current appearance",
			"settings.question.off": "Off",
			"settings.question.offDesc": "Do not alert when an Agent asks while the app is hidden",
			"settings.question.bubble": "Message bubble",
			"settings.question.bubbleDesc": "Show a question bubble; click to return and answer",
			"settings.floating.enabled": "Enable overlay",
			"settings.floating.enabledDesc": "Always-on-top Agent status that never steals focus and stays out of the taskbar and tray",
			"settings.floating.width": "Overlay width",
			"settings.floating.widthDesc": "Height follows the width; expanding multiple sessions multiplies the height",
			"settings.floating.condition": "Show when",
			"settings.floating.hidden": "Only when DSH is not foreground",
			"settings.floating.hiddenDesc": "Hide the overlay while DSH is in front",
			"settings.floating.always": "Always",
			"settings.floating.alwaysDesc": "Keep the overlay visible even when DSH is in front",
			"settings.floating.period": "Peak / off-peak",
			"settings.floating.periodAuto": "Auto",
			"settings.floating.periodAutoDesc": "Use DSH pricing rules and holidays",
			"settings.floating.periodPeak": "Force peak",
			"settings.floating.periodPeakDesc": "Override as peak",
			"settings.floating.periodOffpeak": "Force off-peak",
			"settings.floating.periodOffpeakDesc": "Override as off-peak",
			"settings.floating.periodRule": "Pricing rules updated 2026-11",
			"settings.holiday.import": "Import .dat",
			"settings.holiday.export": "Export",
			"settings.holiday.preview": "Preview: {records} records",
			"settings.holiday.apply": "Apply calendar",
			"settings.holiday.errors": "Validation failed",
			"settings.holiday.applied": "Applied",
			"settings.holiday.empty": "No manual calendar imported",
			"settings.holiday.reset": "Restore automatic",
			"settings.holiday.title": "Manual holiday calendar",
			"settings.holiday.hint": "Maintain a manual table; see README for .dat format",
			"settings.advanced": "Advanced: judgement and release",
			"settings.autoApprove": "Auto-approve read-only commands",
			"settings.autoApproveDesc": "Only whitelisted read-only commands inside the workspace without network or system paths; off by default.",
			"settings.autoApproveReadOnly": "Allow read-only file commands",
			"settings.autoApproveReadOnlyDesc": "ls, dir, Get-ChildItem, cat, Get-Content (no -Recurse)",
			"settings.autoApproveGit": "Allow Git read-only subcommands",
			"settings.autoApproveGitDesc": "git status, git log, git diff",
			"settings.autoApproveNavigation": "Allow navigation and output",
			"settings.autoApproveNavigationDesc": "pwd, cd, echo",
			"settings.autoApproveTypes": "Auto-approve types",
			"settings.analysisMode": "Risk check mode",
			"settings.analysisMode.ast": "AST only",
			"settings.analysisMode.agent": "Agent only",
			"settings.analysisMode.both": "AST + Agent",
			"settings.analysisMode.astDesc": "Deterministic, no latency (default)",
			"settings.analysisMode.agentDesc": "Model review; may be slow or wrong",
			"settings.analysisMode.bothDesc": "Keep the more conservative result",
			"settings.preview": "Reminder preview",
			"settings.preview.normal": "Preview normal",
			"settings.preview.highRisk": "Preview high-risk",
			"settings.preview.question": "Preview question",
			"settings.preview.desc": "Show one preview per surface, following the current outside-alert and theme settings",
			"settings.preview.busy": "An approval or preview is already open",
			"settings.preview.questionOff": "Question reminders are off, so nothing is shown",
			"settings.preview.close": "Close preview",
			"dialog.addReason": "Add rejection reason",
			"dialog.hideReason": "Hide reason",
			"dialog.reasonPlaceholder": "Optional: tell the Agent why you reject",
			"dialog.command": "Raw command",
			"dialog.agentReason": "Agent review",
			"settings.sound.normal": "Normal approval sound",
			"settings.sound.highRisk": "High-risk approval sound",
			"settings.sound.question": "Question sound",
			"settings.sound.normalDesc": "Played for a normal approval",
			"settings.sound.highRiskDesc": "Played for a high-risk approval",
			"settings.sound.questionDesc": "Played when an Agent asks a question",
			"settings.sound.preview": "Preview",
			"settings.sound.previewing": "Playing…",
			"settings.sound.volume": "Volume",
			"settings.sound.chime": "Chime",
			"settings.sound.rise": "Rise",
			"settings.sound.soft": "Soft",
			"settings.sound.low": "Low",
			"settings.sound.alert": "Alert",
			"settings.disableHighRiskTitle": "Turn off high-risk detection?",
			"settings.disableHighRiskBody": "All permission requests will be treated as normal requests: no red styling, no keyboard approval lockout, and no risk categories.",
			"settings.cancel": "Cancel",
			"settings.confirmDisable": "Turn off",
			"settings.closePanel": "Close settings",
			"settings.process": "Process suspension and termination",
			"settings.processDesc": "Suspend-Process, pssuspend, kill -STOP/SIGSTOP, Stop-Process, and similar.",
			"settings.section.app": "App operation approvals",
			"settings.app.enabled": "Take over app operation approvals",
			"settings.app.enabledDesc": "Use this plugin's popup, sound, and rejection reason when the model asks to operate an app; turn off to hand it back to DSH's own card.",
			"settings.app.remember": "Offer “Remember this choice for this app”",
			"settings.app.rememberDesc": "When checked, allow/deny can become always-allow or always-deny and is reused in later sessions.",
			"settings.app.hint": "App requests still alert as high risk: the folded overlay pulses red. The dialog never shows a raw command and accepts a rejection reason. Style and sound are configured separately below.",
			"settings.app.preview": "Preview app operation approval",
			"app.title": "App operation request",
			"app.lead": "The model wants to use computer control on this application. If allowed, it can view and operate the app for this session.",
			"app.question": "Allow the agent to operate this application?",
			"app.allow": "Allow for this session",
			"app.remember": "Remember this choice for this app (later sessions too)",
			"app.noCode": "No raw command is shown",
			"appPage.title": "App operation approvals",
			"appPage.desc": "Separate settings for when the model asks to operate an app with computer control: its own sound and dialog style, independent of escalation approvals.",
			"appPage.style": "Dialog style",
			"appPage.styleAccent": "Accent color",
			"appPage.styleAccent.theme": "Follow accent color",
			"appPage.styleAccentDesc": "Only changes the accent bar, buttons, and badge of the app operation dialog",
			"appPage.styleTheme": "Light / dark",
			"appPage.styleTheme.follow": "Follow approval theme",
			"appPage.styleTheme.light": "Light",
			"appPage.styleTheme.dark": "Dark",
			"appPage.sound": "Sound",
			"appPage.soundDesc": "Independent of the normal, high-risk, and question sounds",
			"appPage.save": "Changes apply immediately; the preview follows the current style and the outside-app strategy."
		};

		const styles = {
			overlay: {
				position: "fixed",
				inset: 0,
				zIndex: 10000,
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				padding: 16,
				background: "rgba(15, 23, 42, 0.55)",
				backdropFilter: "blur(3px)"
			},
			card: {
				width: "min(94vw, 640px)",
				maxHeight: "min(86vh, 760px)",
				overflowY: "auto",
				boxSizing: "border-box",
				display: "flex",
				flexDirection: "column",
				gap: "clamp(12px, 1.6vh, 18px)",
				padding: "clamp(18px, 2.4vw, 26px)",
				borderRadius: 16,
				border: "1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.35))",
				background: "var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1, #ffffff))",
				color: "var(--dsw-alias-label-primary, #111827)",
				boxShadow: "0 24px 60px rgba(0, 0, 0, 0.28)"
			},
			cardHighRisk: {
				background: "rgba(230, 0, 18, 0.82)",
				border: "1px solid rgba(255, 255, 255, 0.25)"
			},
			header: { display: "flex", flexDirection: "column", gap: 4 },
			title: { margin: 0, fontSize: 18, fontWeight: 600, lineHeight: "26px" },
			lead: { margin: 0, fontSize: 13, lineHeight: "20px", color: "var(--dsw-alias-label-secondary, #4b5563)" },
			body: { display: "flex", flexDirection: "column", gap: 12 },
			footer: {
				display: "flex",
				justifyContent: "flex-end",
				flexWrap: "wrap",
				gap: 8,
				marginTop: 2
			},
			button: {
				height: 36,
				padding: "0 16px",
				borderRadius: 999,
				border: "1px solid transparent",
				font: "inherit",
				fontSize: 13,
				fontWeight: 500,
				cursor: "pointer"
			},
			buttonPrimary: {
				background: "var(--dsw-alias-button-primary-fill, #2563eb)",
				color: "#ffffff"
			},
			buttonOutline: {
				background: "transparent",
				color: "var(--dsw-alias-label-primary, #111827)",
				borderColor: "var(--dsw-alias-border-l2, #cbd5e1)"
			},
			buttonHighRiskPrimary: { background: "#ffffff", color: "#b91c1c" },
			buttonHighRiskOutline: {
				background: "transparent",
				color: "#ffffff",
				borderColor: "rgba(255, 255, 255, 0.65)"
			},
			buttonDisabled: { opacity: 0.55, cursor: "default" },
			selectedButton: { boxShadow: "0 0 0 3px #f59e0b", outline: "none" },
			reasonBlock: {
				background: "linear-gradient(135deg, #1e293b, #0f172a)",
				border: "1px solid rgba(148, 163, 184, 0.35)",
				borderLeft: "3px solid #3b82f6",
				borderRadius: 10,
				padding: "10px 12px 10px 13px",
				maxHeight: "min(38vh, 380px)",
				overflowY: "auto"
			},
			reasonBlockHighRisk: {
				background: "rgba(255, 255, 255, 0.94)",
				border: "1px solid rgba(220, 38, 38, 0.25)",
				borderLeft: "3px solid #dc2626"
			},
			reasonLabel: { color: "#ffffff", fontSize: 12, fontWeight: 600, lineHeight: "18px", marginBottom: 4 },
			reason: {
				color: "#ffffff",
				fontSize: 13,
				lineHeight: "20px",
				whiteSpace: "pre-wrap",
				wordBreak: "break-word",
				overflowWrap: "anywhere"
			},
			meta: { display: "flex", flexDirection: "column", gap: 4 },
			metaRow: { display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 },
			metaLabel: {
				flex: "none",
				width: 48,
				color: "var(--dsw-alias-label-tertiary, #6b7280)",
				fontSize: 12,
				lineHeight: "18px"
			},
			metaValue: {
				color: "var(--dsw-alias-label-secondary, #4b5563)",
				fontSize: 12,
				lineHeight: "18px",
				wordBreak: "break-all"
			},
			metaValueStrong: {
				color: "var(--dsw-alias-label-primary, #111827)",
				fontSize: 13,
				fontWeight: 600,
				lineHeight: "18px",
				wordBreak: "break-all"
			},
			tool: {
				color: "#1d4ed8",
				background: "rgba(59, 130, 246, 0.10)",
				border: "1px solid rgba(59, 130, 246, 0.20)",
				borderRadius: 6,
				padding: "1px 7px",
				fontFamily: "var(--ds-font-family-code)",
				fontSize: 12,
				lineHeight: "18px"
			},
			badge: {
				alignSelf: "flex-start",
				color: "#1d4ed8",
				background: "rgba(59, 130, 246, 0.10)",
				border: "1px solid rgba(59, 130, 246, 0.22)",
				borderRadius: 999,
				padding: "1px 9px",
				fontSize: 11,
				lineHeight: "18px"
			},
			hint: { color: "var(--dsw-alias-label-tertiary, #6b7280)", fontSize: 12, lineHeight: "18px" },
			error: { color: "var(--dsw-alias-state-error-primary, #dc2626)", fontSize: 12, lineHeight: "18px" },
			highRiskBadge: {
				alignSelf: "flex-start",
				color: "#ffffff",
				background: "#dc2626",
				border: "1px solid #b91c1c",
				borderRadius: 999,
				padding: "1px 10px",
				fontSize: 11,
				fontWeight: 700,
				lineHeight: "18px"
			},
			highRiskHint: { color: "#b91c1c", fontSize: 12, fontWeight: 600, lineHeight: "18px" },
			warningRow: { display: "flex", gap: 8, alignItems: "flex-start" },
			warningIcon: { flex: "none", marginTop: 1, color: "#d97706" }
		};

		function WarningIcon() {
			return h(
				"svg",
				{
					width: 18,
					height: 18,
					viewBox: "0 0 24 24",
					fill: "none",
					"aria-hidden": "true",
					style: styles.warningIcon
				},
				h("path", {
					d: "M12 3.5 21 20.5H3L12 3.5Z",
					stroke: "currentColor",
					strokeWidth: 1.8,
					strokeLinejoin: "round"
				}),
				h("path", {
					d: "M12 9v5",
					stroke: "currentColor",
					strokeWidth: 1.8,
					strokeLinecap: "round"
				}),
				h("path", {
					d: "M12 17h.01",
					stroke: "currentColor",
					strokeWidth: 2,
					strokeLinecap: "round"
				})
			);
		}

		function localize(value) {
			if (typeof value === "string") return value;
			if (value !== null && typeof value === "object") {
				const zhUi = /^zh(?:[-_]|$)/i.test(navigator.language ?? "");
				const picked = zhUi ? (value.zh ?? value.en) : (value.en ?? value.zh);
				return typeof picked === "string" ? picked : "";
			}
			return "";
		}

		function Dialog({ pending, t }) {
			const preview = pending.preview === true;
			const isApp = pending.kind === "app";
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState(null);
			const [selected, setSelected] = useState("reject");
			const [showReason, setShowReason] = useState(false);
			const [reasonText, setReasonText] = useState("");
			const [remember, setRemember] = useState(false);
			const rejectRef = useRef(null);
			const allowRef = useRef(null);

			const answer = async (outcome, text = "", rememberChoice = false) => {
				if (busy) return;
				setBusy(true);
				setError(null);
				try {
					const response = await fetch("/dsh-approval-popup/answer", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							key: pending.key,
							outcome,
							reason: text,
							...(isApp ? { remember: rememberChoice === true } : {})
						})
					});
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
				} catch (cause) {
					setBusy(false);
					setError(cause instanceof Error ? cause.message : String(cause));
				}
			};

			const reason = localize(pending.displayReason) || pending.reason || t("fallbackReason");
			const highRisk = pending.highRisk === true;
			const accent =
				pending.accent !== undefined && typeof pending.accent.hex === "string"
					? { hex: pending.accent.hex, text: pending.accent.text || "#FFFFFF" }
					: { hex: "#1D4ED8", text: "#FFFFFF" };
			const themeMode = pending.theme ?? "system";
			let dshDark = null;
			try {
				const root = document.documentElement;
				const raw =
					getComputedStyle(root).getPropertyValue("--dsw-alias-bg-layer-1").trim() ||
					getComputedStyle(document.body).backgroundColor;
				const match = raw.match(/\d+(?:\.\d+)?/g);
				if (match !== null && match.length >= 3) {
					const [r, g, b] = match.map(Number);
					dshDark = (r * 299 + g * 587 + b * 114) / 1000 < 128;
				}
			} catch {
				dshDark = null;
			}
			const systemDark =
				dshDark ??
				(typeof window !== "undefined" && typeof window.matchMedia === "function"
					? window.matchMedia("(prefers-color-scheme: dark)").matches
					: true);
			const dark = highRisk || themeMode === "dark" || (themeMode === "system" && systemDark);
			const light = !dark;
			const isTextField = (node) => {
				const tag = node?.tagName;
				return (
					(typeof tag === "string" && /^(input|textarea|select)$/i.test(tag)) ||
					node?.isContentEditable === true
				);
			};
			const blockKeyboardApproval = (event) => {
				// Typing a rejection reason must keep working: space and Enter are
				// normal characters inside a text field, not approval shortcuts.
				if (isTextField(event.target)) return;
				if (
					event.key === "Enter" ||
					event.key === " " ||
					event.key === "Spacebar" ||
					event.key === "ArrowLeft" ||
					event.key === "ArrowRight"
				) {
					event.preventDefault();
					event.stopPropagation();
				}
			};
			const handleKeys = (event) => {
				if (preview) return;
				// Keys typed into the reason box belong to the text field.
				if (isTextField(event.target)) return;
				if (highRisk) {
					blockKeyboardApproval(event);
					return;
				}
				if (event.ctrlKey || event.altKey || event.metaKey) return;
				if (event.key === "Tab") {
					event.preventDefault();
					event.stopPropagation();
					if (highRisk) {
						setSelected("reject");
						rejectRef.current?.focus();
						return;
					}
					const next = event.shiftKey
						? selected === "allow"
							? "reject"
							: "allow"
						: selected === "reject"
							? "allow"
							: "reject";
					setSelected(next);
					(next === "reject" ? rejectRef : allowRef).current?.focus();
					return;
				}
				if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
					event.preventDefault();
					event.stopPropagation();
					const next = event.key === "ArrowLeft" ? "reject" : "allow";
					setSelected(next);
					(next === "reject" ? rejectRef : allowRef).current?.focus();
					return;
				}
				if (event.key === "Enter") {
					event.preventDefault();
					event.stopPropagation();
					answer(
						selected === "allow" ? "allowed-once" : "rejected",
						selected === "allow" ? "" : reasonText,
						remember
					);
				}
			};
			// Capture at the document level so the keys work regardless of which
			// element currently owns focus inside (or just outside) the dialog.
			useEffect(() => {
				document.addEventListener("keydown", handleKeys, true);
				return () => document.removeEventListener("keydown", handleKeys, true);
			}, [highRisk, selected, busy, remember, reasonText, isApp]);
			useEffect(() => {
				const previous = document.body.style.overflow;
				document.body.style.overflow = "hidden";
				rejectRef.current?.focus();
				return () => {
					document.body.style.overflow = previous;
				};
			}, []);
			const metaLabelStyle = highRisk
				? { ...styles.metaLabel, color: "rgba(255, 255, 255, 0.8)" }
				: light
					? { ...styles.metaLabel, color: "#6b7280" }
					: styles.metaLabel;
			const metaValueStyle = highRisk
				? { ...styles.metaValue, color: "rgba(255, 255, 255, 0.92)" }
				: light
					? { ...styles.metaValue, color: "#374151" }
					: styles.metaValue;
			const metaStrongStyle = highRisk
				? { ...styles.metaValueStrong, color: "#ffffff" }
				: light
					? { ...styles.metaValueStrong, color: "#111827" }
					: styles.metaValueStrong;
			const rejectStyle = {
				...styles.button,
				...(highRisk ? styles.buttonHighRiskOutline : styles.buttonOutline),
				...(light ? { color: "#111827", borderColor: "#cbd5e1" } : null),
				...(!highRisk && selected === "reject" ? styles.selectedButton : null),
				...(busy ? styles.buttonDisabled : null)
			};
			const allowStyle = {
				...styles.button,
				...(highRisk
					? styles.buttonHighRiskPrimary
					: { ...styles.buttonPrimary, background: accent.hex, color: accent.text }),
				...(!highRisk && selected === "allow" ? styles.selectedButton : null),
				...(busy ? styles.buttonDisabled : null)
			};
			const footer = preview
				? h(
						"button",
						{
							type: "button",
							disabled: busy,
							style: { ...styles.button, ...styles.buttonPrimary, background: accent.hex, color: accent.text },
							onClick: () => answer("rejected")
						},
						t("settings.preview.close")
					)
				: h(
						React.Fragment,
						null,
						h(
							"button",
							{
								ref: rejectRef,
								type: "button",
								disabled: busy,
								style: rejectStyle,
								onFocus: () => setSelected("reject"),
								onClick: () => answer("rejected", reasonText, remember)
							},
							t("reject")
						),
						h(
							"button",
							{
								ref: allowRef,
								type: "button",
								disabled: busy,
								tabIndex: highRisk ? -1 : 0,
								style: allowStyle,
								onFocus: () => setSelected("allow"),
								onKeyDown: highRisk ? blockKeyboardApproval : undefined,
								onClick: () => answer("allowed-once", "", remember)
							},
							busy ? t("submitting") : isApp ? (pending.appAllow || t("app.allow")) : t("allow")
						)
					);

			return h(
				"div",
				{ style: styles.overlay, role: "presentation" },
				h(
					"div",
					{
						style: {
							...styles.card,
							...(highRisk ? styles.cardHighRisk : null),
							...(light
								? {
										background: "#ffffff",
										color: "#111827",
										border: "1px solid #e5e7eb"
									}
								: null),
							borderTop: `4px solid ${accent.hex}`
						},
						role: "dialog",
						"aria-modal": "true",
						"aria-label": isApp ? t("app.title") : t("title")
					},
					h(
						"div",
						{ style: styles.header },
						h(
							"h2",
							{
								style: {
									...styles.title,
									...(highRisk ? { color: "#ffffff" } : light ? { color: "#111827" } : null)
								}
							},
							isApp ? t("app.title") : t("title")
						),
						h(
							"p",
							{
								style: {
									...styles.lead,
									...(highRisk
										? { color: "rgba(255, 255, 255, 0.9)" }
										: light
											? { color: "#4b5563" }
											: null)
								}
							},
							isApp ? t("app.lead") : t("lead")
						)
					),
					h(
						"div",
						{ style: styles.body },
						highRisk ? h("span", { style: styles.highRiskBadge }, t("highRisk")) : null,
						h(
							"span",
							{
								style: {
									...styles.badge,
									background: accent.hex,
									borderColor: accent.hex,
									color: accent.text
								}
							},
							isApp ? (pending.appAllow || t("app.allow")) : t("badge")
						),
						isApp
							? h(
									"div",
									{
										style: {
											display: "flex",
											alignItems: "center",
											gap: 10,
											padding: "12px 14px",
											borderRadius: 12,
											border: `1px solid ${accent.hex}`,
											background: light ? "#f8fafc" : "rgba(148, 163, 184, 0.08)"
										}
									},
									h(
										"span",
										{ style: { fontSize: 22, lineHeight: "28px", flex: "none", color: accent.hex } },
										"\u25A3"
									),
									h(
										"div",
										{ style: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 } },
										h(
											"span",
											{
												style: {
													fontSize: 11,
													lineHeight: "16px",
													color: "var(--dsw-alias-label-tertiary, #6b7280)"
												}
											},
											t("app.title")
										),
										h(
											"span",
											{
												style: {
													fontSize: 17,
													fontWeight: 700,
													lineHeight: "24px",
													wordBreak: "break-word"
												}
											},
											String(pending.appName ?? "")
										)
									)
								)
							: null,
						h(
							"div",
							{ style: styles.warningRow },
							h(WarningIcon),
							h(
								"div",
								{
									style: {
										...styles.reasonBlock,
										...(highRisk ? styles.reasonBlockHighRisk : null),
										...(light
											? {
													background: "#f8fafc",
													border: "1px solid #e2e8f0"
												}
											: null),
										borderLeft: `3px solid ${highRisk ? "#DC2626" : accent.hex}`,
										flex: 1,
										minWidth: 0
									}
								},
								isApp
									? h(
											React.Fragment,
											null,
											h(
												"div",
												{
													style: {
														...styles.reason,
														fontWeight: 600,
														color: highRisk ? "#000000" : light ? "#1f2937" : "#ffffff"
													}
												},
												String(pending.appQuestion ?? reason)
											),
											typeof pending.appDetail === "string" && pending.appDetail !== ""
												? h(
														"div",
														{
															style: {
																...styles.reason,
																marginTop: 6,
																fontSize: 12,
																color: highRisk ? "#000000" : light ? "#334155" : "#cbd5e1"
															}
														},
														String(pending.appDetail)
													)
												: null
										)
									: h(
											React.Fragment,
											null,
											h(
												"div",
												{
													style: {
														...styles.reasonLabel,
														color: highRisk ? "#000000" : light ? "#334155" : "#ffffff"
													}
												},
												t("reason")
											),
											h(
												"div",
												{
													style: {
														...styles.reason,
														color: highRisk ? "#000000" : light ? "#1f2937" : "#ffffff"
													}
												},
												String(reason)
											)
										)
							)
						),
						!isApp && pending.command
							? h(
									"details",
									{ style: { marginTop: 8, color: light ? "#334155" : "#cbd5e1" } },
									h("summary", { style: { cursor: "pointer", fontSize: 12 } }, t("dialog.command")),
									h(
										"pre",
										{
											style: {
												margin: "6px 0 0",
												padding: 9,
												borderRadius: 8,
												background: light ? "#f1f5f9" : "rgba(15, 23, 42, 0.55)",
												color: light ? "#0f172a" : "#e2e8f0",
												fontSize: 11,
												lineHeight: "16px",
												whiteSpace: "pre-wrap",
												wordBreak: "break-all",
												maxHeight: 150,
												overflow: "auto"
											}
										},
										String(pending.command)
									)
								)
							: null,
						typeof pending.agentReason === "string" && pending.agentReason !== ""
							? h(
									"div",
									{
										style: {
											marginTop: 8,
											padding: "8px 10px",
											borderRadius: 8,
											border: "1px solid rgba(37, 99, 235, 0.35)",
											background: highRisk ? "rgba(255, 255, 255, 0.12)" : "rgba(37, 99, 235, 0.08)"
										}
									},
									h(
										"div",
										{ style: { ...styles.reasonLabel, color: highRisk ? "#ffffff" : light ? "#1d4ed8" : "#93c5fd" } },
										t("dialog.agentReason")
									),
									h(
										"div",
										{ style: { ...styles.reason, fontSize: 12, color: highRisk ? "#ffffff" : light ? "#1f2937" : "#e2e8f0" } },
										String(pending.agentReason)
									)
								)
							: null,
						isApp && pending.appRemember === true
							? h(
									"label",
									{
										style: {
											display: "flex",
											alignItems: "center",
											gap: 8,
											fontSize: 12,
											lineHeight: "18px",
											cursor: "pointer",
											marginTop: 2,
											color: light ? "#334155" : "var(--dsw-alias-label-secondary, #cbd5e1)"
										}
									},
									h("input", {
										type: "checkbox",
										checked: remember,
										onChange: (event) => setRemember(event.currentTarget.checked)
									}),
									t("app.remember")
								)
							: null,
						h(
									"div",
									{ style: { display: "flex", flexDirection: "column", gap: 6, marginTop: 8 } },
									h(
										"button",
										{
											type: "button",
											onClick: () => setShowReason((value) => !value),
											style: {
												alignSelf: "flex-start",
												border: "none",
												background: "transparent",
												color: light ? "#475569" : "#cbd5e1",
												font: "inherit",
												fontSize: 12,
												cursor: "pointer",
												padding: 0
											}
										},
										showReason ? t("dialog.hideReason") : t("dialog.addReason")
									),
									showReason
										? h("textarea", {
												value: reasonText,
												onChange: (event) => setReasonText(event.currentTarget.value.slice(0, 500)),
												placeholder: t("dialog.reasonPlaceholder"),
												rows: 2,
												style: {
													width: "100%",
													resize: "vertical",
													borderRadius: 8,
													border: "1px solid #cbd5e1",
													padding: "8px 10px",
													background: light ? "#ffffff" : "rgba(15, 23, 42, 0.55)",
													color: light ? "#0f172a" : "#e2e8f0",
													font: "inherit",
													fontSize: 12,
													boxSizing: "border-box"
												}
											})
										: null
								),
						h(
							"div",
							{ style: styles.meta },
							h(
								"div",
								{ style: styles.metaRow },
								h("span", { style: metaLabelStyle }, t("conversation")),
								h(
									"span",
									{ style: metaStrongStyle },
									String(pending.title ?? pending.sessionId ?? "")
								)
							),
							h(
								"div",
								{ style: styles.metaRow },
								h("span", { style: metaLabelStyle }, t("workspace")),
								h("span", { style: metaValueStyle }, String(pending.workspace ?? ""))
							),
							h(
								"div",
								{ style: styles.metaRow },
								h("span", { style: metaLabelStyle }, t("tool")),
								h("code", { style: styles.tool }, String(pending.toolName ?? "unknown"))
							)
						),
						error !== null
							? h(
									"div",
									{
										style: highRisk ? { ...styles.error, color: "#ffffff" } : styles.error,
										role: "alert"
									},
									error || t("error")
								)
							: h(
									"div",
									{
										style: highRisk
											? { ...styles.highRiskHint, color: "#ffffff" }
											: styles.hint
									},
									highRisk ? t("highRiskHint") : t("hint")
								)
					),
					h("div", { style: styles.footer }, footer)
				)
			);
		}

		function ApprovalLayer({ t }) {
			const [pending, setPending] = useState(null);
			const [settingsOpen, setSettingsOpen] = useState(false);
			const settingsSeq = useRef(0);

			useEffect(() => {
				let stopped = false;
				let timer;
				let focused = document.hasFocus();
				const onFocus = () => {
					focused = true;
				};
				const onBlur = () => {
					focused = false;
				};
				window.addEventListener("focus", onFocus);
				window.addEventListener("blur", onBlur);
				const tick = async () => {
					try {
						const response = await fetch("/dsh-approval-popup/poll", {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({
								visible: focused && document.visibilityState !== "hidden",
								origin: typeof location !== "undefined" ? location.origin : ""
							})
						});
						const body = await response.json();
						if (!stopped) {
							const next = body?.pending ?? null;
							// The bridge answers every 700ms with a fresh object. Keep the
							// previous object when nothing changed so the dialog is not
							// re-rendered (and does not lose input) on every poll.
							setPending((previous) =>
								JSON.stringify(previous) === JSON.stringify(next) ? previous : next
							);
							// The floating overlay can ask for the approval settings.
							const requested = Number(body?.openSettings ?? 0);
							if (Number.isFinite(requested) && requested > settingsSeq.current) {
								settingsSeq.current = requested;
								setSettingsOpen(true);
							}
						}
					} catch {
						// Keep the current modal; the next poll retries.
					}
					if (!stopped) timer = setTimeout(tick, 700);
				};
				tick();
				return () => {
					stopped = true;
					clearTimeout(timer);
					window.removeEventListener("focus", onFocus);
					window.removeEventListener("blur", onBlur);
				};
			}, []);

			return h(
				React.Fragment,
				null,
				pending === null ? null : h(Dialog, { key: pending.key, pending, t }),
				settingsOpen ? h(SettingsPanel, { t, onClose: () => setSettingsOpen(false) }) : null
			);
		}

		const SETTINGS_ROWS = [
			["delete", "settings.delete", "settings.deleteDesc"],
			["registry", "settings.registry", "settings.registryDesc"],
			["systemFiles", "settings.systemFiles", "settings.systemFilesDesc"],
			["permissions", "settings.permissions", "settings.permissionsDesc"],
			["disk", "settings.disk", "settings.diskDesc"],
			["dynamic", "settings.dynamic", "settings.dynamicDesc"],
			["outbound", "settings.outbound", "settings.outboundDesc"],
			["process", "settings.process", "settings.processDesc"]
		];

		const ACCENT_OPTIONS = [
			{ id: "deepBlue", hex: "#1D4ED8", labelKey: "settings.color.deepBlue" },
			{ id: "skyBlue", hex: "#0EA5E9", labelKey: "settings.color.skyBlue" },
			{ id: "emerald", hex: "#059669", labelKey: "settings.color.emerald" },
			{ id: "amber", hex: "#D97706", labelKey: "settings.color.amber" }
		];
		const HIGH_RISK_COLOR = { hex: "#DC2626", labelKey: "settings.color.alertRed" };
		const OUTSIDE_OPTIONS = [
			{ id: "off", labelKey: "settings.outside.off", descKey: "settings.outside.offDesc" },
			{
				id: "notification",
				labelKey: "settings.outside.notification",
				descKey: "settings.outside.notificationDesc"
			},
			{
				id: "window",
				labelKey: "settings.outside.window",
				descKey: "settings.outside.windowDesc"
			}
		];
		const THEME_OPTIONS = [
			{ id: "light", labelKey: "settings.theme.light", descKey: "settings.theme.lightDesc", icon: "sun" },
			{ id: "dark", labelKey: "settings.theme.dark", descKey: "settings.theme.darkDesc", icon: "moon" },
			{ id: "system", labelKey: "settings.theme.system", descKey: "settings.theme.systemDesc", icon: "monitor" }
		];
		const QUESTION_OPTIONS = [
			{ id: "off", labelKey: "settings.question.off", descKey: "settings.question.offDesc" },
			{ id: "bubble", labelKey: "settings.question.bubble", descKey: "settings.question.bubbleDesc" }
		];
		const FLOATING_CONDITIONS = [
			{ id: "hidden", labelKey: "settings.floating.hidden", descKey: "settings.floating.hiddenDesc" },
			{ id: "always", labelKey: "settings.floating.always", descKey: "settings.floating.alwaysDesc" }
		];
		const PERIOD_MODES = [
			{ id: "auto", labelKey: "settings.floating.periodAuto", descKey: "settings.floating.periodAutoDesc" },
			{ id: "peak", labelKey: "settings.floating.periodPeak", descKey: "settings.floating.periodPeakDesc" },
			{ id: "offpeak", labelKey: "settings.floating.periodOffpeak", descKey: "settings.floating.periodOffpeakDesc" }
		];
		const ANALYSIS_OPTIONS = [
			{ id: "ast", labelKey: "settings.analysisMode.ast", descKey: "settings.analysisMode.astDesc" },
			{ id: "agent", labelKey: "settings.analysisMode.agent", descKey: "settings.analysisMode.agentDesc" },
			{ id: "both", labelKey: "settings.analysisMode.both", descKey: "settings.analysisMode.bothDesc" }
		];
		const SOUND_OPTIONS = [
			{ id: "chime", labelKey: "settings.sound.chime" },
			{ id: "rise", labelKey: "settings.sound.rise" },
			{ id: "soft", labelKey: "settings.sound.soft" },
			{ id: "low", labelKey: "settings.sound.low" },
			{ id: "alert", labelKey: "settings.sound.alert" }
		];

		function ThemeIcon({ kind }) {
			const common = {
				width: 28,
				height: 28,
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.7,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true"
			};
			if (kind === "sun") {
				return h(
					"svg",
					common,
					h("circle", { cx: 12, cy: 12, r: 4 }),
					h("path", { d: "M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" })
				);
			}
			if (kind === "moon") {
				return h("svg", common, h("path", { d: "M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z" }));
			}
			return h(
				"svg",
				common,
				h("rect", { x: 3, y: 4, width: 18, height: 12, rx: 2 }),
				h("path", { d: "M8 20h8M12 16v4" })
			);
		}

		function SoundPicker({ t, value, volume = 100, onChange, onVolume, disabled, onPreview }) {
			const [previewing, setPreviewing] = useState(false);
			const [localVolume, setLocalVolume] = useState(volume);
			useEffect(() => setLocalVolume(volume), [volume]);
			return h(
				"div",
				{ style: { display: "flex", flexDirection: "column", gap: 8, opacity: disabled ? 0.55 : 1 } },
				h(
					"div",
					{ style: settingsStyles.soundGrid, role: "radiogroup" },
					SOUND_OPTIONS.map((option) =>
						h(
							"button",
							{
								key: option.id,
								type: "button",
								role: "radio",
								"aria-checked": value === option.id,
								disabled,
								style: {
									...settingsStyles.soundCard,
									...(value === option.id ? settingsStyles.soundCardSelected : null)
								},
								onClick: () => onChange(option.id)
							},
							h("span", { style: settingsStyles.soundDot }, "\u266a"),
							h("span", { style: settingsStyles.soundLabel }, t(option.labelKey))
						)
					)
				),
				h(
					"button",
					{
						type: "button",
						disabled: disabled || previewing,
						style: settingsStyles.soundPreview,
						onClick: async () => {
							setPreviewing(true);
							try {
								await onPreview(value, localVolume);
							} finally {
								setTimeout(() => setPreviewing(false), 700);
							}
						}
					},
					previewing ? t("settings.sound.previewing") : t("settings.sound.preview")
				),
				h(
					"div",
					{ style: settingsStyles.volumeRow },
					h("span", { style: settingsStyles.volumeLabel }, t("settings.sound.volume")),
					h("input", {
						type: "range",
						min: 0,
						max: 100,
						step: 1,
						value: localVolume,
						disabled,
						style: settingsStyles.volumeInput,
						onChange: (event) => {
							const next = Number(event.currentTarget.value);
							setLocalVolume(next);
							onVolume(next);
						}
					}),
					h("span", { style: settingsStyles.volumeValue }, `${localVolume}%`)
				)
			);
		}

		function ToggleSwitch({ checked, onChange, disabled }) {
			return h(
				"button",
				{
					type: "button",
					role: "switch",
					"aria-checked": checked,
					disabled,
					onClick: () => onChange(!checked),
					style: {
						width: 42,
						height: 24,
						borderRadius: 999,
						border: "none",
						padding: 2,
						flex: "none",
						cursor: disabled ? "default" : "pointer",
						background: checked ? "var(--dsw-alias-brand-primary, #14b8a6)" : "rgba(148, 163, 184, 0.45)",
						opacity: disabled ? 0.55 : 1,
						transition: "background 120ms ease"
					}
				},
				h("span", {
					style: {
						display: "block",
						width: 20,
						height: 20,
						borderRadius: 999,
						background: "#ffffff",
						transform: checked ? "translateX(18px)" : "translateX(0)",
						transition: "transform 120ms ease"
					}
				})
			);
		}

		const settingsStyles = {
			root: { display: "flex", flexDirection: "column", gap: 10, maxWidth: 760 },
			title: { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--dsw-alias-label-primary)" },
			desc: { margin: 0, fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary)" },
			card: {
				border: "1px solid var(--dsw-alias-border-l2)",
				borderRadius: 12,
				padding: "2px 14px",
				background: "var(--dsw-alias-bg-layer-1)"
			},
			row: {
				display: "flex",
				alignItems: "flex-start",
				gap: 10,
				padding: "9px 0",
				borderTop: "1px solid var(--dsw-alias-border-l3)"
			},
			checkbox: {
				marginTop: 2,
				width: 16,
				height: 16,
				accentColor: "var(--dsw-alias-brand-primary)",
				flex: "none"
			},
			text: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
			label: { fontSize: 13, color: "var(--dsw-alias-label-primary)" },
			hint: { fontSize: 11, lineHeight: "16px", color: "var(--dsw-alias-label-tertiary)" },
			status: { fontSize: 12, color: "var(--dsw-alias-label-secondary)" },
			group: {
				margin: "2px 0 10px 10px",
				paddingLeft: 14,
				borderLeft: "2px solid var(--dsw-alias-border-l2)"
			},
			groupDisabled: { opacity: 0.55 },
			groupTitle: {
				fontSize: 11,
				fontWeight: 600,
				letterSpacing: "0.02em",
				color: "var(--dsw-alias-label-tertiary)",
				padding: "4px 0 2px"
			},
			sectionTitle: { margin: "6px 0 0", fontSize: 13, fontWeight: 600, color: "var(--dsw-alias-label-primary)" },
			swatchRow: { display: "flex", flexWrap: "wrap", gap: 8 },
			swatch: {
				display: "inline-flex",
				alignItems: "center",
				gap: 8,
				padding: "8px 12px",
				borderRadius: 999,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "transparent",
				color: "var(--dsw-alias-label-primary)",
				font: "inherit",
				fontSize: 12,
				cursor: "pointer"
			},
			swatchSelected: {
				borderColor: "var(--dsw-alias-brand-primary)",
				boxShadow: "0 0 0 2px var(--dsw-alias-brand-primary)"
			},
			swatchDisabled: { cursor: "default", opacity: 0.7 },
			swatchDot: {
				width: 16,
				height: 16,
				borderRadius: 999,
				flex: "none",
				border: "1px solid rgba(0, 0, 0, 0.08)"
			},
			swatchLabel: { fontSize: 12 },
			defaultTag: {
				fontSize: 10,
				color: "var(--dsw-alias-label-tertiary)",
				border: "1px solid var(--dsw-alias-border-l2)",
				borderRadius: 999,
				padding: "1px 6px"
			},
			outsideGrid: { display: "flex", flexDirection: "column", gap: 8 },
			outsideOption: {
				display: "flex",
				alignItems: "flex-start",
				gap: 10,
				padding: "10px 12px",
				borderRadius: 10,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "transparent",
				color: "var(--dsw-alias-label-primary)",
				textAlign: "left",
				font: "inherit",
				cursor: "pointer"
			},
			outsideOptionSelected: {
				borderColor: "var(--dsw-alias-brand-primary)",
				boxShadow: "0 0 0 2px var(--dsw-alias-brand-primary)"
			},
			outsideText: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
			outsideTitle: { fontSize: 13, fontWeight: 600 },
			outsideDesc: {
				fontSize: 11,
				lineHeight: "16px",
				color: "var(--dsw-alias-label-tertiary)"
			},
			warningBox: {
				border: "1px solid rgba(245, 158, 11, 0.55)",
				borderRadius: 12,
				padding: "12px 14px",
				background: "rgba(245, 158, 11, 0.08)",
				display: "flex",
				flexDirection: "column",
				gap: 8
			},
			modalOverlay: {
				position: "fixed",
				inset: 0,
				zIndex: 2000,
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				padding: 20,
				background: "rgba(15, 23, 42, 0.45)"
			},
			modalCard: {
				width: 420,
				maxWidth: "100%",
				display: "flex",
				flexDirection: "column",
				gap: 10,
				padding: "16px 18px",
				borderRadius: 14,
				border: "1px solid rgba(245, 158, 11, 0.55)",
				background: "var(--dsw-alias-bg-layer-1)",
				boxShadow: "0 18px 48px rgba(15, 23, 42, 0.28)"
			},
			warningTitle: { fontSize: 13, fontWeight: 600, color: "var(--dsw-alias-label-primary)" },
			warningText: {
				fontSize: 12,
				lineHeight: "18px",
				color: "var(--dsw-alias-label-secondary)"
			},
			warningActions: { display: "flex", justifyContent: "flex-end", gap: 8 },
			warningCancel: {
				padding: "6px 12px",
				borderRadius: 8,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "transparent",
				color: "var(--dsw-alias-label-primary)",
				font: "inherit",
				cursor: "pointer"
			},
			warningConfirm: {
				padding: "6px 12px",
				borderRadius: 8,
				border: "1px solid #dc2626",
				background: "#dc2626",
				color: "#ffffff",
				font: "inherit",
				cursor: "pointer"
			},
			themeGrid: {
				display: "grid",
				gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
				gap: 10
			},
			gridTwo: {
				display: "grid",
				gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
				gap: 10
			},
			choiceCard: {
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
				justifyContent: "center",
				gap: 6,
				padding: "14px 10px",
				minHeight: 116,
				borderRadius: 12,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "transparent",
				color: "var(--dsw-alias-label-primary)",
				textAlign: "center",
				font: "inherit",
				cursor: "pointer"
			},
			choiceCardSelected: {
				borderColor: "var(--dsw-alias-brand-primary)",
				boxShadow: "0 0 0 2px var(--dsw-alias-brand-primary)",
				background: "var(--dsw-alias-bg-layer-2)"
			},
			choiceIcon: { color: "var(--dsw-alias-label-primary)", display: "flex" },
			choiceTitle: { fontSize: 14, fontWeight: 600 },
			choiceDesc: { fontSize: 11, lineHeight: "16px", color: "var(--dsw-alias-label-tertiary)" },
			settingRow: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12,
				padding: "10px 0",
				borderTop: "1px solid var(--dsw-alias-border-l3)"
			},
			fieldLabel: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
			numberInput: {
				width: 88,
				padding: "6px 8px",
				borderRadius: 8,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "var(--dsw-alias-bg-layer-1)",
				color: "var(--dsw-alias-label-primary)",
				font: "inherit",
				fontSize: 13
			},
			soundGrid: {
				display: "grid",
				gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
				gap: 6
			},
			soundCard: {
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
				justifyContent: "center",
				gap: 2,
				padding: "7px 4px",
				borderRadius: 10,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "transparent",
				color: "var(--dsw-alias-label-primary)",
				font: "inherit",
				cursor: "pointer"
			},
			soundCardSelected: {
				borderColor: "var(--dsw-alias-brand-primary)",
				boxShadow: "0 0 0 2px var(--dsw-alias-brand-primary)",
				background: "var(--dsw-alias-bg-layer-2)"
			},
			soundDot: { fontSize: 15, lineHeight: "17px" },
			soundLabel: { fontSize: 11, lineHeight: "15px" },
			soundPreview: {
				alignSelf: "flex-start",
				padding: "4px 10px",
				borderRadius: 8,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "transparent",
				color: "var(--dsw-alias-label-primary)",
				font: "inherit",
				fontSize: 13,
				cursor: "pointer"
			},
			advancedCard: {
				border: "1px solid var(--dsw-alias-border-l2)",
				borderRadius: 12,
				padding: "8px 16px",
				background: "var(--dsw-alias-bg-layer-1)",
				display: "flex",
				flexDirection: "column",
				gap: 4
			},
			volumeRow: {
				display: "flex",
				alignItems: "center",
				gap: 8
			},
			volumeLabel: { fontSize: 12, color: "var(--dsw-alias-label-secondary)", flex: "none" },
			volumeInput: { flex: 1, accentColor: "var(--dsw-alias-brand-primary)", cursor: "pointer" },
			volumeValue: {
				fontSize: 12,
				color: "var(--dsw-alias-label-tertiary)",
				width: 36,
				textAlign: "right",
				flex: "none"
			}
		};

		function ToggleRow({ label, hint, checked, disabled, onChange, first, parent }) {
			return h(
				"label",
				{ style: first ? { ...settingsStyles.row, borderTop: "none" } : settingsStyles.row },
				h("input", {
					type: "checkbox",
					checked,
					disabled,
					style: settingsStyles.checkbox,
					onChange: (event) => onChange(event.currentTarget.checked)
				}),
				h(
					"span",
					{ style: settingsStyles.text },
					h(
						"span",
						{
							style: parent
								? { ...settingsStyles.label, fontWeight: 600 }
								: settingsStyles.label
						},
						label
					),
					hint ? h("span", { style: settingsStyles.hint }, hint) : null
				)
			);
		}

		function SettingsPage({ t }) {
			const [settings, setSettings] = useState(null);
			const [status, setStatus] = useState("");
			const [confirmDisable, setConfirmDisable] = useState(false);
			const [holiday, setHoliday] = useState(null);
			// Rapid toggling used to race: responses could land out of order and
			// overwrite the newer choice. Writes are coalesced and serialized, and
			// only the last response is allowed to update the view.
			const settingsRef = useRef(null);
			const writeState = useRef({ running: false, dirty: false });
			const writeSeq = useRef(0);
			const applySettings = (next) => {
				settingsRef.current = next;
				setSettings(next);
			};
			const scheduleWrite = () => {
				const state = writeState.current;
				state.dirty = true;
				if (state.running) return;
				state.running = true;
				const drain = async () => {
					while (state.dirty) {
						state.dirty = false;
						const payload = settingsRef.current;
						const seq = (writeSeq.current += 1);
						try {
							const response = await fetch("/dsh-approval-popup/settings/set", {
								method: "POST",
								headers: { "content-type": "application/json" },
								body: JSON.stringify({ settings: payload })
							});
							const body = await response.json();
							if (!response.ok || body?.ok !== true) throw new Error("save failed");
							// Never clobber a value the user changed meanwhile.
							if (!state.dirty && seq === writeSeq.current) {
								applySettings(body.settings);
								setStatus(t("settings.saved"));
							}
						} catch {
							if (!state.dirty && seq === writeSeq.current) setStatus(t("settings.error"));
						}
					}
					state.running = false;
				};
				drain();
			};

			useEffect(() => {
				if (!confirmDisable) return;
				const onKeyDown = (event) => {
					if (event.key === "Escape") {
						event.stopPropagation();
						setConfirmDisable(false);
					}
				};
				window.addEventListener("keydown", onKeyDown, true);
				return () => window.removeEventListener("keydown", onKeyDown, true);
			}, [confirmDisable]);

			useEffect(() => {
				let stopped = false;
				fetch("/dsh-approval-popup/settings/get", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				})
					.then((response) => response.json())
					.then((body) => {
						if (stopped) return;
						if (body?.ok === true) applySettings(body.settings);
						else setStatus(t("settings.error"));
					})
					.catch(() => {
						if (!stopped) setStatus(t("settings.error"));
					});
				return () => {
					stopped = true;
				};
			}, []);

			const update = (key, value) => {
				const current = settingsRef.current;
				if (current === null) return;
				applySettings({ ...current, [key]: value });
				setStatus(t("settings.saving"));
				scheduleWrite();
			};

			const readHolidayFile = async (file) => {
				const buffer = await file.arrayBuffer();
				let text;
				try {
					text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
				} catch {
					text = new TextDecoder("gb18030").decode(buffer);
				}
				try {
					const response = await fetch("/dsh-approval-popup/holidays/parse", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ text })
					});
					setHoliday({ text, ...(await response.json()) });
				} catch {
					setHoliday({ text, ok: false, records: 0, errors: [{ code: "E01", line: 0 }] });
				}
			};

			const applyHoliday = async () => {
				if (holiday?.text === undefined) return;
				try {
					const response = await fetch("/dsh-approval-popup/holidays/apply", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ text: holiday.text })
					});
					const body = await response.json();
					if (response.ok && body?.ok) setStatus(t("settings.holiday.applied"));
					else setHoliday({ ...holiday, ...body, ok: false });
				} catch {
					setStatus(t("settings.holiday.errors"));
				}
			};

			const exportHoliday = async () => {
				try {
					const response = await fetch("/dsh-approval-popup/holidays/export", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: "{}"
					});
					const body = await response.json();
					if (!response.ok || body?.ok !== true) return;
					const url = URL.createObjectURL(new Blob([body.text], { type: "text/plain" }));
					const link = document.createElement("a");
					link.href = url;
					link.download = "holidays.dat";
					link.click();
					URL.revokeObjectURL(url);
				} catch {}
			};

			const resetHoliday = async () => {
				try {
					await fetch("/dsh-approval-popup/holidays/reset", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: "{}"
					});
					setHoliday(null);
				} catch {}
			};

			const requestPreview = async (kind) => {
				try {
					const response = await fetch("/dsh-approval-popup/preview", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ kind })
					});
					if (!response.ok) {
						setStatus(t("settings.preview.busy"));
						return;
					}
					const body = await response.json().catch(() => ({}));
					setStatus(body?.skipped === "questionOff" ? t("settings.preview.questionOff") : "");
				} catch {
					setStatus(t("settings.preview.busy"));
				}
			};

			const previewSound = async (sound, volume) => {
				try {
					await fetch("/dsh-approval-popup/sound/preview", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ sound, volume })
					});
				} catch {
					// Preview is best effort.
				}
			};

			const soundRow = (labelKey, descKey, valueKey, enabledKey, volumeKey, first = false) =>
				h(
					"div",
					{
						style: {
							...settingsStyles.settingRow,
							...(first ? { borderTop: "none" } : null),
							flexDirection: "column",
							alignItems: "stretch",
							gap: 10
						}
					},
					h(
						"div",
						{
							style: {
								display: "flex",
								alignItems: "center",
								justifyContent: "space-between",
								gap: 12
							}
						},
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t(labelKey)),
							h("span", { style: settingsStyles.hint }, t(descKey))
						),
						h(ToggleSwitch, {
							checked: settings[enabledKey] !== false,
							onChange: (value) => update(enabledKey, value)
						})
					),
					h(SoundPicker, {
						t,
						value: settings[valueKey] ?? "chime",
						volume: settings[volumeKey] ?? 100,
						disabled: settings[enabledKey] === false,
						onChange: (value) => update(valueKey, value),
						onVolume: (value) => update(volumeKey, Math.min(100, Math.max(0, Math.round(value)))),
						onPreview: previewSound
					})
				);

			const autoTypes = [
				["autoApproveReadOnly", "settings.autoApproveReadOnly", "settings.autoApproveReadOnlyDesc"],
				["autoApproveGit", "settings.autoApproveGit", "settings.autoApproveGitDesc"],
				["autoApproveNavigation", "settings.autoApproveNavigation", "settings.autoApproveNavigationDesc"]
			];

			if (settings === null) {
				return h("div", { style: settingsStyles.root }, t("settings.loading"));
			}

			return h(
				"div",
				{ style: settingsStyles.root },
				h("h3", { style: settingsStyles.title }, t("settings.title")),
				h("p", { style: settingsStyles.desc }, t("settings.desc")),
				confirmDisable
					? h(
							"div",
							{
								style: settingsStyles.modalOverlay,
								onClick: (event) => {
									if (event.target === event.currentTarget) setConfirmDisable(false);
								}
							},
							h(
								"div",
								{ style: settingsStyles.modalCard, role: "alertdialog", "aria-modal": "true" },
								h("div", { style: settingsStyles.warningTitle }, t("settings.disableHighRiskTitle")),
								h("div", { style: settingsStyles.warningText }, t("settings.disableHighRiskBody")),
								h(
									"div",
									{ style: settingsStyles.warningActions },
									h(
										"button",
										{
											type: "button",
											style: settingsStyles.warningCancel,
											onClick: () => setConfirmDisable(false)
										},
										t("settings.cancel")
									),
									h(
										"button",
										{
											type: "button",
											style: settingsStyles.warningConfirm,
											onClick: () => {
												setConfirmDisable(false);
												update("enabled", false);
											}
										},
										t("settings.confirmDisable")
									)
								)
							)
						)
					: null,
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.section.theme")),
				h(
					"div",
					{ style: settingsStyles.themeGrid },
					THEME_OPTIONS.map((option) => {
						const selected = (settings.theme ?? "system") === option.id;
						return h(
							"button",
							{
								key: option.id,
								type: "button",
								"aria-pressed": selected,
								style: {
									...settingsStyles.choiceCard,
									...(selected ? settingsStyles.choiceCardSelected : null)
								},
								onClick: () => update("theme", option.id)
							},
							h("span", { style: settingsStyles.choiceIcon }, h(ThemeIcon, { kind: option.icon })),
							h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey)),
							h("span", { style: settingsStyles.choiceDesc }, t(option.descKey))
						);
					})
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.section.color")),
				h(
					"div",
					{ style: settingsStyles.swatchRow },
					ACCENT_OPTIONS.map((option) => {
						const selected = (settings.accent ?? "deepBlue") === option.id;
						return h(
							"button",
							{
								key: option.id,
								type: "button",
								"aria-pressed": selected,
								style: {
									...settingsStyles.swatch,
									...(selected ? settingsStyles.swatchSelected : null)
								},
								onClick: () => update("accent", option.id)
							},
							h("span", { style: { ...settingsStyles.swatchDot, background: option.hex } }),
							h("span", { style: settingsStyles.swatchLabel }, t(option.labelKey))
						);
					})
				),
				h(
					"div",
					{ style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 } },
					h(
						"button",
						{ type: "button", style: settingsStyles.soundPreview, onClick: () => requestPreview("normal") },
						t("settings.preview.normal")
					)
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.highRiskColor")),
				h(
					"div",
					{ style: settingsStyles.swatchRow },
					h(
						"button",
						{
							type: "button",
							disabled: true,
							"aria-pressed": false,
							style: { ...settingsStyles.swatch, ...settingsStyles.swatchDisabled }
						},
						h("span", {
							style: { ...settingsStyles.swatchDot, background: HIGH_RISK_COLOR.hex }
						}),
						h("span", { style: settingsStyles.swatchLabel }, t(HIGH_RISK_COLOR.labelKey)),
						h("span", { style: settingsStyles.defaultTag }, t("settings.colorDefault"))
					)
				),
				h("p", { style: settingsStyles.hint }, t("settings.colorHint")),
				h(
					"div",
					{ style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 } },
					h(
						"button",
						{ type: "button", style: settingsStyles.soundPreview, onClick: () => requestPreview("highRisk") },
						t("settings.preview.highRisk")
					)
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.section.approval")),
				h(
					"div",
					{ style: settingsStyles.themeGrid, role: "radiogroup" },
					OUTSIDE_OPTIONS.map((option) => {
						const selected = (settings.outside ?? "notification") === option.id;
						return h(
							"button",
							{
								key: option.id,
								type: "button",
								role: "radio",
								"aria-checked": selected,
								style: {
									...settingsStyles.choiceCard,
									...(selected ? settingsStyles.choiceCardSelected : null)
								},
								onClick: () => update("outside", option.id)
							},
							h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey)),
							h("span", { style: settingsStyles.choiceDesc }, t(option.descKey))
						);
					})
				),
				h(
					"div",
					{ style: settingsStyles.card },
					soundRow("settings.sound.normal", "settings.sound.normalDesc", "normalSound", "normalSoundEnabled", "normalSoundVolume", true),
					soundRow("settings.sound.highRisk", "settings.sound.highRiskDesc", "highRiskSound", "highRiskSoundEnabled", "highRiskSoundVolume")
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.section.question")),
				h(
					"div",
					{ style: settingsStyles.gridTwo, role: "radiogroup" },
					QUESTION_OPTIONS.map((option) => {
						const current =
							settings.questionMode ??
							(settings.questionNotify === false ? "off" : "bubble");
						const selected = current === option.id;
						return h(
							"button",
							{
								key: option.id,
								type: "button",
								role: "radio",
								"aria-checked": selected,
								style: {
									...settingsStyles.choiceCard,
									...(selected ? settingsStyles.choiceCardSelected : null)
								},
								onClick: () => update("questionMode", option.id)
							},
							h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey)),
							h("span", { style: settingsStyles.choiceDesc }, t(option.descKey))
						);
					})
				),
				h(
					"div",
					{ style: settingsStyles.card },
					soundRow("settings.sound.question", "settings.sound.questionDesc", "questionSound", "questionSoundEnabled", "questionSoundVolume", true)
				),
				h(
					"div",
					{ style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 } },
					h(
						"button",
						{ type: "button", style: settingsStyles.soundPreview, onClick: () => requestPreview("question") },
						t("settings.preview.question")
					)
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.section.floating")),
				h(
					"div",
					{ style: settingsStyles.card },
					h(
						"div",
						{ style: { ...settingsStyles.settingRow, borderTop: "none" } },
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("settings.floating.enabled")),
							h("span", { style: settingsStyles.hint }, t("settings.floating.enabledDesc"))
						),
						h(ToggleSwitch, {
							checked: settings.floatingEnabled === true,
							onChange: (value) => update("floatingEnabled", value)
						})
					),
					h(
						"div",
						{ style: settingsStyles.settingRow },
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("settings.floating.width")),
							h("span", { style: settingsStyles.hint }, t("settings.floating.widthDesc"))
						),
						h("input", {
							type: "number",
							min: 320,
							max: 900,
							step: 10,
							value: settings.floatingWidth ?? 480,
							style: settingsStyles.numberInput,
							onChange: (event) => {
								const next = Number(event.currentTarget.value);
								if (Number.isFinite(next)) {
									update("floatingWidth", Math.min(900, Math.max(320, Math.round(next))));
								}
							}
						})
					),
					h(
						"div",
						{
							style: {
								...settingsStyles.settingRow,
								flexDirection: "column",
								alignItems: "stretch"
							}
						},
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("settings.floating.condition"))
						),
						h(
							"div",
							{ style: settingsStyles.gridTwo, role: "radiogroup" },
							FLOATING_CONDITIONS.map((option) => {
								const selected = (settings.floatingCondition ?? "hidden") === option.id;
								return h(
									"button",
									{
										key: option.id,
										type: "button",
										role: "radio",
										"aria-checked": selected,
										style: {
											...settingsStyles.choiceCard,
											minHeight: 86,
											...(selected ? settingsStyles.choiceCardSelected : null)
										},
										onClick: () => update("floatingCondition", option.id)
									},
									h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey)),
									h("span", { style: settingsStyles.choiceDesc }, t(option.descKey))
								);
							})
						)
					),
					h(
						"div",
						{
							style: {
								...settingsStyles.settingRow,
								flexDirection: "column",
								alignItems: "stretch"
							}
						},
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("settings.floating.period")),
							h("span", { style: settingsStyles.hint }, t("settings.floating.periodRule"))
						),
						h(
							"div",
							{ style: settingsStyles.themeGrid, role: "radiogroup" },
							PERIOD_MODES.map((option) => {
								const selected = (settings.periodMode ?? "auto") === option.id;
								return h(
									"button",
									{
										key: option.id,
										type: "button",
										role: "radio",
										"aria-checked": selected,
										style: {
											...settingsStyles.choiceCard,
											minHeight: 80,
											...(selected ? settingsStyles.choiceCardSelected : null)
										},
										onClick: () => update("periodMode", option.id)
									},
									h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey)),
									h("span", { style: settingsStyles.choiceDesc }, t(option.descKey))
								);
							})
						)
					)
				),
				h(
					"details",
					{
						open: settings.advancedOpen === true,
						onToggle: (event) => {
							// React writes the open attribute on render, which fires toggle
							// again; only persist a real user change.
							const open = event.currentTarget.open;
							if (open !== (settings.advancedOpen === true)) update("advancedOpen", open);
						}
					},
					h(
						"summary",
						{
							style: {
								...settingsStyles.sectionTitle,
								cursor: "pointer",
								marginBottom: 10
							}
						},
						t("settings.advanced")
					),
					h(
						"div",
						{ style: settingsStyles.advancedCard },
						h(
							"div",
							{ style: { ...settingsStyles.settingRow, borderTop: "none" } },
							h(
								"span",
								{ style: settingsStyles.text },
								h("span", { style: settingsStyles.label }, t("settings.autoApprove")),
								h("span", { style: settingsStyles.hint }, t("settings.autoApproveDesc"))
							),
							h(ToggleSwitch, {
								checked: settings.autoApprove === true,
								onChange: (value) => update("autoApprove", value)
							})
						),
						h(
							"div",
							{ style: settingsStyles.group },
							h("div", { style: settingsStyles.groupTitle }, t("settings.autoApproveTypes")),
							autoTypes.map(([key, labelKey, hintKey], index) =>
								h(ToggleRow, {
									key,
									first: index === 0,
									label: t(labelKey),
									hint: t(hintKey),
									checked: settings[key] !== false,
									disabled: settings.autoApprove !== true,
									onChange: (value) => update(key, value)
								})
							)
						),
						h(
							"div",
							{ style: { ...settingsStyles.settingRow, flexDirection: "column", alignItems: "stretch" } },
							h("span", { style: settingsStyles.label }, t("settings.analysisMode")),
							h(
								"div",
								{ style: settingsStyles.themeGrid, role: "radiogroup" },
								ANALYSIS_OPTIONS.map((option) => {
									const selected = (settings.analysisMode ?? "ast") === option.id;
									return h(
										"button",
										{
											key: option.id,
											type: "button",
											role: "radio",
											"aria-checked": selected,
											style: {
												...settingsStyles.choiceCard,
												minHeight: 80,
												...(selected ? settingsStyles.choiceCardSelected : null)
											},
											onClick: () => update("analysisMode", option.id)
										},
										h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey)),
										h("span", { style: settingsStyles.choiceDesc }, t(option.descKey))
									);
								})
							)
						),
						h(
							"div",
							{ style: { ...settingsStyles.settingRow, flexDirection: "column", alignItems: "stretch" } },
							h(
								"div",
								{
									style: {
										display: "flex",
										alignItems: "center",
										justifyContent: "space-between",
										gap: 12
									}
								},
								h(
									"span",
									{ style: settingsStyles.text },
									h("span", { style: { ...settingsStyles.label, fontWeight: 600 } }, t("settings.enabled")),
									h("span", { style: settingsStyles.hint }, t("settings.enabledDesc"))
								),
								h(ToggleSwitch, {
									checked: settings.enabled,
									onChange: (value) => {
										if (!value) {
											setConfirmDisable(true);
											return;
										}
										update("enabled", value);
									}
								})
							)
						),
						h(
							"div",
							{ style: settingsStyles.group },
							h("div", { style: settingsStyles.groupTitle }, t("settings.types")),
							SETTINGS_ROWS.map(([key, labelKey, hintKey], index) =>
								h(ToggleRow, {
									key,
									first: index === 0,
									label: t(labelKey),
									hint: t(hintKey),
									checked: settings[key] === true,
									disabled: !settings.enabled,
									onChange: (value) => update(key, value)
								})
							)
						),
						h(
							"div",
							{ style: { display: "flex", flexDirection: "column", gap: 10, padding: "12px 0 4px" } },
							h("div", { style: settingsStyles.label }, t("settings.holiday.title")),
							h("div", { style: settingsStyles.hint }, t("settings.holiday.hint")),
							h(
								"div",
								{ style: { display: "flex", gap: 8, flexWrap: "wrap" } },
								h(
									"label",
									{ style: { ...settingsStyles.soundPreview, display: "inline-block" } },
									t("settings.holiday.import"),
									h("input", {
										type: "file",
										accept: ".dat,.txt,text/plain",
										style: { display: "none" },
										onChange: (event) => {
											const file = event.currentTarget.files?.[0];
											if (file) readHolidayFile(file);
										}
									})
								),
								h("button", { type: "button", style: settingsStyles.soundPreview, onClick: exportHoliday }, t("settings.holiday.export")),
								h("button", { type: "button", style: settingsStyles.soundPreview, onClick: resetHoliday }, t("settings.holiday.reset"))
							),
							holiday === null
								? h("div", { style: settingsStyles.hint }, t("settings.holiday.empty"))
								: h(
										"div",
										{ style: { display: "flex", flexDirection: "column", gap: 6 } },
										h("div", { style: settingsStyles.hint }, t("settings.holiday.preview").replace("{records}", String(holiday.records ?? 0))),
										(holiday.errors ?? []).length > 0
											? h("div", { style: { ...settingsStyles.hint, color: "#dc2626" } }, `${t("settings.holiday.errors")}: ${holiday.errors.map((error) => `${error.code} @${error.line}`).join(", ")}`)
											: null,
										h(
											"button",
											{ type: "button", disabled: !holiday.ok, style: settingsStyles.soundPreview, onClick: applyHoliday },
											t("settings.holiday.apply")
										)
									)
						)
					)
				),
				h(
					"div",
					{ style: settingsStyles.status },
					status || (!settings.enabled ? t("settings.off") : "")
				)
			);
		}

		/**
		 * Standalone settings page for app-operation approvals. Accent, light/dark
		 * and sound are independent from escalation approvals.
		 */
		function AppSettingsPage({ t }) {
			const [settings, setSettings] = useState(null);
			const [status, setStatus] = useState("");
			const settingsRef = useRef(null);
			const writeState = useRef({ running: false, dirty: false });
			const writeSeq = useRef(0);
			const applySettings = (next) => {
				settingsRef.current = next;
				setSettings(next);
			};
			const scheduleWrite = () => {
				const state = writeState.current;
				state.dirty = true;
				if (state.running) return;
				state.running = true;
				const drain = async () => {
					while (state.dirty) {
						state.dirty = false;
						const payload = settingsRef.current;
						const seq = (writeSeq.current += 1);
						try {
							const response = await fetch("/dsh-approval-popup/settings/set", {
								method: "POST",
								headers: { "content-type": "application/json" },
								body: JSON.stringify({ settings: payload })
							});
							const body = await response.json();
							if (!response.ok || body?.ok !== true) throw new Error("save failed");
							if (!state.dirty && seq === writeSeq.current) {
								applySettings(body.settings);
								setStatus(t("settings.saved"));
							}
						} catch {
							if (!state.dirty && seq === writeSeq.current) setStatus(t("settings.error"));
						}
					}
					state.running = false;
				};
				drain();
			};
			useEffect(() => {
				let stopped = false;
				fetch("/dsh-approval-popup/settings/get", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}"
				})
					.then((response) => response.json())
					.then((body) => {
						if (stopped) return;
						if (body?.ok === true) applySettings(body.settings);
						else setStatus(t("settings.error"));
					})
					.catch(() => {
						if (!stopped) setStatus(t("settings.error"));
					});
				return () => {
					stopped = true;
				};
			}, []);
			const update = (key, value) => {
				const current = settingsRef.current;
				if (current === null) return;
				applySettings({ ...current, [key]: value });
				setStatus(t("settings.saving"));
				scheduleWrite();
			};
			const previewSound = async (sound, volume) => {
				try {
					await fetch("/dsh-approval-popup/sound/preview", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ sound, volume })
					});
				} catch {
					// Preview is best effort.
				}
			};
			const requestPreviewApp = async () => {
				try {
					const response = await fetch("/dsh-approval-popup/preview", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ kind: "app" })
					});
					if (!response.ok) {
						setStatus(t("settings.preview.busy"));
						return;
					}
					setStatus("");
				} catch {
					setStatus(t("settings.preview.busy"));
				}
			};
			if (settings === null) {
				return h("div", { style: settingsStyles.root }, t("settings.loading"));
			}
			const appEnabled = settings.appApprovalEnabled !== false;
			const themeAccent = ACCENT_OPTIONS.find((option) => option.id === settings.accent) ?? ACCENT_OPTIONS[0];
			const accentChoices = [
				{ id: "theme", hex: themeAccent.hex, labelKey: "appPage.styleAccent.theme" },
				...ACCENT_OPTIONS
			];
			const themeChoices = [
				{ id: "follow", labelKey: "appPage.styleTheme.follow" },
				{ id: "light", labelKey: "appPage.styleTheme.light" },
				{ id: "dark", labelKey: "appPage.styleTheme.dark" }
			];
			return h(
				"div",
				{ style: settingsStyles.root },
				h("h3", { style: settingsStyles.title }, t("appPage.title")),
				h("p", { style: settingsStyles.desc }, t("appPage.desc")),
				h("p", { style: settingsStyles.hint }, t("settings.app.hint")),
				h("h4", { style: settingsStyles.sectionTitle }, t("settings.app.enabled")),
				h(
					"div",
					{ style: settingsStyles.card },
					h(
						"div",
						{ style: { ...settingsStyles.settingRow, borderTop: "none" } },
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("settings.app.enabled")),
							h("span", { style: settingsStyles.hint }, t("settings.app.enabledDesc"))
						),
						h(ToggleSwitch, {
							checked: appEnabled,
							onChange: (value) => update("appApprovalEnabled", value)
						})
					),
					h(
						"div",
						{ style: settingsStyles.settingRow },
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("settings.app.remember")),
							h("span", { style: settingsStyles.hint }, t("settings.app.rememberDesc"))
						),
						h(ToggleSwitch, {
							checked: settings.appApprovalRemember !== false,
							disabled: !appEnabled,
							onChange: (value) => update("appApprovalRemember", value)
						})
					)
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("appPage.style")),
				h(
					"div",
					{ style: settingsStyles.card },
					h(
						"div",
						{
							style: {
								...settingsStyles.settingRow,
								borderTop: "none",
								flexDirection: "column",
								alignItems: "stretch",
								gap: 8,
								opacity: appEnabled ? 1 : 0.55
							}
						},
						h(
							"span",
							{ style: settingsStyles.text },
							h("span", { style: settingsStyles.label }, t("appPage.styleAccent")),
							h("span", { style: settingsStyles.hint }, t("appPage.styleAccentDesc"))
						),
						h(
							"div",
							{ style: settingsStyles.swatchRow, role: "radiogroup" },
							accentChoices.map((option) => {
								const selected = (settings.appAccent ?? "theme") === option.id;
								return h(
									"button",
									{
										key: option.id,
										type: "button",
										role: "radio",
										"aria-checked": selected,
										disabled: !appEnabled,
										style: {
											...settingsStyles.swatch,
											...(selected ? settingsStyles.swatchSelected : null)
										},
										onClick: () => update("appAccent", option.id)
									},
									h("span", {
										style: {
											...settingsStyles.swatchDot,
											background: option.hex,
											...(option.id === "theme"
												? { backgroundImage: "linear-gradient(135deg, #fff 0 45%, #94a3b8 45% 55%, #fff 55% 100%)" }
												: null)
										}
									}),
									h("span", { style: settingsStyles.swatchLabel }, t(option.labelKey))
								);
							})
						),
						h(
							"span",
							{ style: { ...settingsStyles.label, marginTop: 8 } },
							t("appPage.styleTheme")
						),
						h(
							"div",
							{ style: settingsStyles.themeGrid, role: "radiogroup" },
							themeChoices.map((option) => {
								const selected = (settings.appTheme ?? "follow") === option.id;
								return h(
									"button",
									{
										key: option.id,
										type: "button",
										role: "radio",
										"aria-checked": selected,
										disabled: !appEnabled,
										style: {
											...settingsStyles.choiceCard,
											minHeight: 54,
											...(selected ? settingsStyles.choiceCardSelected : null)
										},
										onClick: () => update("appTheme", option.id)
									},
									h("span", { style: settingsStyles.choiceTitle }, t(option.labelKey))
								);
							})
						)
					),
					h(
						"div",
						{ style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 } },
						h(
							"button",
							{
								type: "button",
								disabled: !appEnabled,
								style: {
									...settingsStyles.soundPreview,
									...(!appEnabled ? { opacity: 0.55, cursor: "default" } : null)
								},
								onClick: requestPreviewApp
							},
							t("settings.app.preview")
						)
					)
				),
				h("h4", { style: settingsStyles.sectionTitle }, t("appPage.sound")),
				h(
					"div",
					{ style: settingsStyles.card },
					h(
						"div",
						{
							style: {
								...settingsStyles.settingRow,
								borderTop: "none",
								flexDirection: "column",
								alignItems: "stretch",
								gap: 10
							}
						},
						h(
							"div",
							{
								style: {
									display: "flex",
									alignItems: "center",
									justifyContent: "space-between",
									gap: 12
								}
							},
							h(
								"span",
								{ style: settingsStyles.text },
								h("span", { style: settingsStyles.label }, t("appPage.sound")),
								h("span", { style: settingsStyles.hint }, t("appPage.soundDesc"))
							),
							h(ToggleSwitch, {
								checked: settings.appSoundEnabled !== false,
								onChange: (value) => update("appSoundEnabled", value)
							})
						),
						h(SoundPicker, {
							t,
							value: settings.appSound ?? "rise",
							volume: settings.appSoundVolume ?? 50,
							disabled: !appEnabled || settings.appSoundEnabled === false,
							onChange: (value) => update("appSound", value),
							onVolume: (value) =>
								update("appSoundVolume", Math.min(100, Math.max(0, Math.round(value)))),
							onPreview: previewSound
						})
					)
				),
				h("p", { style: settingsStyles.hint }, t("appPage.save")),
				h("div", { style: settingsStyles.status }, status)
			);
		}

		const panelStyles = {
			overlay: {
				position: "fixed",
				inset: 0,
				zIndex: 11000,
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				padding: 16,
				background: "rgba(15, 23, 42, 0.55)",
				backdropFilter: "blur(3px)"
			},
			card: {
				display: "flex",
				flexDirection: "column",
				width: "min(96vw, 820px)",
				maxHeight: "min(88vh, 860px)",
				borderRadius: 16,
				border: "1px solid var(--dsw-alias-border-l2)",
				background: "var(--dsw-alias-bg-layer-1)",
				boxShadow: "0 24px 60px rgba(0, 0, 0, 0.28)",
				overflow: "hidden"
			},
			header: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12,
				padding: "12px 16px",
				borderBottom: "1px solid var(--dsw-alias-border-l2)"
			},
			title: { fontSize: 14, fontWeight: 600, color: "var(--dsw-alias-label-primary)" },
			close: {
				border: "none",
				background: "transparent",
				color: "var(--dsw-alias-label-secondary)",
				fontSize: 18,
				lineHeight: "20px",
				cursor: "pointer",
				padding: "0 4px"
			},
			body: { padding: 16, overflowY: "auto" }
		};

		/** The floating overlay's menu opens the approval settings in-app. */
		function SettingsPanel({ t, onClose }) {
			useEffect(() => {
				const onKeyDown = (event) => {
					if (event.key === "Escape") {
						event.stopPropagation();
						onClose();
					}
				};
				window.addEventListener("keydown", onKeyDown, true);
				return () => window.removeEventListener("keydown", onKeyDown, true);
			}, [onClose]);
			return h(
				"div",
				{
					style: panelStyles.overlay,
					onClick: (event) => {
						if (event.target === event.currentTarget) onClose();
					}
				},
				h(
					"div",
					{ style: panelStyles.card, role: "dialog", "aria-modal": "true", "aria-label": t("settings.title") },
					h(
						"div",
						{ style: panelStyles.header },
						h("span", { style: panelStyles.title }, t("settings.title")),
						h(
							"button",
							{ type: "button", style: panelStyles.close, onClick: onClose, "aria-label": t("settings.closePanel") },
							"×"
						)
					),
					h("div", { style: panelStyles.body }, h(SettingsPage, { t }))
				)
			);
		}

		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "approval-popup: dictionaries");
			const t = ctx.locale.bind(NS);
			ctx.slots.inject("shell.overlay", () =>
				ctx.slots.register(
					{ name: "shell.overlay", id: "approval-popup", order: 1000, locale: NS },
					ApprovalLayer
				)
			);
			ctx.slots.inject("settings.section", () =>
				ctx.slots.register(
					{
						name: "settings.section",
						id: "approval-popup",
						order: 2,
						label: () => t("settings.title"),
						locale: NS
					},
					SettingsPage
				)
			);
			ctx.slots.inject("settings.section", () =>
				ctx.slots.register(
					{
						name: "settings.section",
						id: "approval-popup-app",
						order: 3,
						label: () => t("appPage.title"),
						locale: NS
					},
					AppSettingsPage
				)
			);
		}

		exports.name = "dsh-approval-popup";
		exports.inject = ["slots", "locale"];
		exports.apply = apply;
		return module.exports;
	}
});
