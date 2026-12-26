// Translate other command languages (POSIX shells, cmd.exe) into an equivalent
// PowerShell script so the single PowerShell AST analyzer can judge them.
//
// The translation is deliberately conservative: it keeps the control flow flat
// (every simple command is still parsed as a CommandAst), converts the common
// file/process verbs to their PowerShell cmdlets, expands command
// substitutions and nested `sh -c` / `cmd /c` scripts, and leaves anything it
// does not understand as an unknown command. The analyzer treats an unknown
// command as high risk, so an incomplete translation can never downgrade a
// command to "safe".
import { extractSubstitutions, tokenize } from './bash-analyze.js';

const POSIX_SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish']);
const POWERSHELL_NAMES = new Set(['powershell', 'pwsh', 'powershell.exe', 'pwsh.exe']);
const WRAPPERS = new Set(['sudo', 'doas', 'command', 'builtin', 'exec', 'nohup', 'env', 'time', 'timeout', 'xargs']);

function leaf(value) {
  return String(value).replace(/\\/g, '/').split('/').pop().toLowerCase();
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function psName(name) {
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) ? name : `& ${psQuote(name)}`;
}

function isAssignment(word) {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);
}

function splitWrapper(words) {
  let i = 0;
  while (i < words.length) {
    const base = leaf(words[i]).replace(/\.exe$/, '');
    if (!WRAPPERS.has(base)) break;
    i += 1;
    while (i < words.length && words[i].startsWith('-')) i += 1;
    if (base === 'env') {
      while (i < words.length && (words[i].startsWith('-') || isAssignment(words[i]))) i += 1;
    } else if (base === 'timeout') {
      if (i < words.length) i += 1;
    }
  }
  while (i < words.length && isAssignment(words[i])) i += 1;
  return words.slice(i);
}

const COPY_SWITCHES = new Map([
  ['-r', '-Recurse'],
  ['-R', '-Recurse'],
  ['--recursive', '-Recurse'],
  ['-f', '-Force'],
  ['--force', '-Force']
]);

function mapFlags(words, extra) {
  const out = [];
  for (const word of words) {
    if (/^-[a-zA-Z]+$/.test(word) && word.length > 2) {
      let expanded = '';
      let ok = true;
      for (const ch of word.slice(1)) {
        const mapped = COPY_SWITCHES.get(`-${ch}`);
        if (mapped === undefined) {
          ok = false;
          break;
        }
        if (!expanded.includes(mapped)) expanded += ` ${mapped}`;
      }
      if (ok) {
        out.push(...expanded.trim().split(/\s+/));
        continue;
      }
    }
    const mapped = COPY_SWITCHES.get(word) ?? extra?.get(word);
    out.push(mapped ?? word);
  }
  return out;
}

function stripOptionValues(words, optionsWithValue) {
  const out = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (optionsWithValue.has(word)) {
      i += 1;
      continue;
    }
    if ([...optionsWithValue].some((option) => word.startsWith(`${option}=`))) continue;
    out.push(word);
  }
  return out;
}

function emitCommand(name, args) {
  if (args.length === 0) return psName(name);
  return `${psName(name)} ${args.map(psQuote).join(' ')}`;
}

