/**
 * dsh-approval-popup — host approval owner.
 *
 * A single pending approval is owned by the host, so the in-app modal and the
 * native Windows dialog can answer the same request exactly once. The browser
 * polls a loopback-only bridge; the native dialog is opened when the poll says
 * the app is hidden.
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { translateShell } from './shell-translate.js';
import { analyzeWithAgent } from './agent-analyze.js';
import { periodLabel } from './period.js';
import { formatHolidayFile, parseHolidayFile, recordsToCalendar } from './holiday-file.js';

export const name = 'dsh-approval-popup';
export const inject = ['webServer'];

const DIALOG_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'dialog.ps1');
const NOTIFY_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'notify.ps1');
const OVERLAY_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'overlay.ps1');
const SOUND_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'play-sound.ps1');
const SOUND_DIR = join(dirname(fileURLToPath(import.meta.url)), 'sounds');
const ANALYZE_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'analyze.ps1');
const POWERSHELL = join(
  process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);
const ROUTE = '/dsh-approval-popup';
const OUTCOMES = new Set(['allowed-once', 'rejected']);
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const SETTINGS_DIR = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'dsh-approval-popup');
const SETTINGS_FILE = join(SETTINGS_DIR, 'settings.json');
const APPROVAL_LOG = join(SETTINGS_DIR, 'approvals.log');
const FLOATING_STATE = join(SETTINGS_DIR, 'floating.json');
const FLOATING_SIZE = join(SETTINGS_DIR, 'floating-size.json');
const OVERLAY_COMMAND = join(SETTINGS_DIR, 'overlay-command.json');
const BALANCE_CACHE = join(SETTINGS_DIR, 'balance.json');
const HOLIDAY_STORE = join(SETTINGS_DIR, 'holidays.json');
const OVERLAY_PID = join(SETTINGS_DIR, 'overlay.pid');
const CATEGORY_KEYS = ['delete', 'registry', 'systemFiles', 'permissions', 'disk', 'dynamic', 'outbound', 'process'];
const SETTINGS_KEYS = [
  'enabled',
  'floatingEnabled',
  'normalSoundEnabled',
  'highRiskSoundEnabled',
  'questionSoundEnabled',
  'appSoundEnabled',
  'autoApprove',
  'autoApproveReadOnly',
  'autoApproveGit',
  'autoApproveNavigation',
  'advancedOpen',
  'appApprovalEnabled',
  'appApprovalRemember',
  ...CATEGORY_KEYS
];
const OUTSIDE_VALUES = new Set(['off', 'notification', 'window']);
const THEME_VALUES = new Set(['system', 'light', 'dark']);
const APP_ACCENT_VALUES = new Set(['theme', 'deepBlue', 'skyBlue', 'emerald', 'amber']);
const APP_THEME_VALUES = new Set(['follow', 'light', 'dark']);
const QUESTION_MODES = new Set(['off', 'bubble']);
const FLOATING_CONDITIONS = new Set(['hidden', 'always']);
const PERIOD_MODES = new Set(['auto', 'peak', 'offpeak']);
const SOUND_FILES = Object.freeze({
  chime: 'chime.wav',
  rise: 'rise.wav',
  soft: 'soft.wav',
  low: 'low.wav',
  alert: 'alert.wav'
});
const SOUND_VALUES = new Set(Object.keys(SOUND_FILES));

const ACCENT_OPTIONS = Object.freeze({
  deepBlue: { hex: '#1D4ED8', text: '#FFFFFF' },
  skyBlue: { hex: '#0EA5E9', text: '#FFFFFF' },
  emerald: { hex: '#059669', text: '#FFFFFF' },
  amber: { hex: '#D97706', text: '#111827' }
});
const HIGH_RISK_ACCENT = Object.freeze({
  id: 'alertRed',
  hex: '#DC2626',
  text: '#FFFFFF'
});

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  delete: true,
  registry: true,
  systemFiles: true,
  permissions: true,
  disk: true,
  dynamic: true,
  outbound: true,
  process: true,
  autoApprove: false,
  autoApproveReadOnly: true,
  autoApproveGit: true,
  autoApproveNavigation: true,
  advancedOpen: false,
  analysisMode: 'ast',
  theme: 'system',
  questionMode: 'bubble',
  floatingEnabled: true,
  floatingDefaultV2: true,
  floatingWidth: 480,
  floatingCondition: 'hidden',
  periodMode: 'auto',
  accent: 'deepBlue',
  outside: 'notification',
  normalSound: 'chime',
  highRiskSound: 'rise',
  questionSound: 'soft',
  normalSoundVolume: 50,
  highRiskSoundVolume: 50,
  questionSoundVolume: 50,
  soundVolumeV2: true,
  normalSoundEnabled: true,
  highRiskSoundEnabled: true,
  questionSoundEnabled: true,
  appSound: 'rise',
  appSoundVolume: 50,
  appSoundEnabled: true,
  appAccent: 'theme',
  appTheme: 'follow',
  appApprovalEnabled: true,
  appApprovalRemember: true
});

function loadSettings() {
  try {
    const stored = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'));
    const settings = { ...DEFAULT_SETTINGS };
    for (const key of SETTINGS_KEYS) {
      if (typeof stored?.[key] === 'boolean') settings[key] = stored[key];
    }
    if (typeof stored?.accent === 'string' && ACCENT_OPTIONS[stored.accent] !== undefined) {
      settings.accent = stored.accent;
    }
    if (typeof stored?.outside === 'string' && OUTSIDE_VALUES.has(stored.outside)) {
      settings.outside = stored.outside;
    }
    if (typeof stored?.theme === 'string' && THEME_VALUES.has(stored.theme)) {
      settings.theme = stored.theme;
    }
    if (typeof stored?.questionMode === 'string' && QUESTION_MODES.has(stored.questionMode)) {
      settings.questionMode = stored.questionMode;
    } else if (stored?.questionNotify === false) {
      settings.questionMode = 'off';
    }
    if (Number.isFinite(stored?.floatingWidth)) {
      settings.floatingWidth = Math.min(900, Math.max(320, Math.round(stored.floatingWidth)));
    }
    if (typeof stored?.floatingCondition === 'string' && FLOATING_CONDITIONS.has(stored.floatingCondition)) {
      settings.floatingCondition = stored.floatingCondition;
    }
    if (typeof stored?.periodMode === 'string' && PERIOD_MODES.has(stored.periodMode)) {
      settings.periodMode = stored.periodMode;
    }
    if (stored?.analysisMode === 'ast' || stored?.analysisMode === 'agent' || stored?.analysisMode === 'both') {
      settings.analysisMode = stored.analysisMode;
    }
    for (const key of ['normalSound', 'highRiskSound', 'questionSound', 'appSound']) {
      if (typeof stored?.[key] === 'string' && SOUND_VALUES.has(stored[key])) settings[key] = stored[key];
    }
    const volumeV2 = stored?.soundVolumeV2 === true;
    for (const key of ['normalSoundVolume', 'highRiskSoundVolume', 'questionSoundVolume', 'appSoundVolume']) {
      if (Number.isFinite(Number(stored?.[key]))) {
        const raw = Math.min(100, Math.max(0, Math.round(Number(stored[key]))));
        settings[key] = volumeV2 ? raw : Math.min(100, raw * 10);
      }
    }
    if (typeof stored?.appAccent === 'string' && APP_ACCENT_VALUES.has(stored.appAccent)) {
      settings.appAccent = stored.appAccent;
    }
    if (typeof stored?.appTheme === 'string' && APP_THEME_VALUES.has(stored.appTheme)) {
      settings.appTheme = stored.appTheme;
    }
    settings.soundVolumeV2 = true;
    if (stored !== undefined && stored.floatingDefaultV2 !== true) {
      settings.floatingEnabled = true;
      settings.floatingDefaultV2 = true;
    }
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(candidate) {
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of SETTINGS_KEYS) {
    if (typeof candidate?.[key] === 'boolean') settings[key] = candidate[key];
  }
  if (typeof candidate?.accent === 'string' && ACCENT_OPTIONS[candidate.accent] !== undefined) {
    settings.accent = candidate.accent;
  }
  if (typeof candidate?.outside === 'string' && OUTSIDE_VALUES.has(candidate.outside)) {
    settings.outside = candidate.outside;
  }
  if (typeof candidate?.theme === 'string' && THEME_VALUES.has(candidate.theme)) {
    settings.theme = candidate.theme;
  }
  if (typeof candidate?.questionMode === 'string' && QUESTION_MODES.has(candidate.questionMode)) {
    settings.questionMode = candidate.questionMode;
  }
  if (Number.isFinite(candidate?.floatingWidth)) {
    settings.floatingWidth = Math.min(900, Math.max(320, Math.round(candidate.floatingWidth)));
  }
  if (typeof candidate?.floatingCondition === 'string' && FLOATING_CONDITIONS.has(candidate.floatingCondition)) {
    settings.floatingCondition = candidate.floatingCondition;
  }
  if (typeof candidate?.periodMode === 'string' && PERIOD_MODES.has(candidate.periodMode)) {
    settings.periodMode = candidate.periodMode;
  }
  for (const key of ['normalSound', 'highRiskSound', 'questionSound', 'appSound']) {
    if (typeof candidate?.[key] === 'string' && SOUND_VALUES.has(candidate[key])) settings[key] = candidate[key];
  }
  for (const key of ['normalSoundVolume', 'highRiskSoundVolume', 'questionSoundVolume', 'appSoundVolume']) {
    if (Number.isFinite(Number(candidate?.[key]))) {
      settings[key] = Math.min(100, Math.max(0, Math.round(Number(candidate[key]))));
    }
  }
  if (typeof candidate?.appAccent === 'string' && APP_ACCENT_VALUES.has(candidate.appAccent)) {
    settings.appAccent = candidate.appAccent;
  }
  if (typeof candidate?.appTheme === 'string' && APP_THEME_VALUES.has(candidate.appTheme)) {
    settings.appTheme = candidate.appTheme;
  }
  if (candidate?.analysisMode === 'ast' || candidate?.analysisMode === 'agent' || candidate?.analysisMode === 'both') {
    settings.analysisMode = candidate.analysisMode;
  }
  settings.soundVolumeV2 = true;
  settings.floatingDefaultV2 = true;
  mkdirSync(SETTINGS_DIR, { recursive: true });
  writeFileSync(SETTINGS_FILE, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  return settings;
}

function logApproval(sessionId, callId, toolName, level = 'normal', channel = 'ast', agent = false) {
  try {
    mkdirSync(SETTINGS_DIR, { recursive: true });
    appendFileSync(
      APPROVAL_LOG,
      `${JSON.stringify({
        ts: new Date().toISOString(),
        sessionId,
        callId,
        tool: toolName,
        level,
        channel,
        agent
      })}\n`,
      'utf8'
    );
  } catch {
    // Logging must never block or fail an approval.
  }
}

const COPY = {
  zh: {
    title: 'DeepSeek Harness · 权限提升请求',
    header: '模型请求以更高权限执行本次操作。批准仅对这一次调用生效。',
    reasonLabel: '申请说明',
    toolLabel: '发起工具：',
    conversation: '对话',
    workspace: '工作区',
    allow: '允许一次',
    reject: '拒绝',
    highRisk: '高危请求',
    highRiskHint: '高危请求：请用鼠标点击「允许一次」。',
    notifyTitle: '权限审批待处理',
    notifyHint: '点击返回 DeepSeek Harness',
    questionNotifyTitle: '需要你的回答',
    questionNotifyHint: '点击返回 DeepSeek Harness 回答',
    hint: '请点击「允许一次」或「拒绝」',
    addReason: '填写拒绝理由',
    hideReason: '收起拒绝理由',
    reasonPlaceholder: '可选，告诉 Agent 为什么拒绝',
    addCommand: '查看原始命令',
    hideCommand: '收起原始命令',
    fallbackReason: '工具请求越权执行本次操作。',
    appTitle: '操作应用请求',
    appLead: '模型请求使用自动电脑操作访问以下应用。允许后，它可以在本次会话中查看并控制该应用。',
    appQuestion: '允许智能体操作此应用吗？',
    appDetail: '允许后，智能体将能够查看并操作此应用。',
    appAllow: '本会话允许',
    appRemember: '记住对此应用的选择',
    appTool: '自动电脑操作',
    appLabel: '应用'
  },
  en: {
    title: 'DeepSeek Harness · Permission escalation',
    header: 'The model wants to run this operation with wider permissions. Approval applies to this one call only.',
    reasonLabel: 'Reason',
    toolLabel: 'Requested by: ',
    conversation: 'Conversation',
    workspace: 'Workspace',
    allow: 'Allow once',
    reject: 'Reject',
    highRisk: 'HIGH RISK',
    highRiskHint: 'High-risk: use the mouse to click Allow once.',
    notifyTitle: 'Approval waiting',
    notifyHint: 'Click to return to DeepSeek Harness',
    questionNotifyTitle: 'Your answer is needed',
    questionNotifyHint: 'Click to return to DeepSeek Harness to answer',
    hint: 'Choose Allow once or Reject',
    addReason: 'Add rejection reason',
    hideReason: 'Hide reason',
    reasonPlaceholder: 'Optional: tell the Agent why you reject',
    addCommand: 'Show raw command',
    hideCommand: 'Hide raw command',
    fallbackReason: 'A tool requests privileged execution for this operation.',
    appTitle: 'App access request',
    appLead: 'The model wants to use computer control to access this application. If allowed, it can view and operate the app for this session.',
    appQuestion: 'Allow the agent to control this application?',
    appDetail: 'Once allowed, the agent can view and operate this app.',
    appAllow: 'Allow for this session',
    appRemember: 'Remember this choice for this app',
    appTool: 'computer use',
    appLabel: 'Application'
  }
};

let nextKey = 0;
const pending = new Map();
let previewEntry = null;
let previewQuestion = null;
let previewCounter = 0;
let lastOverlaySeq = 0;
let openSettingsSeq = 0;
let overlayDismissed = false;
const hostStartedAt = Date.now();
const questionNotified = new Set();
const sessions = new Map();
let nativeOwner = null;
let overlayChild = null;
let overlayHeartbeat = null;
let disposed = false;
let floatingWriteTimer = null;
let balance = null;
let balanceFetchedAt = 0;
try {
  const cached = JSON.parse(readFileSync(BALANCE_CACHE, 'utf8'));
  if (Number.isFinite(Number(cached?.amount)) && typeof cached?.currency === 'string') {
    balance = { currency: cached.currency, amount: Number(cached.amount), at: Number(cached.at) || 0 };
    balanceFetchedAt = Number(cached.at) || 0;
  }
} catch {
  // No cached balance yet.
}
let balanceInFlight = false;
let appVisible = true;
let appOrigin = '';

function prefersChinese() {
  const locale =
    process.env.DSH_UI_LOCALE ??
    process.env.LC_ALL ??
    process.env.LC_MESSAGES ??
    process.env.LANG ??
    Intl.DateTimeFormat().resolvedOptions().locale ??
    '';
  return /^zh(?:[-_]|$)/i.test(locale);
}

function localized(value, lang) {
  if (typeof value === 'string') return value;
  if (value !== null && typeof value === 'object') {
    const picked = lang === 'zh' ? (value.zh ?? value.en) : (value.en ?? value.zh);
    return typeof picked === 'string' ? picked : '';
  }
  return '';
}

/** Appearance for app-operation approvals: independent accent/theme settings. */
function appAccentFor(settings) {
  const id = settings.appAccent === undefined || settings.appAccent === 'theme' ? settings.accent : settings.appAccent;
  return { id, ...(ACCENT_OPTIONS[id] ?? ACCENT_OPTIONS.deepBlue) };
}

