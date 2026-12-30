# Always-on-top Agent status overlay for dsh-approval-popup.
# Custom-painted: no child controls, so resizing scales the whole card in one
# paint pass instead of re-laying out labels.
$ErrorActionPreference = 'Stop'

try {
    # Single instance per user session: a reload must not leave the old overlay
    # running next to the new one.
    $script:instanceMutex = $null
    try {
        $script:instanceMutex = New-Object System.Threading.Mutex($false, 'Local\dsh-approval-popup-overlay')
        if (-not $script:instanceMutex.WaitOne(5000)) {
            exit 0
        }
    } catch {
        $script:instanceMutex = $null
    }

    Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class DshOverlayNative {
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool ReleaseCapture();
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);
    [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr hWnd, IntPtr region, bool redraw);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr extra);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint attachTo, bool on);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    delegate bool EnumProc(IntPtr hWnd, IntPtr extra);
    public static System.Collections.Generic.List<IntPtr> FindOverlayWindows(string title) {
        var found = new System.Collections.Generic.List<IntPtr>();
        EnumWindows(delegate(IntPtr hWnd, IntPtr extra) {
            int length = GetWindowTextLength(hWnd);
            if (length == 0) return true;
            var text = new StringBuilder(length + 2);
            GetWindowText(hWnd, text, text.Capacity);
            if (text.ToString() == title) found.Add(hWnd);
            return true;
        }, IntPtr.Zero);
        return found;
    }
    public static uint OwnerPid(IntPtr hWnd) {
        uint pid;
        GetWindowThreadProcessId(hWnd, out pid);
        return pid;
    }
    public static IntPtr FindAppWindow(string titleFragment, int preferredPid) {
        IntPtr byPid = IntPtr.Zero;
        IntPtr visibleMatch = IntPtr.Zero;
        IntPtr hiddenMatch = IntPtr.Zero;
        long visibleArea = -1;
        long hiddenArea = -1;
        uint currentPid = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
        EnumWindows(delegate(IntPtr hWnd, IntPtr extra) {
            int length = GetWindowTextLength(hWnd);
            if (length == 0) return true;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == currentPid) return true;

            string name = "";
            bool nameKnown = false;
            try { name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; nameKnown = true; }
            catch { }
            if (nameKnown && (name.IndexOf("chrome", StringComparison.OrdinalIgnoreCase) >= 0 ||
                              name.IndexOf("msedge", StringComparison.OrdinalIgnoreCase) >= 0 ||
                              name.IndexOf("firefox", StringComparison.OrdinalIgnoreCase) >= 0 ||
                              name.IndexOf("brave", StringComparison.OrdinalIgnoreCase) >= 0 ||
                              name.IndexOf("opera", StringComparison.OrdinalIgnoreCase) >= 0)) {
                return true;
            }

            var text = new StringBuilder(length + 1);
            GetWindowText(hWnd, text, text.Capacity);
            bool titled = titleFragment.Length > 0 &&
                          text.ToString().IndexOf(titleFragment, StringComparison.OrdinalIgnoreCase) >= 0;
            bool visible = IsWindowVisible(hWnd);
            if (!titled && !(visible && preferredPid > 0 && pid == (uint)preferredPid)) return true;

            RECT bounds;
            long area = 0;
            if (GetWindowRect(hWnd, out bounds)) area = (long)(bounds.Right - bounds.Left) * (bounds.Bottom - bounds.Top);
            if (visible && preferredPid > 0 && pid == (uint)preferredPid) byPid = hWnd;
            if (titled) {
                if (visible) {
                    if (area > visibleArea) { visibleArea = area; visibleMatch = hWnd; }
                }
                else if (area > hiddenArea) { hiddenArea = area; hiddenMatch = hWnd; }
            }
            return true;
        }, IntPtr.Zero);
        if (byPid != IntPtr.Zero) return byPid;
        if (visibleMatch != IntPtr.Zero) return visibleMatch;
        return hiddenMatch;
    }
    public static bool FocusWindow(IntPtr hWnd) {
        if (hWnd == IntPtr.Zero) return false;
        // Touch the window's visibility as little as possible: restoring only a
        // minimized window avoids any chance of a stray show/hide.
        if (IsIconic(hWnd)) ShowWindow(hWnd, 9);
        else if (!IsWindowVisible(hWnd)) ShowWindow(hWnd, 5);
        uint other;
        uint ownerThread = GetWindowThreadProcessId(hWnd, out other);
        uint current = GetCurrentThreadId();
        bool attached = ownerThread != current && AttachThreadInput(current, ownerThread, true);
        bool ok = SetForegroundWindow(hWnd);
        if (attached) AttachThreadInput(current, ownerThread, false);
        return ok;
    }
}
'@
    [void][DshOverlayNative]::SetProcessDPIAware()

    # Close overlay windows left behind by an older process (started before the
    # single-instance mutex existed); otherwise a second circle stays visible.
    try {
        $stale = [DshOverlayNative]::FindWindow($null, 'dsh-approval-popup-overlay')
        $guard = 0
        while ($stale -ne [IntPtr]::Zero -and $guard -lt 20) {
            [void][DshOverlayNative]::PostMessage($stale, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
            Start-Sleep -Milliseconds 120
            $stale = [DshOverlayNative]::FindWindow($null, 'dsh-approval-popup-overlay')
            $guard++
        }
    } catch {}

    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName Microsoft.VisualBasic
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $logHome = $env:DSH_HOME
    if ([string]::IsNullOrWhiteSpace($logHome)) { $logHome = Join-Path $HOME '.dsh' }
    $errorLog = Join-Path $logHome 'dsh-approval-popup\overlay-error.log'
    function Redact-Secrets([string]$text) {
        $text = [regex]::Replace($text, '(?i)sk-[A-Za-z0-9_-]{6,}', 'sk-***')
        $text = [regex]::Replace($text, '(?i)(authorization\s*:\s*bearer\s+)[^\s]+', '$1***')
        $text = [regex]::Replace($text, '(?i)(api[_-]?key\s*[=:]\s*)[^\s&]+', '$1***')
        return $text
    }
    [System.Windows.Forms.Application]::SetUnhandledExceptionMode([System.Windows.Forms.UnhandledExceptionMode]::CatchException)
    [System.Windows.Forms.Application]::add_ThreadException({
        param($sender, $args)
        try {
            [IO.File]::AppendAllText($errorLog, "$(Get-Date -Format o)`n$(Redact-Secrets $args.Exception.ToString())`n`n")
        } catch {}
    })

    Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class DshMenuWatcher {
    const int WH_MOUSE_LL = 14;
    const int WM_LBUTTONDOWN = 0x0201;
    const int WM_RBUTTONDOWN = 0x0204;
    const int WM_MBUTTONDOWN = 0x0207;
    const uint WM_APP_OUTSIDE = 0x8001;
    delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr extra; }
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hk);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hk, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
    static HookProc proc;
    static IntPtr hook = IntPtr.Zero;
    static IntPtr target = IntPtr.Zero;
    public static void Start(IntPtr hwnd) {
        Stop();
        target = hwnd;
        proc = Callback;
        hook = SetWindowsHookEx(WH_MOUSE_LL, proc, GetModuleHandle(null), 0);
    }
    public static void Stop() {
        if (hook != IntPtr.Zero) { UnhookWindowsHookEx(hook); hook = IntPtr.Zero; }
        target = IntPtr.Zero;
    }
    public static bool Active { get { return hook != IntPtr.Zero; } }
    static IntPtr Callback(int nCode, IntPtr wParam, IntPtr lParam) {
        if (nCode >= 0 && target != IntPtr.Zero) {
            int msg = wParam.ToInt32();
            if (msg == WM_LBUTTONDOWN || msg == WM_RBUTTONDOWN || msg == WM_MBUTTONDOWN) {
                var info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                RECT r;
                if (GetWindowRect(target, out r)) {
                    bool inside = info.pt.X >= r.Left && info.pt.X < r.Right && info.pt.Y >= r.Top && info.pt.Y < r.Bottom;
                    if (!inside) PostMessage(target, WM_APP_OUTSIDE, IntPtr.Zero, IntPtr.Zero);
                }
            }
        }
        return CallNextHookEx(hook, nCode, wParam, lParam);
    }
}