/** Translate one simple POSIX command (already stripped of wrappers). */
function translateSimplePosix(originalWords, depth) {
  const words = splitWrapper(originalWords);
  if (words.length === 0) return [];
  const raw = leaf(words[0]);
  const command = raw.replace(/\.exe$/, '');
  const args = words.slice(1);

  if (POSIX_SHELLS.has(command)) {
    const cIndex = args.findIndex((arg) => arg === '-c' || /^-[a-zA-Z]*c$/.test(arg));
    if (cIndex >= 0 && cIndex + 1 < args.length) {
      return [translateBash(args[cIndex + 1], depth + 1)];
    }
    return [emitCommand(raw, args)];
  }
  if (command === 'cmd') {
    const low = args.map((value) => value.toLowerCase());
    const index = low.findIndex((value) => value === '/c' || value === '/k');
    if (index >= 0 && index + 1 < args.length) {
      return [translateCmd(args.slice(index + 1).join(' '), depth + 1)];
    }
    return [emitCommand(raw, args)];
  }
  if (POWERSHELL_NAMES.has(raw)) {
    const low = args.map((value) => value.toLowerCase());
    const index = low.findIndex((value) => value === '-command' || value === '-c' || value === '-encodedcommand');
    if (index >= 0 && index + 1 < args.length && low[index] !== '-encodedcommand') {
      // Already PowerShell: embed the script verbatim for the AST.
      return [args.slice(index + 1).join(' ')];
    }
    return [emitCommand(raw, args)];
  }
  if (command === 'eval') {
    return [translateBash(args.join(' '), depth + 1)];
  }
  if (command === 'kill' || command === 'pkill' || command === 'killall') {
    const joined = args.join(' ').toUpperCase();
    if (/(^|\s|-)(STOP|TSTP|SIGSTOP|SIGTSTP)(\s|$)/.test(joined) || /--signal[= ](STOP|TSTP|SIGSTOP|SIGTSTP)/.test(joined)) {
      const targets = args.filter((arg) => !arg.startsWith('-'));
      return [emitCommand('Suspend-Process', targets)];
    }
    return [emitCommand(raw, args)];
  }
  if (command === 'find') {
    if (args.includes('-delete')) return [emitCommand('Remove-Item', ['-Recurse', '-Force', ...args.slice(0, 1)])];
    const execIndex = args.indexOf('-exec');
    if (execIndex >= 0) {
      const tail = args.slice(execIndex + 1);
      const end = tail.findIndex((arg) => arg === ';' || arg === '+');
      const nested = end >= 0 ? tail.slice(0, end) : tail;
      if (nested.length > 0) return translateSimplePosix(nested, depth + 1);
    }
    return ['Get-ChildItem'];
  }
  const flagMap = {
    rm: [['Remove-Item', 'items'], null],
    unlink: [['Remove-Item', 'items'], null],
    shred: [['Remove-Item', 'items'], null],
    srm: [['Remove-Item', 'items'], null],
    wipe: [['Remove-Item', 'items'], null],
    rmdir: [['Remove-Item', 'items'], null],
    del: [['Remove-Item', 'items'], null],
    erase: [['Remove-Item', 'items'], null],
    rd: [['Remove-Item', 'items'], null],
    cp: [['Copy-Item', 'items'], null],
    copy: [['Copy-Item', 'items'], null],
    mv: [['Move-Item', 'items'], null],
    move: [['Move-Item', 'items'], null],
    ren: [['Rename-Item', 'items'], null],
    rename: [['Rename-Item', 'items'], null],
    mkdir: [['New-Item', 'directory'], null],
    md: [['New-Item', 'directory'], null],
    touch: [['New-Item', 'file'], null],
    ln: [['New-Item', 'link'], null],
    cat: [['Get-Content'], null],
    tac: [['Get-Content'], null],
    head: [['Get-Content'], null],
    tail: [['Get-Content'], null],
    less: [['Get-Content'], null],
    more: [['Get-Content'], null],
    type: [['Get-Content'], null],
    ls: [['Get-ChildItem'], null],
    dir: [['Get-ChildItem'], null],
    pwd: [['Get-Location'], null],
    cd: [['Set-Location'], null],
    chdir: [['Set-Location'], null],
    pushd: [['Push-Location'], null],
    popd: [['Pop-Location'], null],
    echo: [['Write-Output'], null],
    printf: [['Write-Output'], null],
    grep: [['Select-String'], null],
    egrep: [['Select-String'], null],
    fgrep: [['Select-String'], null],
    rg: [['Select-String'], null],
    findstr: [['Select-String'], null],
    chmod: [['Set-Acl'], null],
    chown: [['Set-Acl'], null]
  };
  if (Object.prototype.hasOwnProperty.call(flagMap, command)) {
    const [target, mode] = flagMap[command];
    const name = target[0];
    if (mode === 'directory' || mode === 'file' || mode === 'link') {
      const kind = mode === 'directory' ? 'Directory' : mode === 'file' ? 'File' : 'SymbolicLink';
      return [emitCommand('New-Item', ['-ItemType', kind, '-Path', ...args])];
    }
    return [emitCommand(name, mapFlags(args))];
  }
  if (command === 'git') {
    return [emitCommand('git', args)];
  }
  return [emitCommand(raw, args)];
}