function appThemeFor(settings) {
  return settings.appTheme === 'light' || settings.appTheme === 'dark' ? settings.appTheme : settings.theme;
}

const HIGH_RISK_PATTERNS = {
  delete: [
    /\b(?:rm|del|delete|remove|erase|unlink|rmdir|rd|deltree|truncate|purge)\b/i,
    /\brobocopy\b[\s\S]*?\/(?:mir|purge)\b/i,
    /\bgit\s+clean\b[\s\S]*?\s-[a-z]*f[a-z]*/i,
    /\b(?:rd|rmdir)\s+\/s\b/i,
    /\b(?:del|erase)\s+\/f\b/i,
    /\bfind\b[\s\S]*?\s-delete\b/i,
    /(?:删除|移除|清空|抹除|销毁)/
  ],
  registry: [/\b(?:reg|regedit|registry)\b|HKEY_|HKLM|HKCU|HKCR|注册表/i],
  systemFiles: [
    /system32|[\\/]windows[\\/]|Program Files|ProgramData|boot\.ini|ntoskrnl|system\s+file|系统文件/i
  ],
  permissions: [/takeown|icacls|chmod|chown|attrib/i],
  disk: [
    /diskpart[\s\S]*?\b(?:clean|format)\b|format\s+[a-z]:|cipher\s+\/w|shutdown|services\.msc|bcdedit|\bsc\s+(?:delete|config)\b/i
  ],
  dynamic: [/\b(?:invoke-expression|iex)\b/i]
};

const PROSE_ARGS = new Set([
  'justification',
  'description',
  'reason',
  'displayReason',
  'prompt',
  'explanation'
]);

/** Flatten the actual tool-call arguments, excluding prose fields. */
function commandTextOf(argumentsValue) {
  let parsed = argumentsValue;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return parsed;
    }
  }
  const values = [];
  const walk = (value) => {
    if (typeof value === 'string') {
      values.push(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (PROSE_ARGS.has(key)) continue;
        walk(child);
      }
    }
  };
  walk(parsed);
  return values.join('\n');
}

/** Find the tool-call event matching the approval's callId. */
function toolCallFor(session, callId) {
  if (!session || typeof session.eventAt !== 'function' || typeof callId !== 'string') return null;
  const last = Number(session.seq ?? 0);
  for (let seq = last - 1; seq >= 0; seq -= 1) {
    let event;
    try {
      event = session.eventAt(seq);
    } catch {
      break;
    }
    if (event?.type !== 'tool/call') continue;
    const data = event.data;
    if (data?.callId !== callId) continue;
    let parsed = data.arguments;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        // Keep the raw string; the fallback text scan still sees it.
      }
    }
    return { name: data.name, args: parsed };
  }
  return null;
}