public static class DshOverlayUi {
    public static GraphicsPath RoundRect(Rectangle rect, int radius) {
        var path = new GraphicsPath();
        int d = Math.Min(radius * 2, Math.Min(rect.Width, rect.Height));
        if (d <= 0) { path.AddRectangle(rect); return path; }
        path.AddArc(rect.X, rect.Y, d, d, 180, 90);
        path.AddArc(rect.Right - d, rect.Y, d, d, 270, 90);
        path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
        path.AddArc(rect.X, rect.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }
}

public class DshOverlayForm : Form {
    public DshOverlayForm() {
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.White;
        DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.AllPaintingInWmPaint, true);
        SetStyle(ControlStyles.OptimizedDoubleBuffer, true);
    }

    protected override bool ShowWithoutActivation {
        get { return true; }
    }

    protected override CreateParams CreateParams {
        get {
            var cp = base.CreateParams;
            cp.ClassStyle |= 0x00020000;
            cp.ExStyle |= 0x08000000;
            cp.ExStyle |= 0x00000080;
            return cp;
        }
    }
}

public class DshMenuForm : Form {
    public Action OutsideClick;
    public DshMenuForm() {
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.White;
        Cursor = Cursors.Default;
        DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.AllPaintingInWmPaint, true);
        SetStyle(ControlStyles.OptimizedDoubleBuffer, true);
        SetStyle(ControlStyles.UserPaint, true);
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x8001) {
            var handler = OutsideClick;
            if (handler != null) handler();
            return;
        }
        // Always show the standard arrow over the menu, even if the window below
        // it (the overlay) would set a move cursor.
        if (m.Msg == 0x0020) {
            Cursor.Current = Cursors.Default;
            m.Result = new IntPtr(1);
            return;
        }
        base.WndProc(ref m);
    }
}
'@

    $dshHome = $env:DSH_HOME
    if ([string]::IsNullOrWhiteSpace($dshHome)) { $dshHome = Join-Path $HOME '.dsh' }
    $statePath = Join-Path $dshHome 'dsh-approval-popup\floating.json'
    $sizePath = Join-Path $dshHome 'dsh-approval-popup\floating-size.json'
    $positionPath = Join-Path $dshHome 'dsh-approval-popup\floating-position.json'
    $edgePath = Join-Path $dshHome 'dsh-approval-popup\floating-edge.json'
    $commandPath = Join-Path $dshHome 'dsh-approval-popup\overlay-command.json'
    $pidPath = Join-Path $dshHome 'dsh-approval-popup\overlay.pid'
    # Lets the host ask "is an overlay already running?" before spawning another.
    # The file holds two lines: the pid and a unix-ms heartbeat refreshed by
    # the poll timer. Without the heartbeat a stale pid reused by an unrelated
    # process would make the host believe an overlay is still alive forever.
    $script:pidBeatAt = 0
    function Write-OverlayPid {
        $stamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        try {
            [IO.File]::WriteAllText($pidPath, ("{0}`n{1}" -f $PID, $stamp), (New-Object Text.UTF8Encoding($false)))
            $script:pidBeatAt = $stamp
        } catch {}
    }
    Write-OverlayPid
    # Start from wall-clock milliseconds so a restarted overlay never reuses a
    # sequence number the host has already consumed.
    $script:commandSeq = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $scale = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero).DpiX / 96
    $baseWidth = 480
    $baseHeight = 170
    $rowHeight = 58

    $iconPath = Join-Path $PSScriptRoot 'dsh-icon.png'
    $script:icon = $null
    if (Test-Path $iconPath) {
        try { $script:icon = [System.Drawing.Image]::FromFile($iconPath) } catch { $script:icon = $null }
    }
    $form = New-Object DshOverlayForm
    $form.ClientSize = New-Object System.Drawing.Size([int]($baseWidth * $scale), [int]($baseHeight * $scale))
    # Invisible title (tool window, no border): used to find and close stale
    # overlay windows from a previous process.
    $form.Text = 'dsh-approval-popup-overlay'

    $script:state = $null
    $script:expanded = $false
    $script:userWidth = $null
    $script:dots = 0
    $script:positioned = $false
    $script:resize = $null
    $script:startMouse = $null
    $script:startBounds = $null
    $script:fontCache = @{}
    $script:startedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $script:staleTicks = 0
    $script:layoutKey = ''
    $script:buttonHover = $false
    $script:lastSavedPosition = $null
    # Edge-hidden (circle tab) mode.
    $script:edgeHidden = $false
    $script:edge = 'right'
    $script:edgeY = 0
    $script:spinAngle = 0
    # Alert pulse for the folded tab: any pending approval / app request /
    # question makes the circle pulse; high-risk alerts pulse red.
    $script:alertKind = ''
    $script:alertHigh = $false
    $script:pulseAngle = 0
    $script:cardBounds = $null
    $script:edgeStateLoaded = $false
    # The overlay window is shown through the Win32 API, so WinForms'
    # Form.Visible stays false; track the real state ourselves.
    $script:shown = $false
    $script:scriptStartedUtc = (Get-Date).ToUniversalTime()
    $script:scriptStamp = $null
    try { $script:scriptStamp = (Get-Item $PSCommandPath).LastWriteTimeUtc } catch {}

    $work = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea

    function Get-SavedPosition {
        try {
            if (-not (Test-Path $positionPath)) { return $null }
            $saved = Get-Content -Raw -LiteralPath $positionPath -Encoding UTF8 | ConvertFrom-Json
            $x = [int]$saved.x
            $y = [int]$saved.y
            return New-Object System.Drawing.Point($x, $y)
        } catch {
            return $null
        }
    }

    function Save-Position {
        if (-not $form.IsHandleCreated) { return }
        $point = New-Object System.Drawing.Point($form.Left, $form.Top)
        if ($null -ne $script:lastSavedPosition -and $script:lastSavedPosition -eq $point) { return }
        $script:lastSavedPosition = $point
        try {
            $json = ConvertTo-Json @{ x = $point.X; y = $point.Y } -Compress
            [IO.File]::WriteAllText($positionPath, $json, (New-Object Text.UTF8Encoding($false)))
        } catch {}
    }

    function Get-SavedEdgeState {
        try {
            if (-not (Test-Path $edgePath)) { return $null }
            $saved = Get-Content -Raw -LiteralPath $edgePath -Encoding UTF8 | ConvertFrom-Json
            return @{
                hidden = ($saved.hidden -eq $true)
                edge = if ([string]$saved.edge -eq 'left') { 'left' } else { 'right' }
                y = [int]$saved.y
            }
        } catch {
            return $null
        }
    }

    function Save-EdgeState {
        try {
            $json = ConvertTo-Json @{
                hidden = $script:edgeHidden
                edge = $script:edge
                y = [int]$script:edgeY
            } -Compress
            [IO.File]::WriteAllText($edgePath, $json, (New-Object Text.UTF8Encoding($false)))
        } catch {}
    }

    function Get-Font([double]$size, [bool]$bold) {
        $size = [Math]::Round($size * 2) / 2
        $key = ('{0:N1}|{1}' -f $size, $bold)
        if (-not $script:fontCache.ContainsKey($key)) {
            $style = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
            $script:fontCache[$key] = New-Object System.Drawing.Font('Microsoft YaHei UI', $size, $style)
        }
        return $script:fontCache[$key]
    }

    function Get-EdgeShapePath {
        # One rounded end (the circle) and one square end (the screen edge).
        $path = New-Object System.Drawing.Drawing2D.GraphicsPath
        $x = 0
        $y = 0
        $right = [Math]::Max(1, $form.Width)
        $bottom = [Math]::Max(1, $form.Height)
        $size = $bottom
        if ($script:edge -eq 'right') {
            # Circle on the left, rectangle running to the right screen edge.
            $path.AddArc($x, $y, $size, $size, 90, 180)
            $path.AddLine(($x + $size / 2), $y, $right, $y)
            $path.AddLine($right, $y, $right, $bottom)
            $path.AddLine($right, $bottom, ($x + $size / 2), $bottom)
        }
        else {
            # Circle on the right, rectangle running to the left screen edge.
            $path.AddArc(($right - $size), $y, $size, $size, 270, 180)
            $path.AddLine(($right - $size / 2), $bottom, $x, $bottom)
            $path.AddLine($x, $bottom, $x, $y)
            $path.AddLine($x, $y, ($right - $size / 2), $y)
        }
        $path.CloseFigure()
        return $path
    }

    function Apply-RoundRegion {
        if (-not $form.IsHandleCreated) { return }
        if ($form.Width -le 1 -or $form.Height -le 1) { return }
        if ($script:edgeHidden) {
            # The circle end is fully rounded; the screen-edge end stays square.
            $path = Get-EdgeShapePath
            try {
                $form.Region = New-Object System.Drawing.Region($path)
            } catch {}
            $path.Dispose()
            return
        }
        $form.Region = $null
        $unit = $scale
        if ($form.Width -gt 0) { $unit = $form.Width / $baseWidth }
        $diameter = [int](36 * $unit)
        $region = [DshOverlayNative]::CreateRoundRectRgn(0, 0, $form.Width + 1, $form.Height + 1, $diameter, $diameter)
        [void][DshOverlayNative]::SetWindowRgn($form.Handle, $region, $false)
    }
    Apply-RoundRegion

    function Get-Ratio {
        $width = if ($null -ne $script:userWidth) { $script:userWidth } else { [double]$script:state.width }
        if ($width -lt 320) { $width = 320 }
        if ($width -gt 900) { $width = 900 }
        return $width / $baseWidth
    }

    function Set-WindowBounds([int]$x, [int]$y, [int]$w, [int]$h) {
        if (-not $form.IsHandleCreated) {
            $form.ClientSize = New-Object System.Drawing.Size($w, $h)
            $form.Left = $x
            $form.Top = $y
            return
        }
        [void][DshOverlayNative]::SetWindowPos($form.Handle, [IntPtr]::new(-1), $x, $y, $w, $h, 0x0050)
    }

    function Set-FormSize([string]$corner) {
        $state = $script:state
        if ($null -eq $state) { return }
        $sessions = @(Get-ActiveSessions $state)
        $ratio = Get-Ratio
        $unit = $scale * $ratio
        $rows = if ($script:expanded -and $sessions.Count -gt 1) { $sessions.Count - 1 } else { 0 }
        $buttonSpace = if ($sessions.Count -gt 1) { 36 } else { 0 }
        $newWidth = [int]($baseWidth * $unit)
        $newHeight = [int](($baseHeight + $rows * $rowHeight + $buttonSpace) * $unit)
        if ($newWidth -lt 2 -or $newHeight -lt 2) { return }
        if ($script:edgeHidden) {
            # Circle tab: diameter is half the card height, the rectangle that
            # reaches the screen edge is another half diameter wide.
            $diameter = [Math]::Max(28, [int]($newHeight / 2))
            $extension = [Math]::Max(10, [int]($diameter / 2))
            $tabWidth = $diameter + $extension
            $screen = [System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point($form.Left, $form.Top)))
            $area = $screen.WorkingArea
            # Use the physical screen edge so a side taskbar cannot leave a gap.
            $edge = $screen.Bounds
            $left = if ($script:edge -eq 'left') { $edge.Left } else { $edge.Right - $tabWidth }
            $center = if ($script:edgeY -gt 0) { $script:edgeY } else { ($area.Top + $area.Bottom) / 2 }
            $top = [int]($center - $diameter / 2)
            $top = [Math]::Min([Math]::Max($top, $area.Top), [Math]::Max($area.Top, $area.Bottom - $diameter))
            if ($script:edgeY -le 0) { $script:edgeY = [int]($top + $diameter / 2) }
            Set-WindowBounds $left $top $tabWidth $diameter
            Apply-RoundRegion
            $form.Invalidate()
            return
        }
        $left = $form.Left
        $top = $form.Top
        # Clamp against the monitor the window currently lives on, never the
        # primary one: a restored position on a second screen must survive.
        $area = if ($script:positioned) {
            [System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point($form.Left, $form.Top))).WorkingArea
        }
        else {
            $work
        }
        if (-not $script:positioned) {
            $saved = Get-SavedPosition
            if ($null -ne $saved) {
                # Restore onto the monitor the overlay was last used on.
                $area = [System.Windows.Forms.Screen]::FromPoint($saved).WorkingArea
                $left = $saved.X
                $top = $saved.Y
            }
            else {
                $left = $work.Right - $newWidth - [int](24 * $scale)
                $top = $work.Bottom - $newHeight - [int](24 * $scale)
            }
            $script:positioned = $true
        }
        elseif ($null -ne $script:startBounds) {
            $start = $script:startBounds
            switch ($corner) {
                'tl' { $left = $start.Right - $newWidth; $top = $start.Bottom - $newHeight }
                'tr' { $left = $start.Left; $top = $start.Bottom - $newHeight }
                'bl' { $left = $start.Right - $newWidth; $top = $start.Top }
                default { $left = $start.Left; $top = $start.Top }
            }
            $area = [System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point($left, $top))).WorkingArea
        }
        $left = [Math]::Min([Math]::Max($left, $area.Left), [Math]::Max($area.Left, $area.Right - $newWidth))
        $top = [Math]::Min([Math]::Max($top, $area.Top), [Math]::Max($area.Top, $area.Bottom - $newHeight))
        Set-WindowBounds $left $top $newWidth $newHeight
        Apply-RoundRegion
        $form.Invalidate()
    }

    function Get-SessionTitle($session, $labels) {
        $value = [string]$session.title
        if ([string]::IsNullOrWhiteSpace($value) -or $value -match '^session-[0-9a-fA-F-]+$') {
            $value = [string]$labels.untitled
        }
        return $value
    }

    function Get-ActiveSessions($state) {
        if ($null -eq $state) { return @() }
        $idle = ([string][char]0x7A7A) + ([string][char]0x95F2)
        return @($state.sessions | Where-Object { [string]$_.status -ne $idle })
    }

    function Get-DropdownRect([double]$unit) {
        $width = [int](86 * $unit)
        $height = [int](28 * $unit)
        $x = [int]($form.Width - 24 * $unit - $width)
        $y = [int]($form.Height - 14 * $unit - $height)
        return New-Object System.Drawing.Rectangle($x, $y, $width, $height)
    }

    function Draw-EdgeHidden($g) {
        $state = $script:state
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.Clear([System.Drawing.Color]::White)

        $accent = [System.Drawing.Color]::FromArgb(37, 99, 235)
        if ($null -ne $state -and -not [string]::IsNullOrWhiteSpace([string]$state.accent)) {
            try { $accent = [System.Drawing.ColorTranslator]::FromHtml([string]$state.accent) } catch {}
        }
        $w = $form.Width
        $h = $form.Height
        $circleX = if ($script:edge -eq 'right') { 0 } else { $w - $h }
        $centerX = $circleX + $h / 2
        $centerY = $h / 2
        $active = $null -ne $state -and @(Get-ActiveSessions $state).Count -gt 0

        # A pending question / escalation / app request pulses the circle in the
        # accent colour; high-risk alerts (and every app request) pulse red.
        $alertActive = ($script:alertKind -ne '')
        $alertHigh = $script:alertHigh
        $pulse = 0.0
        if ($alertActive) {
            $pulse = (1 + [Math]::Sin($script:pulseAngle * [Math]::PI / 180)) / 2
        }
        $led = $accent
        if ($alertActive -and $alertHigh) {
            $led = [System.Drawing.Color]::FromArgb(220, 38, 38)
        }

        # Tinted tab so the rectangle reads as attached to the edge instead of
        # blending into a light desktop, plus a thin outline around the whole
        # shape. The tint is stronger while an Agent is working and pulses
        # while an alert is waiting.
        $strength = if ($alertActive) { 0.12 + 0.40 * $pulse } elseif ($active) { 0.20 } else { 0.10 }
        $tint = [System.Drawing.Color]::FromArgb(
            255,
            [int](255 - (255 - $led.R) * $strength),
            [int](255 - (255 - $led.G) * $strength),
            [int](255 - (255 - $led.B) * $strength)
        )
        $shape = Get-EdgeShapePath
        $tintBrush = New-Object System.Drawing.SolidBrush($tint)
        $g.FillPath($tintBrush, $shape)
        $tintBrush.Dispose()
        $outline = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(150, $led.R, $led.G, $led.B), [float](1.2 * $scale))
        $g.DrawPath($outline, $shape)
        $outline.Dispose()
        $shape.Dispose()

        if ($null -ne $script:icon) {
            # The whale must stay complete: fit it inside the circle.
            $iconSize = [int]($h * 0.58)
            $ix = [int]($centerX - $iconSize / 2)
            $iy = [int]($centerY - $iconSize / 2)
            $g.DrawImage($script:icon, (New-Object System.Drawing.Rectangle($ix, $iy, $iconSize, $iconSize)))
        }

        $inset = [Math]::Max(2.0, 2.6 * $scale)
        $ringRect = New-Object System.Drawing.RectangleF(
            [float]($circleX + $inset),
            [float]$inset,
            [float]($h - $inset * 2),
            [float]($h - $inset * 2)
        )
        if ($alertActive) {
            # Soft glow ring that breathes with the pulse.
            $glowAlpha = [int](40 + 120 * $pulse)
            $glowWidth = [float]((2.5 + 4.0 * $pulse) * $scale)
            $glowPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb($glowAlpha, $led.R, $led.G, $led.B), $glowWidth)
            $g.DrawEllipse($glowPen, $ringRect)
            $glowPen.Dispose()
        }
        if (-not $active -and -not $alertActive) {
            $pen = New-Object System.Drawing.Pen($accent, [float](2.0 * $scale))
            $g.DrawEllipse($pen, $ringRect)
            $pen.Dispose()
        }
        else {
            # A faint full ring keeps the circle readable, while three clearly
            # separated bands sweep around it. Each band is a bright head with a
            # short fading tail. While an alert is pending the bands brighten
            # and dim with the pulse and switch to the alert colour.
            $ringAlpha = if ($alertActive) { [int](70 + 150 * $pulse) } else { 45 }
            $ringWidthFactor = if ($alertActive) { 1.8 + 1.8 * $pulse } else { 1.6 }
            $ringWidth = [float]($ringWidthFactor * $scale)
            $basePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb($ringAlpha, $led.R, $led.G, $led.B), $ringWidth)
            $g.DrawEllipse($basePen, $ringRect)
            $basePen.Dispose()
            $bandFactor = if ($alertActive) { 0.45 + 0.55 * $pulse } else { 1.0 }
            for ($band = 0; $band -lt 3; $band++) {
                $head = ($script:spinAngle + $band * 120) % 360
                for ($tail = 0; $tail -lt 6; $tail++) {
                    $alpha = [int]((255 - $tail * 40) * $bandFactor)
                    if ($alpha -lt 30) { continue }
                    $start = $head - $tail * 8
                    $width = [float]([Math]::Max(1.0, (4.2 - $tail * 0.6) * $scale))
                    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb($alpha, $led.R, $led.G, $led.B), $width)
                    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
                    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
                    $g.DrawArc($pen, $ringRect, $start, 20)
                    $pen.Dispose()
                }
            }
        }
    }

    function Draw-Overlay($g) {
        $state = $script:state
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.Clear([System.Drawing.Color]::White)
        $ratio = if ($form.Width -gt 0) { $form.Width / ($baseWidth * $scale) } else { 1 }
        $unit = $scale * $ratio
        $labels = if ($null -ne $state) { $state.labels } else { $null }
        $accentColor = [System.Drawing.Color]::FromArgb(37, 99, 235)
        if ($null -ne $state -and -not [string]::IsNullOrWhiteSpace([string]$state.accent)) {
            try { $accentColor = [System.Drawing.ColorTranslator]::FromHtml([string]$state.accent) } catch {}
        }
        $accentBrush = New-Object System.Drawing.SolidBrush($accentColor)
        $g.FillRectangle($accentBrush, 0, 0, [int](8 * $unit), $form.Height)
        $accentBrush.Dispose()

        if ($null -ne $script:icon) {
            $rect = New-Object System.Drawing.Rectangle([int](18 * $unit), [int](18 * $unit), [int](84 * $unit), [int](84 * $unit))
            $g.DrawImage($script:icon, $rect)
        }

        $brandFont = Get-Font (7 * $ratio) $false
        $brandRect = New-Object System.Drawing.Rectangle([int](6 * $unit), [int](106 * $unit), [int](110 * $unit), [int](32 * $unit))
        $brandText = "DeepSeek`nHarness"
        [System.Windows.Forms.TextRenderer]::DrawText($g, $brandText, $brandFont, $brandRect, [System.Drawing.Color]::FromArgb(107, 114, 128), [System.Windows.Forms.TextFormatFlags]::HorizontalCenter -bor [System.Windows.Forms.TextFormatFlags]::VerticalCenter)

        $textX = [int](124 * $unit)
        $textWidth = [Math]::Max(1, [int]($form.Width - $textX - 24 * $unit))
        $titleFont = Get-Font (10.5 * $ratio) $true
        $statusFont = Get-Font (9.5 * $ratio) $false
        $smallFont = Get-Font (8.5 * $ratio) $false
        $primary = [System.Drawing.Color]::FromArgb(17, 24, 39)
        $secondary = [System.Drawing.Color]::FromArgb(107, 114, 128)
        $flags = [System.Windows.Forms.TextFormatFlags]::NoPrefix -bor [System.Windows.Forms.TextFormatFlags]::EndEllipsis -bor [System.Windows.Forms.TextFormatFlags]::SingleLine -bor [System.Windows.Forms.TextFormatFlags]::VerticalCenter
        $sep = [string][char]0x00B7
        $sessions = if ($null -ne $state) { @(Get-ActiveSessions $state) } else { @() }
        $balanceText = if ($null -ne $state -and -not [string]::IsNullOrWhiteSpace([string]$state.balance)) { [string]$state.balance } else { '--' }
        $untitled = if ($null -ne $labels) { [string]$labels.untitled } else { 'Untitled' }

        if ($sessions.Count -eq 0) {
            $titleText = if ($null -ne $labels) { [string]$labels.noSessions } else { 'No active session' }
            $statusText = if ($null -ne $labels) { [string]$labels.waiting } else { 'Waiting for Agent' }
            $usageText = if ($null -ne $labels) { "$($labels.turn) 0 $($labels.round)  $sep  0 $($labels.tokens)" } else { '0 tokens' }
        }
        else {
            $top = $sessions[0]
            $topTitle = Get-SessionTitle $top $labels
            $model = [string]$top.model
            $titleText = if ([string]::IsNullOrWhiteSpace($model)) { $topTitle } else { "$topTitle  $sep  $model" }
            $dots = @('.', '. .', '. . .')[$script:dots % 3]
            $statusText = "$([string]$top.status) $dots"
            $tokens = [double]$top.tokens
            $tokenText = if ($tokens -ge 1000) { '{0:N1}K' -f ($tokens / 1000) } else { [string][int]$tokens }
            $usageText = if ($null -ne $labels) { "$($labels.turn) $($top.turns) $($labels.round)  $sep  $tokenText $($labels.tokens)" } else { "$tokenText tokens" }
            $balanceText = "$balanceText  $sep  $($state.period)"
        }

        $titleRect = New-Object System.Drawing.Rectangle($textX, [int](14 * $unit), $textWidth, [int](30 * $unit))
        [System.Windows.Forms.TextRenderer]::DrawText($g, $titleText, $titleFont, $titleRect, $primary, $flags)
        $statusRect = New-Object System.Drawing.Rectangle($textX, [int](44 * $unit), $textWidth, [int](28 * $unit))
        [System.Windows.Forms.TextRenderer]::DrawText($g, $statusText, $statusFont, $statusRect, $primary, $flags)
        $balanceRect = New-Object System.Drawing.Rectangle($textX, [int](74 * $unit), $textWidth, [int](24 * $unit))
        [System.Windows.Forms.TextRenderer]::DrawText($g, "$($labels.balance) $balanceText", $smallFont, $balanceRect, $secondary, $flags)
        $usageRect = New-Object System.Drawing.Rectangle($textX, [int](98 * $unit), $textWidth, [int](24 * $unit))
        [System.Windows.Forms.TextRenderer]::DrawText($g, $usageText, $smallFont, $usageRect, $secondary, $flags)

        if ($script:expanded -and $sessions.Count -gt 1) {
            for ($i = 1; $i -lt $sessions.Count; $i++) {
                $session = $sessions[$i]
                $rowTitle = Get-SessionTitle $session $labels
                $rowY = [int](($baseHeight + ($i - 1) * $rowHeight) * $unit)
                $lineY = $rowY - [int](10 * $unit)
                $linePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(226, 232, 240), 1)
                $g.DrawLine($linePen, $textX, $lineY, ($form.Width - [int](24 * $unit)), $lineY)
                $linePen.Dispose()
                $rowTitleRect = New-Object System.Drawing.Rectangle($textX, $rowY, $textWidth, [int](26 * $unit))
                $rowModel = [string]$session.model
                $rowText = if ([string]::IsNullOrWhiteSpace($rowModel)) { $rowTitle } else { "$rowTitle  $sep  $rowModel" }
                [System.Windows.Forms.TextRenderer]::DrawText($g, $rowText, $statusFont, $rowTitleRect, $primary, $flags)
                $rowStatusRect = New-Object System.Drawing.Rectangle($textX, ($rowY + [int](26 * $unit)), $textWidth, [int](22 * $unit))
                $rowStatus = "$([string]$session.status)  $sep  $($labels.turn) $($session.turns) $($labels.round)"
                [System.Windows.Forms.TextRenderer]::DrawText($g, $rowStatus, $smallFont, $rowStatusRect, $secondary, $flags)
            }
        }

        if ($sessions.Count -gt 1) {
            $button = Get-DropdownRect $unit
            $buttonPath = [DshOverlayUi]::RoundRect($button, [int](14 * $unit))
            # Hovering the toggle restores the normal arrow cursor and brightens
            # the button; the rest of the card keeps the move cursor.
            $buttonColor = $accentColor
            if ($script:buttonHover) {
                $buttonColor = [System.Drawing.Color]::FromArgb(
                    [Math]::Min(255, [int]$accentColor.R + 48),
                    [Math]::Min(255, [int]$accentColor.G + 48),
                    [Math]::Min(255, [int]$accentColor.B + 48)
                )
            }
            $buttonBrush = New-Object System.Drawing.SolidBrush($buttonColor)
            $g.FillPath($buttonBrush, $buttonPath)
            $buttonBrush.Dispose()
            $buttonPath.Dispose()
            $buttonText = if ($script:expanded) { "^  $($sessions.Count)" } else { "v  $($sessions.Count)" }
            [System.Windows.Forms.TextRenderer]::DrawText($g, $buttonText, $smallFont, $button, [System.Drawing.Color]::White, [System.Windows.Forms.TextFormatFlags]::HorizontalCenter -bor [System.Windows.Forms.TextFormatFlags]::VerticalCenter)
        }
    }

    $form.Add_Paint({
        param($sender, $e)
        try {
            if ($script:edgeHidden) { Draw-EdgeHidden $e.Graphics }
            else { Draw-Overlay $e.Graphics }
        } catch {
            if (-not $script:paintErrorLogged) {
                $script:paintErrorLogged = $true
                try {
                    [IO.File]::AppendAllText($errorLog, "$(Get-Date -Format o)`npaint: $(Redact-Secrets $_.Exception.ToString())`n`n")
                } catch {}
            }
        }
    })

    function Show-OverlayWindow {
        if ($script:shown) { return }
        [void][DshOverlayNative]::SetWindowPos(
            $form.Handle,
            [IntPtr]::new(-1),
            $form.Left,
            $form.Top,
            $form.Width,
            $form.Height,
            0x0050
        )
        [void][DshOverlayNative]::ShowWindow($form.Handle, 4)
        $script:shown = $true
    }

    function Hide-OverlayWindow {
        if (-not $script:shown) { return }
        [void][DshOverlayNative]::ShowWindow($form.Handle, 0)
        $script:shown = $false
    }

    function Test-HostAlive([int]$processId) {
        # The DSH host that spawned this overlay; a dead host must take the
        # overlay with it (the plugin may have been uninstalled mid-session).
        if ($processId -le 0) { return $true }
        try {
            $null = [System.Diagnostics.Process]::GetProcessById($processId)
            return $true
        } catch {
            return $false
        }
    }

    function Apply-State($state) {
        $script:state = $state
        $alert = $state.alert
        if ($null -ne $alert -and -not [string]::IsNullOrWhiteSpace([string]$alert.kind)) {
            $script:alertKind = [string]$alert.kind
            $script:alertHigh = ($alert.highRisk -eq $true)
        }
        else {
            $script:alertKind = ''
            $script:alertHigh = $false
        }
        $visible = ($state.enabled -eq $true) -and (($state.condition -eq 'always') -or ($state.appVisible -ne $true))
        if (-not $visible) {
            Hide-Menu
            Hide-OverlayWindow
            return
        }
        $ratio = Get-Ratio
        $sessions = @(Get-ActiveSessions $state)
        $rows = if ($script:expanded -and $sessions.Count -gt 1) { $sessions.Count - 1 } else { 0 }
        $key = "$($state.width)|$($script:userWidth)|$($script:expanded)|$($sessions.Count)|$($state.accent)|$($script:edgeHidden)|$($script:edge)"
        if ($key -ne $script:layoutKey -or -not $script:positioned) {
            $script:layoutKey = $key
            Set-FormSize 'br'
        }
        else {
            $form.Invalidate()
        }
        # Setting TopMost re-raises the window, which would cover the open menu.
        if (-not $menuForm.Visible) { $form.TopMost = $true }
        if (-not $script:shown) {
            Show-OverlayWindow
        }
        else {
            # While the context menu is open, do not touch the overlay's z-order:
            # the menu's own timer keeps it on top.
            if (-not $menuForm.Visible) {
                [void][DshOverlayNative]::SetWindowPos($form.Handle, [IntPtr]::new(-1), 0, 0, 0, 0, 0x0013)
            }
        }
    }

    $poll = New-Object System.Windows.Forms.Timer
    $poll.Interval = 700
    $poll.Add_Tick({
        try {
            # Heartbeat: the host only trusts overlay.pid while it is fresh.
            $beatNow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            if (($beatNow - $script:pidBeatAt) -gt 2000) { Write-OverlayPid }
            # Reload the script when it changes on disk, so a Beta fix does not
            # require restarting DSH together with its long-lived overlay.
            if ($null -ne $script:scriptStamp) {
                try {
                    $stamp = (Get-Item $PSCommandPath).LastWriteTimeUtc
                    if ($stamp -ne $script:scriptStamp -and ((Get-Date).ToUniversalTime() - $script:scriptStartedUtc).TotalSeconds -gt 6) {
                        $script:scriptStamp = $stamp
                        Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -ArgumentList @('-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', $PSCommandPath) -WindowStyle Hidden
                        # Hard exit: Application.Exit() can leave the message loop
                        # alive, which used to leave the old overlay on screen.
                        [Environment]::Exit(0)
                        return
                    }
                } catch {}
            }
            if (-not (Test-Path $statePath)) {
                # The plugin may have been uninstalled; only give up after ~28s.
                $script:staleTicks++
                if ($script:staleTicks -gt 40) { $form.Close() }
                Hide-OverlayWindow
                return
            }
            $state = Get-Content -Raw -LiteralPath $statePath -Encoding UTF8 | ConvertFrom-Json
            # Parent check: never outlive the DSH host that started us.
            if (-not (Test-HostAlive ([int]$state.dshPid))) {
                try { $form.Close() } catch {}
                return
            }
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            if ([double]$state.ts -lt ($script:startedAt - 10000)) {
                Hide-OverlayWindow
                return
            }
            if (($now - [double]$state.ts) -gt 30000) {
                # A stale file during DSH startup must not kill the overlay; only
                # give up after ~30s of no heartbeat from the host.
                $script:staleTicks++
                if ($script:staleTicks -gt 40) { $form.Close() }
                return
            }
            $script:staleTicks = 0
            Apply-State $state
        } catch {
            if (-not $script:pollErrorLogged) {
                $script:pollErrorLogged = $true
                try {
                    [IO.File]::AppendAllText($errorLog, "$(Get-Date -Format o)`npoll: $(Redact-Secrets $_.Exception.ToString())`n`n")
                } catch {}
            }
            Hide-OverlayWindow
        }
    })

    $animate = New-Object System.Windows.Forms.Timer
    $animate.Interval = 420
    $animate.Add_Tick({
        $script:dots++
        if ($script:shown) { $form.Invalidate() }
    })

    # Spinning light bands for the edge-hidden tab while an Agent is working.
    $spin = New-Object System.Windows.Forms.Timer
    $spin.Interval = 33
    $spin.Add_Tick({
        if (-not $script:edgeHidden) { return }
        if ($null -eq $script:state) { return }
        $alertActive = ($script:alertKind -ne '')
        if (-not $alertActive -and @(Get-ActiveSessions $script:state).Count -eq 0) { return }
        $script:spinAngle = ($script:spinAngle + 7) % 360
        if ($alertActive) { $script:pulseAngle = ($script:pulseAngle + 11) % 360 }
        $form.Invalidate()
    })

    $form.Add_MouseDown({
        param($sender, $e)
        if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Hide-Menu }
        if ($script:edgeHidden) {
            # Clicking the tab brings the full card back.
            if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Set-EdgeHidden $false }
            return
        }
        if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
        $pos = $e.Location
        $corner = 22 * $scale
        $left = $pos.X -le $corner
        $right = $pos.X -ge ($form.Width - $corner)
        $top = $pos.Y -le $corner
        $bottom = $pos.Y -ge ($form.Height - $corner)
        $sessions = @(Get-ActiveSessions $script:state)
        $unit = if ($form.Width -gt 0) { $form.Width / $baseWidth } else { $scale }
        if ($sessions.Count -gt 1) {
            $button = Get-DropdownRect $unit
            if ($button.Contains($pos)) {
                $script:expanded = -not $script:expanded
                $script:startBounds = $form.Bounds
                Set-FormSize 'br'
                $script:startBounds = $null
                return
            }
        }
        if (($left -or $right) -and ($top -or $bottom)) {
            $script:resize = if ($left -and $top) { 'tl' } elseif ($right -and $top) { 'tr' } elseif ($left -and $bottom) { 'bl' } else { 'br' }
            $script:startMouse = [System.Windows.Forms.Cursor]::Position
            $script:startBounds = $form.Bounds
            return
        }
        [void][DshOverlayNative]::ReleaseCapture()
        [void][DshOverlayNative]::SendMessage($form.Handle, 0xA1, [IntPtr]::new(2), [IntPtr]::Zero)
    })

    $form.Add_MouseMove({
        param($sender, $e)
        # While the menu is open the overlay must not assert the move cursor.
        if ($menuForm.Visible) { $form.Cursor = [System.Windows.Forms.Cursors]::Default; return }
        if ($script:edgeHidden) {
            $form.Cursor = [System.Windows.Forms.Cursors]::Hand
            return
        }
        $pos = $e.Location
        $sessions = @(Get-ActiveSessions $script:state)
        $unit = if ($form.Width -gt 0) { $form.Width / $baseWidth } else { $scale }
        $overButton = $false
        if ($sessions.Count -gt 1) {
            $button = Get-DropdownRect $unit
            $overButton = $button.Contains($pos)
        }
        if ($overButton -ne $script:buttonHover) {
            $script:buttonHover = $overButton
            $form.Invalidate()
        }
        if ($overButton) {
            $form.Cursor = [System.Windows.Forms.Cursors]::Default
        }
        else {
            $corner = 22 * $scale
            $isCorner = ($pos.X -le $corner -or $pos.X -ge ($form.Width - $corner)) -and ($pos.Y -le $corner -or $pos.Y -ge ($form.Height - $corner))
            $form.Cursor = if ($isCorner) { [System.Windows.Forms.Cursors]::SizeNWSE } else { [System.Windows.Forms.Cursors]::SizeAll }
        }
        if ($null -eq $script:resize) { return }
        $delta = [System.Windows.Forms.Cursor]::Position
        $dx = $delta.X - $script:startMouse.X
        $sign = if ($script:resize -eq 'tr' -or $script:resize -eq 'br') { 1 } else { -1 }
        $newWidth = [Math]::Max(320 * $scale, $script:startBounds.Width + $sign * $dx)
        $script:userWidth = $newWidth / $scale
        Set-FormSize $script:resize
    })

    function Set-EdgeHidden([bool]$hidden) {
        if ($hidden -eq $script:edgeHidden) { return }
        if ($hidden) {
            $center = New-Object System.Drawing.Point(
                [int]($form.Left + $form.Width / 2),
                [int]($form.Top + $form.Height / 2)
            )
            $area = [System.Windows.Forms.Screen]::FromPoint($center).WorkingArea
            $script:edge = if (($center.X - $area.Left) -lt ($area.Right - $center.X)) { 'left' } else { 'right' }
            $script:edgeY = [int]$center.Y
            if ($script:shown) { $script:cardBounds = $form.Bounds }
            $script:edgeHidden = $true
            Save-EdgeState
        }
        else {
            $script:edgeHidden = $false
            Save-EdgeState
            if ($null -ne $script:cardBounds) {
                $script:startBounds = $script:cardBounds
            }
            else {
                $script:positioned = $false
            }
        }
        if ($null -ne $script:state) { Set-FormSize 'br' }
        $script:startBounds = $null
        $form.Invalidate()
    }

    function Send-OverlayCommand([string]$action, [string]$kind) {
        $script:commandSeq++
        $payload = @{ seq = $script:commandSeq; action = $action }
        if (-not [string]::IsNullOrWhiteSpace($kind)) { $payload.kind = $kind }
        try {
            [IO.File]::WriteAllText(
                $commandPath,
                (ConvertTo-Json $payload -Compress),
                (New-Object Text.UTF8Encoding($false))
            )
        } catch {}
    }

    function Get-FocusState {
        if ($null -ne $script:state) { return $script:state }
        # The first menu action can happen before the first poll tick; read the
        # state file directly so we never match on a stale or empty state.
        try {
            if (Test-Path $statePath) {
                return (Get-Content -Raw -LiteralPath $statePath -Encoding UTF8 | ConvertFrom-Json)
            }
        } catch {}
        return $null
    }

    function Focus-DshWindow {
        $state = Get-FocusState
        $target = 0
        if ($null -ne $state) { $target = [int]$state.dshPid }
        # Match by owning process name only: a browser tab with the same title
        # must never be raised instead of the app.
        $handle = [DshOverlayNative]::FindAppWindow('DeepSeek Harness', $target)
        if ($handle -eq [IntPtr]::Zero) { return }
        [void][DshOverlayNative]::FocusWindow($handle)
    }

    function Get-Label([string]$name, [string]$fallback) {
        if ($null -ne $script:state -and $null -ne $script:state.labels) {
            $value = [string]$script:state.labels.$name
            if (-not [string]::IsNullOrWhiteSpace($value)) { return $value }
        }
        return $fallback
    }

    # Custom-drawn context menu: DPI-scaled, rounded, no first-click loss.
    $menuFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.5, [System.Drawing.FontStyle]::Regular)
    $menuFontBold = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.5, [System.Drawing.FontStyle]::Bold)
    $menuForm = New-Object DshMenuForm
    $menuForm.Font = $menuFont
    $menuForm.KeyPreview = $true
    $menuForm.Cursor = [System.Windows.Forms.Cursors]::Default
    $script:menuRows = @()
    $script:menuHover = ''

    function Get-MenuText([string]$id) {
        switch ($id) {
            'edge' {
                if ($script:edgeHidden) { return (Get-Label 'menuEdgeShow' 'Show full overlay') }
                return (Get-Label 'menuEdgeHide' 'Hide at screen edge')
            }
            'close' { return (Get-Label 'menuClose' 'Close overlay') }
            'return' { return (Get-Label 'menuReturn' 'Back to DSH') }
            'return-settings' { return (Get-Label 'menuReturnSettings' 'Back to DSH and open approval settings') }
            'preview-normal' { return (Get-Label 'previewNormal' 'Preview normal reminder') }
            'preview-high' { return (Get-Label 'previewHighRisk' 'Preview high-risk reminder') }
            'preview-question' { return (Get-Label 'previewQuestion' 'Preview question reminder') }
            'preview-app' { return (Get-Label 'previewApp' 'Preview app operation approval') }
        }
        return ''
    }

    function Build-Menu {
        $pad = [int](6 * $scale)
        $itemHeight = [int](30 * $scale)
        $separatorHeight = [int](9 * $scale)
        $textInset = [int](18 * $scale)
        $spec = @(
            @{ id = 'edge' },
            @{ sep = $true },
            @{ id = 'close' },
            @{ sep = $true },
            @{ id = 'return'; bold = $true },
            @{ id = 'return-settings' },
            @{ sep = $true },
            @{ id = 'preview-normal' },
            @{ id = 'preview-high' },
            @{ id = 'preview-question' },
            @{ id = 'preview-app' }
        )
        $rows = @()
        $width = [int](210 * $scale)
        $y = $pad
        foreach ($entry in $spec) {
            if ($entry.sep) {
                $rows += @{ sep = $true; top = $y; height = $separatorHeight }
                $y += $separatorHeight
                continue
            }
            $text = Get-MenuText $entry.id
            $font = if ($entry.bold) { $menuFontBold } else { $menuFont }
            $measured = [System.Windows.Forms.TextRenderer]::MeasureText($text, $font)
            $rows += @{ id = $entry.id; text = $text; bold = [bool]$entry.bold; top = $y; height = $itemHeight }
            $width = [Math]::Max($width, [int]($measured.Width + $textInset * 2))
            $y += $itemHeight
        }
        $script:menuRows = $rows
        $menuForm.ClientSize = New-Object System.Drawing.Size($width, [int]($y + $pad))
    }

    function Set-MenuRegion {
        if (-not $menuForm.IsHandleCreated) { return }
        $diameter = [int](14 * $scale)
        $region = [DshOverlayNative]::CreateRoundRectRgn(0, 0, $menuForm.Width + 1, $menuForm.Height + 1, $diameter, $diameter)
        [void][DshOverlayNative]::SetWindowRgn($menuForm.Handle, $region, $true)
    }

    function Invoke-MenuAction([string]$id) {
        switch ($id) {
            'edge' { Set-EdgeHidden (-not $script:edgeHidden) }
            'close' {
                Send-OverlayCommand 'close' ''
                Hide-OverlayWindow
            }
            'return' { Focus-DshWindow }
            'return-settings' {
                Focus-DshWindow
                Send-OverlayCommand 'settings' ''
            }
            'preview-normal' { Send-OverlayCommand 'preview' 'normal' }
            'preview-high' { Send-OverlayCommand 'preview' 'highRisk' }
            'preview-question' { Send-OverlayCommand 'preview' 'question' }
            'preview-app' { Send-OverlayCommand 'preview' 'app' }
        }
    }

    $menuForm.Add_Paint({
        param($sender, $e)
        try {
            $g = $e.Graphics
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $g.Clear([System.Drawing.Color]::White)
            $pad = [int](6 * $scale)
            $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(226, 232, 240), 1)
            $g.DrawRectangle($borderPen, 0, 0, ($menuForm.ClientSize.Width - 1), ($menuForm.ClientSize.Height - 1))
            $borderPen.Dispose()
            foreach ($row in $script:menuRows) {
                if ($row.sep) {
                    $linePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(226, 232, 240), 1)
                    $lineY = $row.top + [int]($row.height / 2)
                    $g.DrawLine($linePen, ($pad + [int](8 * $scale)), $lineY, ($menuForm.ClientSize.Width - $pad - [int](8 * $scale)), $lineY)
                    $linePen.Dispose()
                    continue
                }
                $rect = New-Object System.Drawing.Rectangle($pad, $row.top, ($menuForm.ClientSize.Width - $pad * 2), $row.height)
                if ($row.id -eq $script:menuHover) {
                    $path = [DshOverlayUi]::RoundRect($rect, [int](8 * $scale))
                    $hoverBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(241, 245, 249))
                    $g.FillPath($hoverBrush, $path)
                    $hoverBrush.Dispose()
                    $path.Dispose()
                }
                $font = if ($row.bold) { $menuFontBold } else { $menuFont }
                $textRect = New-Object System.Drawing.Rectangle(($rect.X + [int](16 * $scale)), $rect.Y, ($rect.Width - [int](32 * $scale)), $rect.Height)
                [System.Windows.Forms.TextRenderer]::DrawText(
                    $g,
                    [string]$row.text,
                    $font,
                    $textRect,
                    [System.Drawing.Color]::FromArgb(17, 24, 39),
                    [System.Windows.Forms.TextFormatFlags]::VerticalCenter -bor [System.Windows.Forms.TextFormatFlags]::NoPrefix -bor [System.Windows.Forms.TextFormatFlags]::EndEllipsis
                )
            }
        } catch {}
    })

    $menuForm.Add_MouseMove({
        param($sender, $e)
        $hover = ''
        foreach ($row in $script:menuRows) {
            if ($row.sep) { continue }
            if ($e.Y -ge $row.top -and $e.Y -lt ($row.top + $row.height)) { $hover = $row.id; break }
        }
        if ($hover -ne $script:menuHover) {
            $script:menuHover = $hover
            $menuForm.Invalidate()
        }
    })

    $menuForm.Add_MouseLeave({
        if ($script:menuHover -ne '') {
            $script:menuHover = ''
            $menuForm.Invalidate()
        }
    })

    $menuForm.Add_MouseDown({
        param($sender, $e)
        # Belt and braces with the global hook: if capture is delivering the
        # click, anything outside the menu rectangle is the dismiss gesture.
        if (-not $menuForm.ClientRectangle.Contains($e.Location)) {
            Hide-Menu
            return
        }
        $picked = ''
        foreach ($row in $script:menuRows) {
            if ($row.sep) { continue }
            if ($e.Y -ge $row.top -and $e.Y -lt ($row.top + $row.height)) { $picked = $row.id; break }
        }
        Hide-Menu
        if ($picked -ne '') { Invoke-MenuAction $picked }
    })

    # The popup never becomes the foreground window, so it cannot rely on
    # Deactivate or mouse capture: a global low-level hook reports clicks that
    # land outside it, and the menu closes on that first click.
    $menuForm.OutsideClick = [Action]{
        Hide-Menu
    }

    $menuForm.Add_KeyDown({
        param($sender, $e)
        if ($e.KeyCode -eq [System.Windows.Forms.Keys]::Escape) { Hide-Menu }
    })

    # Keep re-raising the menu: the overlay asserts its own topmost z-order on a
    # 700ms timer and would otherwise cover the popup.
    $menuRaise = New-Object System.Windows.Forms.Timer
    $menuRaise.Interval = 250
    $menuRaise.Add_Tick({
        if (-not $menuForm.Visible) { $menuRaise.Stop(); return }
        [void][DshOverlayNative]::SetWindowPos($menuForm.Handle, [IntPtr]::new(-1), 0, 0, 0, 0, 0x0013)
    })

    function Hide-Menu {
        if ($menuForm.Visible) { [void]$menuForm.Hide() }
        try { $menuForm.Capture = $false } catch {}
        try { $menuRaise.Stop() } catch {}
        try { [DshMenuWatcher]::Stop() } catch {}
        $script:menuHover = ''
        # The overlay goes back to its move cursor on the next mouse move.
        try { $form.Cursor = [System.Windows.Forms.Cursors]::SizeAll } catch {}
    }

    function Show-Menu {
        Build-Menu
        $script:menuHover = ''
        $cursor = [System.Windows.Forms.Cursor]::Position
        $area = [System.Windows.Forms.Screen]::FromPoint($cursor).WorkingArea
        $x = [Math]::Min($cursor.X, ($area.Right - $menuForm.Width - 4))
        $y = [Math]::Min($cursor.Y, ($area.Bottom - $menuForm.Height - 4))
        $x = [Math]::Max($x, $area.Left)
        $y = [Math]::Max($y, $area.Top)
        $menuForm.Location = New-Object System.Drawing.Point($x, $y)
        $menuForm.Show()
        Set-MenuRegion
        $menuForm.Invalidate()
        # The overlay owns the window under the popup; force the normal arrow for
        # as long as the menu is open so the move cursor never shows through.
        try {
            $form.Cursor = [System.Windows.Forms.Cursors]::Default
            [System.Windows.Forms.Cursor]::Current = [System.Windows.Forms.Cursors]::Default
        } catch {}
        try { [DshMenuWatcher]::Start($menuForm.Handle) } catch {}
        # Capture as a fallback path for the outside-click dismiss.
        try { $menuForm.Capture = $true } catch {}
        $menuRaise.Start()
    }

    $form.Add_MouseUp({
        param($sender, $e)
        if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Right) {
            Show-Menu
            return
        }
        # The circle tab is not draggable and must not overwrite the card position.
        if ($script:edgeHidden) { return }
        $wasResize = $null -ne $script:resize
        $script:resize = $null
        $script:startBounds = $null
        $script:startMouse = $null
        if ($wasResize -and $null -ne $script:userWidth) {
            try {
                [IO.File]::WriteAllText(
                    $sizePath,
                    (ConvertTo-Json @{ width = [int][Math]::Round($script:userWidth) } -Compress),
                    (New-Object Text.UTF8Encoding($false))
                )
            } catch {}
        }
        Apply-RoundRegion
        $form.Invalidate()
        # Remember where the user left the overlay, for the next DSH start.
        Save-Position
    })

    # Peer watchdog: two processes can win the startup race before either window
    # exists. Keep exactly one: the lowest PID survives, everything else closes.
    $script:selfPid = $PID
    $peerWatch = New-Object System.Windows.Forms.Timer
    $peerWatch.Interval = 4000
    $peerWatch.Add_Tick({
        try {
            $peers = [DshOverlayNative]::FindOverlayWindows('dsh-approval-popup-overlay')
            foreach ($handle in $peers) {
                $ownerPid = [DshOverlayNative]::OwnerPid($handle)
                if ($ownerPid -ne 0 -and $ownerPid -ne $script:selfPid -and $ownerPid -lt $script:selfPid) {
                    [Environment]::Exit(0)
                }
            }
            foreach ($handle in $peers) {
                $ownerPid = [DshOverlayNative]::OwnerPid($handle)
                if ($ownerPid -ne 0 -and $ownerPid -ne $script:selfPid) {
                    [void][DshOverlayNative]::PostMessage($handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
                }
            }
        } catch {}
    })
    $peerWatch.Start()

    $form.Add_FormClosed({
        $poll.Stop(); $animate.Stop(); $spin.Stop(); $peerWatch.Stop()
        $poll.Dispose(); $animate.Dispose(); $spin.Dispose(); $peerWatch.Dispose()
        $menuForm.Dispose()
    })

    # Restore the edge-hidden state saved by the previous run.
    $savedEdge = Get-SavedEdgeState
    if ($null -ne $savedEdge) {
        $script:edgeHidden = [bool]$savedEdge.hidden
        $script:edge = $savedEdge.edge
        $script:edgeY = [int]$savedEdge.y
    }
    $poll.Start()
    $animate.Start()
    $spin.Start()
    $context = New-Object System.Windows.Forms.ApplicationContext($form)
    [System.Windows.Forms.Application]::Run($context)
}
catch {
    try {
        $fallback = Join-Path $env:USERPROFILE '.dsh\dsh-approval-popup\overlay-error.log'
        [IO.File]::AppendAllText($fallback, "$(Get-Date -Format o)`n$(Redact-Secrets $_.Exception.ToString())`n`n")
    } catch {}
    exit 3
}