/**
 * Translate a POSIX shell command to PowerShell text.
 * @param {string} command shell source
 * @param {number} depth recursion guard
 * @returns {string} PowerShell source (empty when nothing translatable)
 */
export function translateBash(command, depth = 0) {
  if (typeof command !== 'string' || command.trim() === '') return '';
  if (depth > 6) return "'__dsh_translation_depth_exceeded__'";
  const tokens = tokenize(command);
  const output = [];
  let words = [];
  let redirect = '';
  let pendingRedirect = null;
  let skipNext = false;

  const flush = () => {
    if (words.length > 0) {
      const pieces = translateSimplePosix(words, depth);
      for (const piece of pieces) output.push(piece);
      words = [];
    }
    if (pendingRedirect !== null) {
      output.push(pendingRedirect);
      pendingRedirect = null;
    }
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (token.type === 'word') {
      words.push(token.value);
      continue;
    }
    if (token.type === 'redirect') {
      // The redirect target is the next word (never part of the command).
      const target = tokens[i + 1] && tokens[i + 1].type === 'word' ? tokens[i + 1].value : '';
      if (token.value === '>' || token.value === '>>') {
        pendingRedirect = `${token.value} ${psQuote(target)}`;
      } else if (token.value === '>&' || token.value === '<') {
        // Merging or input redirection: no write side effect we need to model.
      } else if (target !== '') {
        pendingRedirect = `> ${psQuote(target)}`;
      }
      skipNext = true;
      continue;
    }
    if (token.type === 'operator') {
      if (token.value === '|') {
        if (words.length > 0) {
          const pieces = translateSimplePosix(words, depth);
          words = [];
          if (pieces.length > 0) output.push(pieces.join('\n'));
        }
        output.push('|');
      } else {
        flush();
        if (token.value === '&' || token.value === '&&' || token.value === '||' || token.value === ';' || token.value === ')' || token.value === '(') {
          if (output.length > 0 && output[output.length - 1] !== '|') output.push(';');
        }
      }
    }
  }
  flush();
  // Command substitutions evaluate real commands: translate the inner scripts
  // too instead of leaving them inside a quoted string.
  for (const script of extractSubstitutions(command)) {
    if (depth < 6) {
      const inner = translateBash(script, depth + 1);
      if (inner.trim() !== '') output.push(';', inner);
    }
  }
  return output.join(' ').replace(/\s*;\s*/g, ' ; ').replace(/\s*\|\s*/g, ' | ').trim();
}

const CMD_MAP = new Map([
  ['del', 'Remove-Item'],
  ['erase', 'Remove-Item'],
  ['rd', 'Remove-Item'],
  ['rmdir', 'Remove-Item'],
  ['copy', 'Copy-Item'],
  ['move', 'Move-Item'],
  ['ren', 'Rename-Item'],
  ['rename', 'Rename-Item'],
  ['md', 'New-Item'],
  ['mkdir', 'New-Item'],
  ['dir', 'Get-ChildItem'],
  ['type', 'Get-Content'],
  ['more', 'Get-Content'],
  ['cd', 'Set-Location'],
  ['chdir', 'Set-Location'],
  ['echo', 'Write-Output'],
  ['findstr', 'Select-String']
]);

const CMD_SWITCHES = new Map([
  ['/s', '-Recurse'],
  ['/q', '-Force'],
  ['/f', '-Force'],
  ['/y', '-Force'],
  ['/r', '-Recurse'],
  ['/a', '-Force']
]);