/** Parse a PowerShell command with the real PowerShell AST and classify it semantically. */
function analyzePowerShellSync(command) {
  if (typeof command !== 'string' || command.trim() === '' || !existsSync(ANALYZE_SCRIPT)) return null;
  let directory;
  try {
    directory = mkdtempSync(join(tmpdir(), 'dsh-analyze-'));
    const inputPath = join(directory, 'input.json');
    const outputPath = join(directory, 'output.json');
    writeFileSync(inputPath, JSON.stringify({ command }), 'utf8');
    // File-based payload/output avoids named-pipe restrictions in confined hosts.
    execFileSync(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ANALYZE_SCRIPT],
      {
        env: { ...process.env, DSH_ANALYZE_INPUT: inputPath, DSH_ANALYZE_OUTPUT: outputPath },
        timeout: 2_500,
        windowsHide: true,
        stdio: 'ignore'
      }
    );
    const result = JSON.parse(readFileSync(outputPath, 'utf8').replace(/^\uFEFF/, ''));
    const verdict = result?.verdict === 'safe' || result?.verdict === 'high' ? result.verdict : 'unknown';
    return {
      verdict,
      highRisk: verdict !== 'safe',
      reasons: Array.isArray(result?.reasons) ? result.reasons : [],
      categories: Array.isArray(result?.categories) ? result.categories : []
    };
  } catch {
    return null;
  } finally {
    if (directory !== undefined) {
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup.
      }
    }
  }
}

const SHELL_LANGUAGES = Object.freeze({
  pwsh: 'powershell',
  powershell: 'powershell',
  cmd: 'cmd',
  bash: 'bash',
  sh: 'bash',
  zsh: 'bash',
  dash: 'bash',
  ksh: 'bash',
  fish: 'bash'
});

/**
 * Analyse one privileged command with the PowerShell AST. Every shell language
 * is first translated to PowerShell; anything that cannot be parsed or
 * classified is `unknown`, which callers treat as high risk.
 */
function analyzeCommand(toolName, command) {
  const language = SHELL_LANGUAGES[String(toolName ?? '').replace(/\.exe$/i, '').toLowerCase()];
  if (language === undefined) {
    return { verdict: 'unknown', reasons: ['no analyzable command language'], categories: ['dynamic'] };
  }
  if (typeof command !== 'string' || command.trim() === '') {
    return { verdict: 'unknown', reasons: ['no analyzable command text'], categories: ['dynamic'] };
  }
  let text = command;
  if (language !== 'powershell') {
    const translated = translateShell(command, language);
    if (!translated.ok || translated.text.trim() === '') {
      return { verdict: 'unknown', reasons: ['command translation failed'], categories: ['dynamic'] };
    }
    text = translated.text;
  }
  const result = analyzePowerShellSync(text);
  if (result === null) {
    return { verdict: 'unknown', reasons: ['analyzer unavailable'], categories: ['dynamic'] };
  }
  return result;
}

function isHighRisk(request, reason, commandText = '', settings = DEFAULT_SETTINGS) {
  if (!settings.enabled) return false;
  // Detection is based on the actual tool-call arguments. Only when the call
  // cannot be resolved do we fall back to the human-readable approval reason.
  const text = [request?.toolName, commandText || reason]
    .filter((value) => typeof value === 'string')
    .join('\n');
  return Object.entries(HIGH_RISK_PATTERNS).some(
    ([category, patterns]) => settings[category] !== false && patterns.some((pattern) => pattern.test(text))
  );
}

function sessionDisplayFor(session, fallbackId) {
  const sessionId = session?.id ?? fallbackId ?? 'unknown';
  // Titles and the session's working directory live in the durable projection
  // cache. Read them so the in-app and native dialogs can name the conversation
  // instead of showing a raw session id.
  let cachedTitle;
  let cachedCwd;
  try {
    const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh');
    const cached = JSON.parse(
      readFileSync(join(dshHome, 'storages', 'session_projcache', 'sessions', `${sessionId}.json`), 'utf8')
    );
    cachedTitle = cached?.record?.rows?.title?.val;
    cachedCwd = cached?.record?.identity?.cwd;
  } catch {
    // No cache yet (new session) or a different storage layout; use fallbacks.
  }

  const title = session?.title ?? session?.projections?.title ?? cachedTitle ?? sessionId;
  const candidateWorkspace = session?.workspace ?? session?.cwd;
  const workspace =
    (typeof candidateWorkspace === 'string'
      ? candidateWorkspace
      : candidateWorkspace?.path ?? candidateWorkspace?.root) ??
    cachedCwd ??
    process.cwd();
  return { sessionId, title, workspace };
}

function metaFor(request) {
  const session = request?.agent?.session;
  const { sessionId, title, workspace } = sessionDisplayFor(session, request?.agent?.id);
  const lang = prefersChinese() ? 'zh' : 'en';
  const copy = COPY[lang];
  const reason =
    localized(request?.displayReason, lang) ||
    (typeof request?.reason === 'string' && request.reason !== '' ? request.reason : '') ||
    copy.fallbackReason;
  const settings = loadSettings();
  const call = toolCallFor(session, request?.callId);
  const commandText = call === null ? '' : commandTextOf(call.args);
  const toolName = String(call?.name ?? request?.toolName ?? 'unknown');
  const command = typeof call?.args?.command === 'string' ? call.args.command : '';
  let semantic = null;
  let highRisk = false;
  if (settings.enabled) {
    semantic = analyzeCommand(toolName, command);
    if (semantic.verdict === 'safe') {
      highRisk = false;
    } else if (semantic.verdict === 'high') {
      const categories =
        semantic.categories.length > 0
          ? semantic.categories
          : CATEGORY_KEYS;
      highRisk = categories.some((category) => settings[category] === true);
    } else {
      // Fail safe: anything the analyzer could not prove safe is high risk,
      // independent of the per-category switches.
      highRisk = true;
    }
  }
  const callId = String(request?.callId ?? 'unknown');
  const accent = highRisk
    ? { ...HIGH_RISK_ACCENT }
    : { id: settings.accent, ...(ACCENT_OPTIONS[settings.accent] ?? ACCENT_OPTIONS.deepBlue) };
  return {
    lang,
    sessionId: String(sessionId),
    title: String(title),
    workspace: String(workspace),
    toolName,
    reason,
    commandText,
    highRisk,
    verdict: semantic === null ? null : semantic.verdict,
    analysisMode: settings.analysisMode,
    accent,
    outside: settings.outside,
    theme: settings.theme
  };
}

function publicPending(entry) {
  const value = {
    key: entry.key,
    kind: entry.kind === 'app' ? 'app' : 'approval',
    sessionId: entry.sessionId,
    title: entry.title,
    workspace: entry.workspace,
    toolName: entry.toolName,
    reason: entry.reason,
    displayReason: entry.displayReason,
    command: entry.commandText,
    highRisk: entry.highRisk === true,
    agentReason: entry.agentReason,
    agentChecked: entry.agentChecked === true,
    accent: entry.accent,
    theme: entry.theme,
    preview: entry.preview === true
  };
  if (entry.kind === 'app') {
    value.appName = entry.appName;
    value.appQuestion = entry.appQuestion;
    value.appDetail = entry.appDetail;
    value.appAllow = entry.allowText ?? '';
    value.appRemember = entry.rememberAllowed === true && entry.preview !== true;
  }
  return value;
}

/**
 * Tear down the single active preview. Every surface of a preview closes
 * together: dismissing the in-app card closes the native window or the bubble,
 * and closing either outside surface removes the in-app card.
 */
function dismissPreview() {
  const entry = previewEntry;
  if (entry === null) return;
  previewEntry = null;
  if (entry.native !== null) {
    try {
      entry.native.cancel();
    } catch {}
  }
  if (entry.notification !== null) {
    try {
      entry.notification.kill();
    } catch {}
  }
}

/** One preview at a time: a real approval, an open preview, or a question bubble. */
function previewBusy() {
  if (previewEntry !== null) return true;
  if (previewQuestion !== null) return true;
  return [...pending.values()].some((entry) => !entry.settled);
}

/**
 * Build a preview that mirrors the user's configured surfaces: the in-app modal
 * always, plus the system notification or the native window when that strategy
 * is selected. The question reminder has no in-app surface, so its preview only
 * shows the bubble.
 */
function createPreview(kind) {
  if (previewBusy()) return null;
  const settings = loadSettings();
  const lang = prefersChinese() ? 'zh' : 'en';
  if (kind === 'question') {
    if (settings.questionMode === 'off') return { skipped: 'questionOff' };
    const child = spawnQuestionBubble(
      '预览：Agent 想问你一个问题',
      ACCENT_OPTIONS[settings.accent] ?? ACCENT_OPTIONS.deepBlue,
      COPY[lang]
    );
    if (child === null) return { skipped: 'questionOff' };
    previewQuestion = child;
    const release = () => {
      if (previewQuestion === child) previewQuestion = null;
    };
    child.once('close', release);
    child.once('error', release);
    return { skipped: null };
  }
  const highRisk = kind === 'highRisk';
  if (kind === 'app') {
    const copy = COPY[lang];
    const appName = lang === 'zh' ? '记事本' : 'Notepad';
    previewEntry = {
      key: `preview-${++previewCounter}`,
      preview: true,
      kind: 'app',
      lang,
      highRisk: false,
      sessionId: 'preview',
      title: lang === 'zh' ? '示例会话' : 'Example conversation',
      workspace: lang === 'zh' ? '预览模式' : 'Preview mode',
      toolName: copy.appTool,
      reason: copy.appQuestion,
      commandText: '',
      displayReason: '',
      accent: appAccentFor(settings),
      theme: appThemeFor(settings),
      outside: settings.outside,
      origin: appOrigin,
      notified: false,
      notification: null,
      native: null,
      settled: false,
      appName,
      appQuestion: copy.appQuestion,
      appDetail: copy.appDetail,
      allowText: copy.appAllow,
      rejectText: copy.reject,
      dialogTitle: copy.appTitle,
      header: copy.appLead,
      reasonLabel: copy.appLabel,
      dialogReason: `${appName}\n\n${copy.appQuestion}\n\n${copy.appDetail}`,
      rememberAllowed: false,
      rememberApprove: null,
      rememberReject: null
    };
  } else {
    previewEntry = {
      key: `preview-${++previewCounter}`,
      preview: true,
      lang,
      highRisk,
      sessionId: 'preview',
      title: highRisk ? '高危提醒预览' : '常规提醒预览',
      workspace: '预览模式',
      toolName: highRisk ? 'pwsh' : 'Get-ChildItem',
      reason: highRisk ? '预览：删除工作区外文件（示例）' : '预览：列出工作区文件（示例）',
      commandText: highRisk ? 'Remove-Item "C:\\Temp\\example.txt" -Force' : 'Get-ChildItem -Path .',
      displayReason: '',
      accent: highRisk ? HIGH_RISK_ACCENT : ACCENT_OPTIONS[settings.accent] ?? ACCENT_OPTIONS.deepBlue,
      theme: settings.theme,
      origin: appOrigin,
      notified: false,
      notification: null,
      native: null,
      settled: false
    };
  }
  const opened = previewEntry;
  if (settings.outside === 'window') {
    const dialog = showDialog(opened);
    opened.native = dialog;
    dialog.promise.then(() => {
      if (opened.native === dialog) opened.native = null;
      // Closing the native window also closes the in-app card.
      if (previewEntry === opened) dismissPreview();
    });
  } else if (settings.outside === 'notification') {
    showNotification(opened);
  }
  return { skipped: null };
}

/** Send a rejection reason as a user-role interjection (never a bare string). */
function steerRejectionReason(agent, reason) {
  if (typeof reason !== 'string' || reason.trim() === '') return;
  // The same path as typing into the composer mid-run. `steer()` wakes the
  // agent and lands in the next admitted step; it takes a message object,
  // never a bare string — a string breaks the inbox projection when the
  // session is reloaded.
  const text = `用户拒绝了本次操作，理由：${reason.trim().slice(0, 500)}`;
  const message = {
    role: 'user',
    id: randomUUID(),
    content: [{ type: 'text', text }],
    source: { kind: 'user' }
  };
  try {
    if (typeof agent?.steer === 'function') agent.steer(message);
    else if (typeof agent?.inject === 'function') agent.inject(message);
  } catch {
    // Interjection is best effort; the rejection itself must still complete.
  }
}

function settle(entry, outcome, reason = '') {
  if (entry.settled) return;
  entry.settled = true;
  if (outcome === 'rejected') steerRejectionReason(entry.agent, reason);
  if (entry.native !== null) {
    try {
      entry.native.cancel();
    } catch {
      // Already closed.
    }
    entry.native = null;
  }
  if (nativeOwner === entry) nativeOwner = null;
  entry.resolve(outcome);
  scheduleFloatingWrite();
}

function showDialog(entry) {
  const handle = { cancel: () => {} };
  const promise = new Promise((resolve) => {
    if (!existsSync(POWERSHELL) || !existsSync(DIALOG_SCRIPT)) {
      resolve({ kind: 'unavailable' });
      return;
    }
    let directory;
    try {
      directory = mkdtempSync(join(tmpdir(), 'dsh-approval-'));
      const payloadPath = join(directory, 'payload.json');
      const copy = COPY[entry.lang];
      const context = [
        `${copy.conversation}: ${entry.title}`,
        `${copy.workspace}: ${entry.workspace}`,
        `${copy.toolLabel}${entry.toolName}`,
        '',
        entry.reason
      ].join('\n');
      const dialogReason = typeof entry.dialogReason === 'string' ? entry.dialogReason : context;
      const dialogTitle = typeof entry.dialogTitle === 'string' ? entry.dialogTitle : copy.title;
      const payloadTitle = entry.kind === 'app'
        ? `${dialogTitle} — ${entry.appName ?? entry.title}`
        : `${dialogTitle} — ${entry.title}`;
      const payloadHint = typeof entry.hint === 'string'
        ? entry.hint
        : entry.highRisk
          ? copy.highRiskHint
          : copy.hint;
      writeFileSync(
        payloadPath,
        JSON.stringify({
          lang: entry.lang,
          title: payloadTitle,
          dialogTitle,
          header: typeof entry.header === 'string' ? entry.header : copy.header,
          reasonLabel: typeof entry.reasonLabel === 'string' ? entry.reasonLabel : copy.reasonLabel,
          conversationLabel: copy.conversation,
          conversation: entry.title,
          workspaceLabel: copy.workspace,
          workspace: entry.workspace,
          toolLabel: copy.toolLabel,
          tool: entry.toolName,
          reason: dialogReason.slice(0, 32_000),
          allow: typeof entry.allowText === 'string' ? entry.allowText : copy.allow,
          reject: typeof entry.rejectText === 'string' ? entry.rejectText : copy.reject,
          highRisk: entry.highRisk === true,
          highRiskLabel: copy.highRisk,
          accentColor: entry.accent.hex,
          accentTextColor: entry.accent.text,
          hint: payloadHint,
          addReason: copy.addReason,
          hideReason: copy.hideReason,
          reasonPlaceholder: copy.reasonPlaceholder,
          addCommand: copy.addCommand,
          hideCommand: copy.hideCommand,
          command: entry.kind === 'app' ? '' : String(entry.commandText ?? '')
        }),
        'utf8'
      );
      const resultPath = join(directory, 'result.json');
      const child = spawn(
        POWERSHELL,
        ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', DIALOG_SCRIPT],
        {
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'pipe'],
          env: {
            ...process.env,
            DSH_APPROVAL_PAYLOAD: payloadPath,
            DSH_APPROVAL_RESULT: resultPath
          }
        }
      );
      let settled = false;
      let stderr = '';
      const finish = (result) => {
        if (settled) return;
        settled = true;
        try {
          rmSync(directory, { recursive: true, force: true });
        } catch {}
        resolve(result);
      };
      child.stderr?.on('data', (chunk) => {
        stderr += String(chunk);
        if (stderr.length > 8_000) stderr = stderr.slice(-8_000);
      });
      child.once('error', () => finish({ kind: 'unavailable' }));
      child.once('close', (code) => {
        if (code === 6) finish({ kind: 'allowed-once' });
        else if (code === 7) {
          // Read the reason before finish() removes the temp directory.
          let reason = '';
          try {
            reason = String(JSON.parse(readFileSync(resultPath, 'utf8')).reason ?? '');
          } catch {
            reason = '';
          }
          finish({ kind: 'rejected', reason });
        } else finish({ kind: 'unavailable', detail: stderr.trim() || `dialog exited with ${String(code)}` });
      });
      handle.cancel = () => {
        try {
          child.kill();
        } catch {}
        finish({ kind: 'cancelled' });
      };
    } catch {
      if (directory !== undefined) {
        try {
          rmSync(directory, { recursive: true, force: true });
        } catch {}
      }
      resolve({ kind: 'unavailable' });
    }
  });
  return { promise, cancel: () => handle.cancel() };
}

function showNotification(entry) {
  if (entry.settled || entry.notified || entry.notification !== null) return;
  entry.notified = true;
  let directory;
  try {
    directory = mkdtempSync(join(tmpdir(), 'dsh-approval-notify-'));
    const payloadPath = join(directory, 'payload.json');
    const copy = COPY[entry.lang];
    writeFileSync(
      payloadPath,
      JSON.stringify({
        lang: entry.lang,
        title: entry.kind === 'app' ? copy.appTitle : copy.notifyTitle,
        conversation: entry.kind === 'app' ? `${entry.appName ?? ''} · ${entry.title}` : entry.title,
        toolLabel: copy.toolLabel,
        tool: entry.toolName,
        highRisk: entry.highRisk === true,
        highRiskLabel: copy.highRisk,
        accentColor: entry.accent.hex,
        accentTextColor: entry.accent.text,
        hint: copy.notifyHint,
        dshPid: process.pid,
        dshUrl: entry.origin
      }),
      'utf8'
    );
    const child = spawn(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', NOTIFY_SCRIPT],
      {
        windowsHide: true,
        stdio: 'ignore',
        env: { ...process.env, DSH_APPROVAL_PAYLOAD: payloadPath }
      }
    );
    entry.notification = child;
    const cleanup = () => {
      if (entry.notification === child) entry.notification = null;
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {}
      // Closing the preview bubble also closes the in-app preview card.
      if (entry.preview === true && previewEntry === entry) dismissPreview();
    };
    child.once('error', cleanup);
    child.once('close', cleanup);
  } catch {
    if (directory !== undefined) {
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {}
    }
  }
}

function playSound(soundId, volume = 100) {
  if (!SOUND_VALUES.has(soundId)) return;
  const file = join(SOUND_DIR, SOUND_FILES[soundId]);
  const level = Math.min(100, Math.max(0, Math.round(Number(volume) || 0)));
  try {
    const child = spawn(
      POWERSHELL,
      [
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        SOUND_SCRIPT,
        '-Path',
        file,
        '-Volume',
        String(level)
      ],
      { windowsHide: true, stdio: 'ignore' }
    );
    child.once('error', () => {});
  } catch {
    // Sound is best effort and must never block the reminder.
  }
}