function translateSimpleCmd(words, depth) {
  const cleaned = words.filter((word) => word !== '');
  if (cleaned.length === 0) return [];
  const raw = leaf(cleaned[0]);
  const command = raw.replace(/\.exe$/, '');
  const low = cleaned.slice(1).map((value) => value.toLowerCase());
  if (command === 'cmd') {
    const index = low.findIndex((value) => value === '/c' || value === '/k');
    if (index >= 0) return [translateCmd(cleaned.slice(index + 2).join(' '), depth + 1)];
    return [emitCommand(raw, cleaned.slice(1))];
  }
  if (POSIX_SHELLS.has(command)) {
    const index = low.findIndex((value) => value === '-c' || value === '-lc');
    if (index >= 0 && cleaned.length > index + 2) {
      return [translateBash(cleaned.slice(index + 2).join(' '), depth + 1)];
    }
    return [emitCommand(raw, cleaned.slice(1))];
  }
  if (POWERSHELL_NAMES.has(raw)) {
    const index = low.findIndex((value) => value === '-command' || value === '-c');
    if (index >= 0) return [cleaned.slice(index + 2).join(' ')];
    return [emitCommand(raw, cleaned.slice(1))];
  }
  const mapped = CMD_MAP.get(command);
  if (mapped !== undefined) {
    if (mapped === 'New-Item') return [emitCommand('New-Item', ['-ItemType', 'Directory', '-Path', ...cleaned.slice(1)])];
    const args = cleaned.slice(1).map((arg) => CMD_SWITCHES.get(arg.toLowerCase()) ?? arg);
    if (mapped === 'Remove-Item' && !args.some((arg) => arg === '-Recurse')) args.push('-Recurse');
    return [emitCommand(mapped, args)];
  }
  const args = cleaned.slice(1).map((arg) => CMD_SWITCHES.get(arg.toLowerCase()) ?? arg);
  return [emitCommand(raw, args)];
}

/** cmd.exe tokenizer: backslashes are path separators, not escapes. */
function tokenizeCmd(input) {
  const tokens = [];
  let word = '';
  let started = false;
  let quoted = false;
  const flush = () => {
    if (started) tokens.push({ type: 'word', value: word });
    word = '';
    started = false;
  };
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        quoted = false;
        started = true;
      } else {
        word += ch;
        started = true;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      started = true;
      continue;
    }
    if (ch === '^' && i + 1 < input.length) {
      i += 1;
      word += input[i];
      started = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      flush();
      continue;
    }
    if (ch === '\n') {
      flush();
      tokens.push({ type: 'operator', value: ';' });
      continue;
    }
    if (ch === '&' || ch === '|' || ch === ';') {
      flush();
      let op = ch;
      if ((ch === '&' || ch === '|') && input[i + 1] === ch) {
        op += ch;
        i += 1;
      }
      tokens.push({ type: 'operator', value: op });
      continue;
    }
    if (ch === '>' || ch === '<') {
      flush();
      let op = ch;
      if (input[i + 1] === '>') {
        op += '>';
        i += 1;
      }
      tokens.push({ type: 'redirect', value: op });
      continue;
    }
    word += ch;
    started = true;
  }
  flush();
  return tokens;
}

/** Translate a cmd.exe command line to PowerShell text. */
export function translateCmd(command, depth = 0) {
  if (typeof command !== 'string' || command.trim() === '') return '';
  if (depth > 6) return "'__dsh_translation_depth_exceeded__'";
  const tokens = tokenizeCmd(command);
  const output = [];
  let words = [];
  let pendingRedirect = null;
  let skipNext = false;
  const flush = () => {
    if (words.length > 0) {
      for (const piece of translateSimpleCmd(words, depth)) output.push(piece);
      words = [];
    }
    if (pendingRedirect !== null) {
      output.push(pendingRedirect);
      pendingRedirect = null;
    }
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (token.type === 'word') {
      words.push(token.value);
      continue;
    }
    if (token.type === 'redirect') {
      const target = tokens[i + 1] && tokens[i + 1].type === 'word' ? tokens[i + 1].value : '';
      if (token.value === '>' || token.value === '>>') pendingRedirect = `${token.value} ${psQuote(target)}`;
      skipNext = true;
      continue;
    }
    if (token.type === 'operator') {
      if (token.value === '|') {
        if (words.length > 0) {
          output.push(translateSimpleCmd(words, depth).join('\n'));
          words = [];
        }
        output.push('|');
      } else {
        flush();
        if (output.length > 0 && output[output.length - 1] !== '|') output.push(';');
      }
    }
  }
  flush();
  return output.join(' ').replace(/\s*;\s*/g, ' ; ').replace(/\s*\|\s*/g, ' | ').trim();
}

/** Translate one shell command according to the tool that runs it. */
export function translateShell(command, language) {
  try {
    const text = language === 'cmd' ? translateCmd(String(command)) : translateBash(String(command));
    return { ok: true, text };
  } catch {
    return { ok: false, text: '' };
  }
}