function playReminderSound(settings, kind) {
  if (settings.enabled !== true) return;
  if (kind === 'question') {
    if (settings.questionSoundEnabled !== false) playSound(settings.questionSound, settings.questionSoundVolume);
  } else if (kind === 'highRisk') {
    if (settings.highRiskSoundEnabled !== false) playSound(settings.highRiskSound, settings.highRiskSoundVolume);
  } else if (settings.normalSoundEnabled !== false) {
    playSound(settings.normalSound, settings.normalSoundVolume);
  }
}

function showQuestionNotification(exec) {
  notifyQuestion(exec?.callId, exec?.name, exec?.arguments, exec?.agent?.session);
}

function notifyQuestion(callIdValue, name, argumentsValue, session) {
  if (name !== 'ask_user_question') return;
  const settings = loadSettings();
  if (settings.questionMode === 'off' || appVisible !== false) return;
  const callId = String(callIdValue ?? 'unknown');
  if (session !== undefined && session !== null) {
    const state = sessions.get(String(session.id));
    if (state !== undefined) {
      state.status = '提问';
      scheduleFloatingWrite();
    }
  }
  if (questionNotified.has(callId)) return;
  questionNotified.add(callId);
  playReminderSound(settings, 'question');
  if (questionNotified.size > 64) {
    questionNotified.delete(questionNotified.values().next().value);
  }

  if (typeof argumentsValue === 'string') {
    try {
      argumentsValue = JSON.parse(argumentsValue);
    } catch {
      argumentsValue = undefined;
    }
  }
  const questions = Array.isArray(argumentsValue?.questions) ? argumentsValue.questions : [];
  const question = String(
    questions[0]?.question ??
      argumentsValue?.question ??
      'ask_user_question'
  ).slice(0, 4_000);
  const copy = COPY[prefersChinese() ? 'zh' : 'en'];
  const accent = ACCENT_OPTIONS[settings.accent] ?? ACCENT_OPTIONS.deepBlue;
  spawnQuestionBubble(question, accent, copy);
}

/** Spawn the question bubble. Returns the child process, or null on failure. */
function spawnQuestionBubble(question, accent, copy) {
  let directory;
  try {
    directory = mkdtempSync(join(tmpdir(), 'dsh-question-notify-'));
    const payloadPath = join(directory, 'payload.json');
    writeFileSync(
      payloadPath,
      JSON.stringify({
        lang: copy === COPY.zh ? 'zh' : 'en',
        kind: 'question',
        title: copy.questionNotifyTitle,
        conversation: question,
        toolLabel: copy.toolLabel,
        tool: 'ask_user_question',
        highRisk: false,
        highRiskLabel: '',
        accentColor: accent.hex,
        accentTextColor: accent.text,
        hint: copy.questionNotifyHint,
        dshPid: process.pid,
        dshUrl: appOrigin
      }),
      'utf8'
    );
    const child = spawn(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', NOTIFY_SCRIPT],
      {
        windowsHide: true,
        stdio: 'ignore',
        env: { ...process.env, DSH_APPROVAL_PAYLOAD: payloadPath }
      }
    );
    const cleanup = () => {
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {}
    };
    child.once('error', cleanup);
    child.once('close', cleanup);
    return child;
  } catch {
    if (directory !== undefined) {
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {}
    }
    return null;
  }
}

async function refreshBalance(ctx) {
  if (balanceInFlight) return;
  if (balance !== null && Date.now() - balanceFetchedAt < 60_000) return;
  balanceInFlight = true;
  try {
    let credential;
    try {
      const credentials = ctx.get?.('credentials');
      if (credentials && typeof credentials.resolve === 'function') {
        credential = await credentials.resolve('DEEPSEEK_API_KEY');
      }
    } catch {
      credential = undefined;
    }
    if (credential?.value) {
      // The key is used only for this in-memory request. Never write it to
      // settings, balance.json, floating.json, logs, or a child process.
      const response = await fetch('https://api.deepseek.com/user/balance', {
        headers: { authorization: `Bearer ${credential.value}` },
        signal: AbortSignal.timeout(8_000)
      });
      if (!response.ok) return;
      const data = await response.json();
      const infos = Array.isArray(data?.balance_infos) ? data.balance_infos : [];
      const info = infos.find((item) => item?.currency === 'CNY') ?? infos[0];
      if (!info || !Number.isFinite(Number(info.total_balance))) return;
      balance = {
        currency: String(info.currency ?? 'CNY'),
        amount: Number(info.total_balance),
        at: Date.now()
      };
    } else {
      const account = ctx.get?.('deepseekAccount');
      if (!account || typeof account.getBalance !== 'function') return;
      const result = await account.getBalance({
        version: '0.2.0-rc.2',
        locale: 'zh-CN',
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
      });
      if (result?.status !== 'ready' || !Array.isArray(result.value) || result.value.length === 0) return;
      const wallet = result.value.find((item) => item?.currency === 'CNY') ?? result.value[0];
      if (!Number.isFinite(Number(wallet?.balance))) return;
      balance = {
        currency: String(wallet.currency ?? 'CNY'),
        amount: Number(wallet.balance),
        at: Date.now()
      };
    }
    balanceFetchedAt = Date.now();
    try {
      mkdirSync(SETTINGS_DIR, { recursive: true });
      writeFileSync(BALANCE_CACHE, JSON.stringify({ ...balance, at: balanceFetchedAt }), 'utf8');
    } catch {}
    scheduleFloatingWrite();
  } catch {
    // Keep the last known balance; the overlay shows -- until one is available.
  } finally {
    balanceInFlight = false;
  }
}

function scheduleFloatingWrite() {
  if (floatingWriteTimer !== null) return;
  floatingWriteTimer = setTimeout(() => {
    floatingWriteTimer = null;
    writeFloatingState();
  }, 120);
}

function loadHolidayCalendar() {
  try {
    const stored = JSON.parse(readFileSync(HOLIDAY_STORE, 'utf8'));
    if (stored?.mode !== 'manual') return undefined;
    return {
      daysOff: new Set(Array.isArray(stored.daysOff) ? stored.daysOff : []),
      makeupWorkdays: new Set(Array.isArray(stored.makeupWorkdays) ? stored.makeupWorkdays : [])
    };
  } catch {
    return undefined;
  }
}

function readFloatingWidth() {
  try {
    const requested = JSON.parse(readFileSync(FLOATING_SIZE, 'utf8'));
    if (Number.isFinite(Number(requested?.width))) {
      return Math.min(900, Math.max(320, Math.round(Number(requested.width))));
    }
  } catch {
    // No overlay resize request.
  }
  return null;
}

/** The overlay writes a monotonically numbered command the host executes. */
function readOverlayCommand() {
  try {
    const parsed = JSON.parse(readFileSync(OVERLAY_COMMAND, 'utf8'));
    const seq = Number(parsed?.seq);
    if (!Number.isFinite(seq) || seq <= 0) return null;
    return { seq, action: String(parsed.action ?? ''), kind: String(parsed.kind ?? '') };
  } catch {
    return null;
  }
}

function handleOverlayCommand() {
  const command = readOverlayCommand();
  if (command === null || command.seq === lastOverlaySeq) return;
  // A file left over from the previous DSH session must never run at startup.
  if (command.seq < hostStartedAt) {
    lastOverlaySeq = command.seq;
    return;
  }
  lastOverlaySeq = command.seq;
  if (command.action === 'close') {
    // Closing from the overlay menu is a real setting change: the settings page
    // and the next DSH start must agree with what the user just did.
    const current = loadSettings();
    if (current.floatingEnabled === true) saveSettings({ ...current, floatingEnabled: false });
    overlayDismissed = true;
    if (overlayChild !== null) {
      try {
        overlayChild.kill();
      } catch {}
      overlayChild = null;
    }
    scheduleFloatingWrite();
    return;
  }
  if (command.action === 'preview') {
    createPreview(command.kind);
    return;
  }
  if (command.action === 'settings') {
    openSettingsSeq = command.seq;
  }
}

function writeFloatingState() {
  try {
    let settings = loadSettings();
    const requestedWidth = readFloatingWidth();
    if (requestedWidth !== null && requestedWidth !== settings.floatingWidth) {
      settings = saveSettings({ ...settings, floatingWidth: requestedWidth });
    }
    mkdirSync(SETTINGS_DIR, { recursive: true });
    const rows = [...sessions.values()].map((session) => ({
      id: session.id,
      title: session.title,
      model: session.model,
      status: session.status,
      turns: session.turns,
      tokens: session.tokens
    }));
    writeFileSync(
      FLOATING_STATE,
      JSON.stringify({
        ts: Date.now(),
        labels: {
          balance: '余额',
          noSessions: '暂无活动会话',
          waiting: '等待 Agent 活动',
          untitled: '未命名会话',
          turn: '第',
          round: '轮',
          tokens: 'tokens',
          menuClose: '关闭悬浮窗',
          menuEdgeHide: '贴边隐藏',
          menuEdgeShow: '取消贴边隐藏',
          menuReturn: '返回',
          menuReturnSettings: '返回并打开审批设置',
          previewNormal: '预览常规提醒',
          previewHighRisk: '预览高危提醒',
          previewQuestion: '预览提问提醒',
          previewApp: '预览操作应用审批'
        },
        enabled: settings.floatingEnabled === true,
        width: settings.floatingWidth,
        condition: settings.floatingCondition,
        accent: (ACCENT_OPTIONS[settings.accent] ?? ACCENT_OPTIONS.deepBlue).hex,
        theme: settings.theme,
        appVisible,
        alert: currentAlert(),
        dshPid: process.pid,
        dshUrl: appOrigin,
        balance: balance === null ? null : `${balance.currency === 'USD' ? '$' : '¥'}${balance.amount.toFixed(2)}`,
        period: periodLabel(new Date(), settings.periodMode, loadHolidayCalendar()),
        sessions: rows
      }),
      'utf8'
    );
  } catch {
    // Status overlay is best effort.
  }
}

function startOverlayHeartbeat() {
  if (overlayHeartbeat !== null) return;
  overlayHeartbeat = setInterval(() => {
    if (disposed) return;
    // The overlay's menu commands must not wait for the page to be visible:
    // run them here as well as on the client poll.
    try {
      handleOverlayCommand();
    } catch {}
    if (overlayDismissed) return;
    if (loadSettings().floatingEnabled !== true) return;
    if (overlayChild === null) {
      ensureOverlay();
      return;
    }
    writeFloatingState();
  }, 5_000);
  overlayHeartbeat.unref?.();
}

function stopOverlay() {
  if (overlayChild === null) return;
  try {
    overlayChild.kill();
  } catch {}
  overlayChild = null;
}

/**
 * True only when overlay.pid carries a fresh heartbeat and its pid still
 * exists. A pid alone is not enough: after a reboot the recorded pid can be
 * reused by an unrelated process, which would block the overlay from ever
 * spawning again. Older overlay builds wrote only the pid, so they count as dead.
 */
export function overlayPidAlive() {
  let text;
  try {
    text = readFileSync(OVERLAY_PID, 'utf8');
  } catch {
    return false;
  }
  const [pidPart, beatPart] = text.trim().split(/\r?\n/);
  const pid = Number(pidPart);
  const beat = Number(beatPart);
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (!Number.isFinite(beat) || beat <= 0) return false;
  if (Date.now() - beat > 30_000) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but is not ours to signal.
    return error?.code === 'EPERM';
  }
}

function ensureOverlay() {
  if (disposed) return;
  if (overlayChild !== null) return;
  // Closing the overlay from its context menu only dismisses it for this
  // session; the next DSH start shows it again.
  if (overlayDismissed) return;
  // Turning the floating window off must not leave a hidden helper process.
  if (loadSettings().floatingEnabled !== true) return;
  // A self-reloaded overlay is not one of our children; never spawn a second.
  if (overlayPidAlive()) return;
  try {
    // Write a fresh state before spawning: a stale file from the previous run
    // would make the overlay exit on its very first poll.
    writeFloatingState();
    overlayChild = spawn(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', OVERLAY_SCRIPT],
      { windowsHide: true, stdio: 'ignore' }
    );
    overlayChild.once('close', () => {
      overlayChild = null;
    });
    overlayChild.once('error', () => {
      overlayChild = null;
    });
    // The overlay closes itself when floating.json goes stale, so keep it fresh
    // even while DSH is idle.
    writeFloatingState();
    startOverlayHeartbeat();
  } catch {
    overlayChild = null;
  }
}

function messageText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => (typeof block === 'string' ? block : typeof block?.text === 'string' ? block.text : ''))
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function sessionTitleOf(ctx, session) {
  try {
    const title = ctx.get?.('sessionTitle')?.get?.(session)?.title;
    if (typeof title === 'string' && title !== '') return title;
  } catch {
    // Title service is optional; the session object may still carry one.
  }
  const own = session?.title;
  return typeof own === 'string' && own !== '' && own !== session?.id ? own : '';
}

function updateSession(ctx, session, event) {
  const id = session?.id;
  if (typeof id !== 'string' || id === '') return;
  const resolvedTitle = sessionTitleOf(ctx, session);
  let state = sessions.get(id);
  if (state === undefined) {
    state = {
      id,
      title: resolvedTitle || '未命名会话',
      fallbackTitle: '',
      model: String(session?.header?.model ?? session?.model ?? ''),
      status: '空闲',
      turns: 0,
      tokens: 0
    };
    sessions.set(id, state);
  }
  if (resolvedTitle !== '') state.title = resolvedTitle;
  if (event?.type === 'user/message' && resolvedTitle === '' && state.fallbackTitle === '') {
    const text = messageText(event?.data?.message).replace(/\s+/g, ' ').trim();
    if (text !== '') {
      state.fallbackTitle = text.slice(0, 40);
      state.title = state.fallbackTitle;
    }
  }
  // A request often arrives before the session title has been generated. Keep
  // any pending dialog's conversation name in sync once the title resolves, so
  // it never stays on the raw session id.
  if (state.title !== '' && state.title !== '未命名会话') {
    for (const pendingEntry of pending.values()) {
      if (
        pendingEntry.sessionId === id &&
        pendingEntry.preview !== true &&
        pendingEntry.title !== state.title
      ) {
        pendingEntry.title = state.title;
      }
    }
  }
  if (typeof session?.header?.model === 'string') state.model = session.header.model;
  const data = event?.data ?? {};
  switch (event?.type) {
    case 'turn/start':
      if (Number.isFinite(data.turn)) state.turns = data.turn;
      state.status = '思考中';
      break;
    case 'assistant/attempt':
      state.status = '思考中';
      break;
    case 'assistant/message': {
      state.status = '输出中';
      const usage = data.usage;
      const total =
        Number(usage?.totalTokens) ||
        (Number(usage?.inputTokens) || 0) + (Number(usage?.outputTokens) || 0);
      if (Number.isFinite(total) && total > 0) state.tokens += total;
      break;
    }
    case 'tool/call':
      state.status = `调用 ${String(data.name ?? '工具')}`;
      break;
    case 'tool/result':
      state.status = '思考中';
      break;
    case 'turn/end':
      state.status = '空闲';
      break;
    case 'model/selection':
      state.model = String(data.model?.id ?? data.model ?? data.id ?? state.model);
      break;
    default:
      break;
  }
  scheduleFloatingWrite();
}

function openOutside(entry) {
  if (entry.outside === 'window') {
    openNative(entry);
    return;
  }
  if (entry.outside === 'notification') showNotification(entry);
}

function openNative(entry) {
  if (entry.settled || entry.native !== null) return;
  if (nativeOwner !== null && nativeOwner !== entry) return;
  nativeOwner = entry;
  const dialog = showDialog(entry);
  entry.native = dialog;
  dialog.promise.then((result) => {
    if (entry.native === dialog) entry.native = null;
    if (nativeOwner === entry) nativeOwner = null;
    if (!entry.settled && result.kind !== 'unavailable' && result.kind !== 'cancelled') {
      if (entry.kind === 'app') {
        settleApp(entry, result.kind, typeof result.reason === 'string' ? result.reason : '');
      } else {
        settle(entry, result.kind, typeof result.reason === 'string' ? result.reason : '');
      }
    }
  });
}

export function shouldAutoApprove(entry, settings) {
  if (settings.autoApprove !== true || entry.highRisk === true) return false;
  if (settings.analysisMode !== 'ast') return false;
  // Only a command the AST proved safe may be auto-approved. An unknown
  // verdict (or no verdict at all) always goes to a human.
  if (entry.verdict !== 'safe') return false;
  if (!/^(pwsh|powershell|bash|sh|zsh|dash|ksh|fish)(\.exe)?$/i.test(entry.toolName)) return false;
  const command = String(entry.commandText ?? '').trim();
  if (command === '' || /[|;&><`$]|\r|\n/.test(command)) return false;
  const tokens = command.split(/\s+/);
  const executable = tokens[0].replace(/\.exe$/i, '').toLowerCase();
  if (
    tokens.some((token) => {
      const value = token.replace(/^['"]|['"]$/g, '');
      return (
        /^(?:[A-Za-z]:[\\/]|\\\\|\/|\\|~[\\/]|\.\.(?:[\\/]|$))/.test(value) ||
        /(?:^|=)[A-Za-z]:[\\/]/.test(value)
      );
    })
  ) {
    return false;
  }
  const readOnly = new Set(['ls', 'dir', 'get-childitem', 'cat', 'get-content', 'type']);
  const navigation = new Set(['pwd', 'cd', 'echo']);
  const gitReadOnly = new Set(['status', 'log', 'diff']);
  if (executable === 'git') {
    if (settings.autoApproveGit !== true) return false;
    return tokens.length >= 2 && gitReadOnly.has(tokens[1].toLowerCase());
  }
  if (navigation.has(executable)) {
    return settings.autoApproveNavigation === true;
  }
  if (!readOnly.has(executable)) return false;
  if (settings.autoApproveReadOnly !== true) return false;
  if (executable === 'get-childitem' && tokens.some((token) => /^-recurse$/i.test(token))) return false;
  return true;
}

/** Questions waiting in the DSH question waterfall, tracked for the overlay alert. */
const pendingQuestions = new Set();

/** Return the approval-intent question item, or null for an ordinary question. */
function appApprovalQuestion(request) {
  const questions = Array.isArray(request?.questions) ? request.questions : [];
  if (questions.length !== 1) return null;
  const item = questions[0];
  if (item?.intent?.kind !== 'approval') return null;
  return item;
}

/**
 * Settle one app-access question. The answer selects the exact option label
 * DSH offered; a rejection reason is steered as a user message instead of
 * being stuffed into the answer batch (DSH treats custom text as a denial and
 * loses the reason). `remember` opts into the caller's persistent labels.
 */
function settleApp(entry, outcome, reason = '', remember = false) {
  if (entry.settled) return;
  entry.settled = true;
  const allow = outcome === 'allowed-once';
  if (!allow) steerRejectionReason(entry.agent, reason);
  let selected;
  if (allow) {
    selected = remember && entry.rememberAllowed && entry.rememberApprove ? entry.rememberApprove : entry.approveLabel;
  } else {
    selected = remember && entry.rememberAllowed && entry.rememberReject ? entry.rememberReject : entry.rejectLabel;
  }
  if (entry.native !== null) {
    try {
      entry.native.cancel();
    } catch {}
    entry.native = null;
  }
  if (nativeOwner === entry) nativeOwner = null;
  entry.resolve({ answers: [{ id: entry.questionId, selected: [selected] }] });
  scheduleFloatingWrite();
}

/** Take over one DSH approval-intent question (computer-use app access). */
function createAppPending(request, item, ctx) {
  dismissPreview();
  const settings = loadSettings();
  const lang = prefersChinese() ? 'zh' : 'en';
  const copy = COPY[lang];
  const session = request?.agent?.session;
  const { sessionId, title, workspace } = sessionDisplayFor(session, request?.agent?.id);
  const liveTitle = sessionTitleOf(ctx, session);
  const intent = item.intent;
  const display = intent.display ?? {};
  const appName = String(intent.subject?.name ?? '').trim() || (lang === 'zh' ? '未知应用' : 'Unknown app');
  const question = localized(display.question, lang) || String(item.question ?? copy.appQuestion);
  const detail = localized(display.detail, lang) || String(item.detail ?? copy.appDetail);
  const approveLabel = String(intent.approve ?? copy.appAllow);
  const rememberAllowed = intent.remember !== undefined && settings.appApprovalRemember !== false;
  const accent = appAccentFor(settings);
  const key = `app-${++nextKey}`;
  const completion = Promise.withResolvers();
  const entry = {
    key,
    kind: 'app',
    callId: '',
    lang,
    preview: false,
    highRisk: false,
    verdict: null,
    sessionId: String(sessionId),
    title: String(liveTitle || title),
    workspace: String(workspace),
    toolName: copy.appTool,
    reason: question,
    commandText: '',
    displayReason: undefined,
    accent,
    theme: appThemeFor(settings),
    outside: settings.outside,
    analysisMode: settings.analysisMode,
    appName,
    appQuestion: question,
    appDetail: detail,
    allowText: localized(display.approve, lang) || copy.appAllow,
    rejectText: copy.reject,
    dialogTitle: copy.appTitle,
    header: copy.appLead,
    reasonLabel: copy.appLabel,
    dialogReason: `${appName}\n\n${question}\n\n${detail}`,
    approveLabel,
    rejectLabel: String(intent.reject ?? 'Deny'),
    rememberApprove: intent.remember?.approve ?? null,
    rememberReject: intent.remember?.reject ?? null,
    rememberAllowed,
    questionId: String(item.id ?? 'cua-app-access'),
    agent: request?.agent,
    settled: false,
    resolve: completion.resolve,
    native: null,
    notification: null,
    notified: false,
    origin: '',
    lastPoll: 0
  };
  pending.set(key, entry);
  logApproval(entry.sessionId, '', entry.toolName, 'app-risk', 'app', false);
  if (settings.appSoundEnabled !== false) playSound(settings.appSound, settings.appSoundVolume);
  const tracked = sessions.get(entry.sessionId);
  if (tracked !== undefined) {
    tracked.status = '请求操作应用';
  }
  scheduleFloatingWrite();
  const timer = setTimeout(() => {
    if (!entry.settled && entry.lastPoll === 0) openOutside(entry);
  }, 4_000);
  const onAbort = () => settleApp(entry, 'cancelled', '');
  request?.signal?.addEventListener('abort', onAbort, { once: true });
  return completion.promise.finally(() => {
    clearTimeout(timer);
    try {
      request?.signal?.removeEventListener('abort', onAbort);
    } catch {}
    if (entry.native !== null) {
      try {
        entry.native.cancel();
      } catch {}
    }
    if (entry.notification !== null) {
      try {
        entry.notification.kill();
      } catch {}
    }
    pending.delete(key);
    if (nativeOwner === entry) nativeOwner = null;
    scheduleFloatingWrite();
  });
}

/** Overlay alert state: pending escalations, app requests, questions. */
function currentAlert() {
  let alert = null;
  for (const entry of pending.values()) {
    if (entry.settled === true) continue;
    if (entry.kind === 'app') return { kind: 'app', highRisk: true };
    if (entry.highRisk === true) return { kind: 'approval', highRisk: true };
    alert = { kind: 'approval', highRisk: false };
  }
  if (pendingQuestions.size > 0 && alert === null) alert = { kind: 'question', highRisk: false };
  return alert;
}

async function createPending(request, ctx) {
  dismissPreview();
  const meta = metaFor(request);
  const liveTitle = sessionTitleOf(ctx, request?.agent?.session);
  if (typeof liveTitle === 'string' && liveTitle !== '') meta.title = liveTitle;
  if (
    (meta.analysisMode === 'agent' || meta.analysisMode === 'both') &&
    typeof meta.commandText === 'string' &&
    meta.commandText.trim() !== ''
  ) {
    // The model may only escalate. It still runs when the AST already flagged
    // the command so the user can read a plain-language second opinion.
    const verdict = await analyzeWithAgent(ctx, request, meta);
    if (verdict !== null) {
      meta.agentChecked = true;
      if (typeof verdict.text === 'string' && verdict.text !== '') meta.agentReason = verdict.text;
      if (verdict.highRisk === true) {
        meta.highRisk = true;
        meta.accent = { ...HIGH_RISK_ACCENT };
      }
    }
  }
  const key = `approval-${++nextKey}`;
  const completion = Promise.withResolvers();
  const entry = {
    ...meta,
    key,
    callId: String(request?.callId ?? 'unknown'),
    agent: request?.agent,
    displayReason: request?.displayReason,
    settled: false,
    resolve: completion.resolve,
    native: null,
    notification: null,
    notified: false,
    origin: '',
    lastPoll: 0
  };
  const settings = loadSettings();
  const autoApproved = shouldAutoApprove(entry, settings);
  logApproval(
    entry.sessionId,
    entry.callId,
    entry.toolName,
    autoApproved ? 'auto' : entry.highRisk ? 'high-risk' : 'normal',
    settings.analysisMode,
    entry.agentChecked === true
  );
  if (autoApproved) {
    entry.settled = true;
    completion.resolve('allowed-once');
    return completion.promise;
  }
  pending.set(key, entry);
  scheduleFloatingWrite();
  playReminderSound(settings, entry.highRisk === true ? 'highRisk' : 'normal');
  const tracked = sessions.get(entry.sessionId);
  if (tracked !== undefined) {
    tracked.status = '请求审批';
    scheduleFloatingWrite();
  }
  const timer = setTimeout(() => {
    if (!entry.settled && entry.lastPoll === 0) openOutside(entry);
  }, 4_000);
  request?.signal?.addEventListener(
    'abort',
    () => settle(entry, 'cancelled'),
    { once: true }
  );
  return completion.promise.finally(() => {
    clearTimeout(timer);
    if (entry.native !== null) {
      try {
        entry.native.cancel();
      } catch {}
    }
    if (entry.notification !== null) {
      try {
        entry.notification.kill();
      } catch {}
    }
    pending.delete(key);
    if (nativeOwner === entry) nativeOwner = null;
    scheduleFloatingWrite();
  });
}

function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

/** Use the same Host/Origin/browser-login fence as the host's own API. */
function rejectUnadmitted(req, res, ctx) {
  let connection;
  try {
    connection = typeof ctx.get === 'function' ? ctx.get('connection') : undefined;
  } catch {
    return false;
  }
  const gate = connection?.requestRejection;
  if (typeof gate !== 'function') return false;
  let status;
  try {
    status = gate.call(connection, req);
  } catch {
    status = 403;
  }
  if (status === undefined || status === null) return false;
  send(res, status === 401 ? 401 : 403, { ok: false });
  return true;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function route(req, res, ctx) {
  if (rejectUnadmitted(req, res, ctx)) return;
  if (req.method !== 'POST' || !LOOPBACK.has(req.socket.remoteAddress ?? '')) {
    send(res, 403, { ok: false });
    return;
  }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  readJson(req)
    .then((body) => {
      if (path === `${ROUTE}/settings/get`) {
        send(res, 200, { ok: true, settings: loadSettings() });
        return;
      }
      if (path === `${ROUTE}/settings/set`) {
        const saved = saveSettings(body?.settings);
        try {
          rmSync(FLOATING_SIZE, { force: true });
        } catch {}
        // Turning the floating window back on in settings overrides a menu close.
        if (saved.floatingEnabled === true) {
          overlayDismissed = false;
        } else {
          stopOverlay();
        }
        scheduleFloatingWrite();
        ensureOverlay();
        send(res, 200, { ok: true, settings: saved });
        return;
      }
      if (path === `${ROUTE}/sound/preview`) {
        if (!SOUND_VALUES.has(body?.sound)) {
          send(res, 400, { ok: false });
          return;
        }
        playSound(body.sound, body.volume);
        send(res, 200, { ok: true });
        return;
      }
      if (path === `${ROUTE}/holidays/parse`) {
        const parsed = parseHolidayFile(body?.text);
        if (parsed.records.length > 0) {
          const latest = parsed.records.reduce((max, record) => (record.date > max ? record.date : max), '');
          const oldestUseful = `${new Date().getFullYear() - 2}-12-31`;
          if (latest < oldestUseful) {
            parsed.warnings.push({ line: 0, code: 'W02', message: 'calendar may be stale' });
          }
        }
        send(res, 200, {
          ok: parsed.errors.length === 0 && parsed.records.length > 0,
          records: parsed.records.length,
          errors: parsed.errors,
          warnings: parsed.warnings,
          sample: parsed.records.slice(0, 8)
        });
        return;
      }
      if (path === `${ROUTE}/holidays/apply`) {
        const parsed = parseHolidayFile(body?.text);
        if (parsed.errors.length > 0 || parsed.records.length === 0) {
          send(res, 400, { ok: false, errors: parsed.errors, warnings: parsed.warnings });
          return;
        }
        const calendar = recordsToCalendar(parsed.records);
        mkdirSync(SETTINGS_DIR, { recursive: true });
        writeFileSync(
          HOLIDAY_STORE,
          JSON.stringify({
            mode: 'manual',
            daysOff: [...calendar.daysOff],
            makeupWorkdays: [...calendar.makeupWorkdays],
            updatedAt: new Date().toISOString()
          }),
          'utf8'
        );
        scheduleFloatingWrite();
        send(res, 200, { ok: true, records: parsed.records.length });
        return;
      }
      if (path === `${ROUTE}/holidays/export`) {
        try {
          const stored = JSON.parse(readFileSync(HOLIDAY_STORE, 'utf8'));
          const records = [
            ...(Array.isArray(stored?.daysOff) ? stored.daysOff : []).map((date) => ({ type: 'off', date })),
            ...(Array.isArray(stored?.makeupWorkdays) ? stored.makeupWorkdays : []).map((date) => ({ type: 'work', date }))
          ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
          send(res, 200, {
            ok: true,
            text: formatHolidayFile(records, { updated: String(stored?.updatedAt ?? '').slice(0, 10), timezone: 'Asia/Shanghai' })
          });
        } catch {
          send(res, 404, { ok: false });
        }
        return;
      }
      if (path === `${ROUTE}/holidays/reset`) {
        try {
          rmSync(HOLIDAY_STORE, { force: true });
          scheduleFloatingWrite();
        } catch {}
        send(res, 200, { ok: true });
        return;
      }
      if (path === `${ROUTE}/preview`) {
        const preview = createPreview(body?.kind);
        if (preview === null) {
          send(res, 409, { ok: false, busy: true });
          return;
        }
        send(res, 200, { ok: true, skipped: preview.skipped ?? null });
        return;
      }
      if (path === `${ROUTE}/poll`) {
        handleOverlayCommand();
        const nextVisible = body?.visible === true;
        if (nextVisible !== appVisible) {
          appVisible = nextVisible;
          scheduleFloatingWrite();
        }
        if (typeof body?.origin === 'string' && /^https?:\/\//.test(body.origin)) {
          appOrigin = body.origin;
        }
        const entry = [...pending.values()].find((candidate) => !candidate.settled);
        if (entry === undefined) {
          send(res, 200, {
            pending: previewEntry === null ? null : publicPending(previewEntry),
            openSettings: openSettingsSeq
          });
          return;
        }
        entry.lastPoll = Date.now();
        if (typeof body?.origin === 'string' && /^https?:\/\//.test(body.origin)) {
          entry.origin = body.origin;
        }
        // The in-app modal is global, so a visible app needs no system UI even
        // when another conversation is active. The outside strategy only runs
        // while the app is minimized or hidden.
        const background = body?.visible !== true;
        if (background) openOutside(entry);
        // Never close an already-open native dialog because a later poll reports
        // foreground: Electron can report a stale focus state, and the user may
        // still be looking at the system window. It closes on answer/abort.
        send(res, 200, { pending: publicPending(entry), openSettings: openSettingsSeq });
        return;
      }
      if (path === `${ROUTE}/answer`) {
        if (previewEntry !== null && body?.key === previewEntry.key) {
          dismissPreview();
          send(res, 200, { ok: true });
          return;
        }
        const entry = pending.get(body?.key);
        if (entry === undefined) {
          send(res, 404, { ok: false });
          return;
        }
        if (!OUTCOMES.has(body?.outcome)) {
          send(res, 400, { ok: false });
          return;
        }
        const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 500) : '';
        if (entry.kind === 'app') {
          // Native windows never send `remember`: only the in-app card offers it.
          settleApp(entry, body.outcome, reason, body?.remember === true);
        } else {
          settle(entry, body.outcome, reason);
        }
        send(res, 200, { ok: true });
        return;
      }
      send(res, 404, { ok: false });
    })
    .catch(() => send(res, 400, { ok: false }));
}

export function apply(ctx) {
  if (process.platform !== 'win32') return;

  // Drop any overlay command left by the previous session; the menu's actions
  // must not run again when DSH starts.
  try {
    rmSync(OVERLAY_COMMAND, { force: true });
  } catch {}

  try {
    const systemPrompt = ctx.get?.('systemPrompt');
    if (systemPrompt && typeof systemPrompt.section === 'function') {
      ctx.effect(
        () =>
          systemPrompt.section({
            name: 'dsh-approval-popup:plain-reason',
            order: 1200,
            text: 'When asking the user to approve a sandbox escalation, include one plain-language sentence describing what the operation does and what it can change.'
          }),
        'approval-popup: plain-language approval guidance'
      );
    }
  } catch {
    // Older hosts without the system-prompt service keep their current prompt.
  }

  const registered = ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE,
    handler: (req, res) => route(req, res, ctx)
  });
  ctx.effect(
    () => () => {
      if (typeof registered === 'function') registered();
    },
    'approval-popup: bridge route'
  );

  ctx.on(
    'approval/request',
    function (request) {
      return createPending(request, ctx);
    },
    { prepend: true }
  );

  ctx.on(
    'tools/pre-execute',
    function (exec, next) {
      try {
        showQuestionNotification(exec);
      } catch {
        // A reminder must never block the tool pipeline.
      }
      return next();
    },
    { prepend: true }
  );

  // Some compositions provide ask_user_question outside this profile's tool
  // stack, so tools/pre-execute can be bypassed. These two seams cover that
  // case; duplicate call ids are suppressed by questionNotified.
  ctx.on(
    'user-questions/request',
    function (request, next) {
      // Computer-use approval-intent questions (app access, system input) take
      // the same path as escalation approvals: our sound, our popup, and a
      // rejection reason. The answer returns the exact option label DSH offered.
      let approvalItem = null;
      try {
        approvalItem = appApprovalQuestion(request);
      } catch {
        approvalItem = null;
      }
      if (approvalItem !== null && loadSettings().appApprovalEnabled !== false) {
        try {
          return createAppPending(request, approvalItem, ctx);
        } catch (error) {
          // Fall back to the host's own question UI rather than hang the call.
          if (process.env.DSH_APPROVAL_POPUP_DEBUG) console.error('app approval fallback', error);
        }
      }
      try {
        notifyQuestion(
          request?.wait?.callId,
          'ask_user_question',
          { questions: request?.questions },
          request?.agent?.session
        );
      } catch {
        // A reminder must never block the question waterfall.
      }
      const result = typeof next === 'function' ? next() : undefined;
      // Track ordinary questions so the folded overlay knows one is waiting.
      if (result !== null && typeof result?.then === 'function') {
        const token = Symbol('question');
        pendingQuestions.add(token);
        scheduleFloatingWrite();
        const release = () => {
          if (pendingQuestions.delete(token)) scheduleFloatingWrite();
        };
        try {
          request?.signal?.addEventListener('abort', release, { once: true });
        } catch {}
        return Promise.resolve(result).then(
          (value) => {
            release();
            return value;
          },
          (error) => {
            release();
            throw error;
          }
        );
      }
      return result;
    },
    { prepend: true }
  );

  writeFloatingState();
  ensureOverlay();
  startOverlayHeartbeat();
  void refreshBalance(ctx);
  const balanceTimer = setInterval(() => {
    void refreshBalance(ctx);
  }, 15_000);
  balanceTimer.unref?.();
  const floatingHeartbeat = setInterval(writeFloatingState, 2_000);
  floatingHeartbeat.unref?.();
  ctx.effect(
    () => () => {
      disposed = true;
      clearInterval(floatingHeartbeat);
      clearInterval(balanceTimer);
      if (overlayHeartbeat !== null) {
        clearInterval(overlayHeartbeat);
        overlayHeartbeat = null;
      }
      stopOverlay();
    },
    'approval-popup: status overlay process'
  );

  ctx.on('session/event', function (session, event) {
    try {
      updateSession(ctx, session, event);
    } catch {
      // Observational only.
    }
    if (event?.type !== 'tool/call' || event?.data?.name !== 'ask_user_question') return;
    try {
      notifyQuestion(event.data.callId, event.data.name, event.data.arguments, session);
    } catch {
      // Observational only.
    }
  });
}
