# Native Windows approval dialog for dsh-approval-popup.
#
# The host writes a UTF-8 JSON payload and passes its path in
# DSH_APPROVAL_PAYLOAD. Exit code 6 = allow once, 7 = reject, anything else =
# the dialog could not be shown (the host falls back to the browser approval UI).
$ErrorActionPreference = 'Stop'

try {
    Add-Type @'
using System.Runtime.InteropServices;
public static class DshDpi {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
    [void][DshDpi]::SetProcessDPIAware()

    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName Microsoft.VisualBasic
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $dialogLogHome = $env:DSH_HOME
    if ([string]::IsNullOrWhiteSpace($dialogLogHome)) { $dialogLogHome = Join-Path $HOME '.dsh' }
    $dialogErrorLog = Join-Path $dialogLogHome 'dsh-approval-popup\dialog-error.log'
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
            [IO.File]::AppendAllText($dialogErrorLog, "$(Get-Date -Format o)`n$(Redact-Secrets $args.Exception.ToString())`n`n")
        } catch {}
    })

    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DshApprovalNative {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint attachTo, bool on);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr SetActiveWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", EntryPoint = "SetClassLongPtrW")] public static extern IntPtr SetClassLongPtr(IntPtr hWnd, int index, IntPtr value);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string appID);
}
'@

    Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

public static class DshUi {
    public static GraphicsPath RoundRect(Rectangle rect, int radius) {
        var path = new GraphicsPath();
        int d = Math.Min(radius * 2, Math.Min(rect.Width, rect.Height));
        if (d <= 0) {
            path.AddRectangle(rect);
            return path;
        }
        path.AddArc(rect.X, rect.Y, d, d, 180, 90);
        path.AddArc(rect.Right - d, rect.Y, d, d, 270, 90);
        path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
        path.AddArc(rect.X, rect.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }
}

public class DshApprovalForm : Form {
    public DshApprovalForm(Icon icon) : this() { Icon = icon; ShowIcon = true; }
    public Func<Keys, bool> KeyInterceptor;
    public Color AccentColor = Color.FromArgb(37, 99, 235);
    public Color SurfaceColor = Color.FromArgb(248, 250, 252);
    public Color BorderColor = Color.FromArgb(226, 232, 240);
    public int CornerRadius = 18;
    public int AccentHeight = 6;
    public float LayoutScale = 1f;

    private int S(int value) {
        return (int)Math.Round(value * LayoutScale);
    }

    public DshApprovalForm() {
        FormBorderStyle = FormBorderStyle.None;
        BackColor = SurfaceColor;
        DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw, true);
    }

    protected override CreateParams CreateParams {
        get {
            var cp = base.CreateParams;
            cp.ClassStyle |= 0x00020000;
            return cp;
        }
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData) {
        var handler = KeyInterceptor;
        if (handler != null && handler(keyData)) return true;
        return base.ProcessCmdKey(ref msg, keyData);
    }

    protected override void OnResize(EventArgs e) {
        base.OnResize(e);
        using (var path = DshUi.RoundRect(new Rectangle(0, 0, Width, Height), S(CornerRadius))) {
            var old = Region;
            Region = new Region(path);
            if (old != null) old.Dispose();
        }
    }

    protected override void OnPaint(PaintEventArgs e) {
        if (Width <= 1 || Height <= 1) return;
        base.OnPaint(e);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
        e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
        var rect = new Rectangle(0, 0, Width - 1, Height - 1);
        using (var path = DshUi.RoundRect(rect, S(CornerRadius))) {
            using (var pen = new Pen(BorderColor, 1)) e.Graphics.DrawPath(pen, path);
            e.Graphics.SetClip(path);
            using (var brush = new SolidBrush(AccentColor)) e.Graphics.FillRectangle(brush, 0, 0, Width, S(AccentHeight));
            e.Graphics.ResetClip();
        }
    }
}

public class DshBadge : Control {
    public Color FillColor = Color.FromArgb(37, 99, 235);
    public Color GlyphColor = Color.White;

    public DshBadge() {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Size = new Size(44, 44);
    }

    protected override void OnPaintBackground(PaintEventArgs e) {
        e.Graphics.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
    }

    protected override void OnPaint(PaintEventArgs e) {
        if (Width <= 1 || Height <= 1) return;
        e.Graphics.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var brush = new SolidBrush(FillColor)) e.Graphics.FillEllipse(brush, 0, 0, Width - 1, Height - 1);
        using (var pen = new Pen(GlyphColor, 3)) {
            float x = Width / 2f;
            e.Graphics.DrawLine(pen, x, Height * 0.28f, x, Height * 0.58f);
            using (var dot = new SolidBrush(GlyphColor)) e.Graphics.FillEllipse(dot, x - 2, Height * 0.70f, 4, 4);
        }
    }
}

public class DshPill : Control {
    public Color FillColor = Color.FromArgb(239, 246, 255);
    public Color TextColor = Color.FromArgb(29, 78, 216);
    public int Radius = 12;

    public DshPill() {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    protected override void OnPaintBackground(PaintEventArgs e) {
        e.Graphics.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
    }

    protected override void OnPaint(PaintEventArgs e) {
        if (Width <= 1 || Height <= 1) return;
        e.Graphics.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        var rect = new Rectangle(0, 0, Width - 1, Height - 1);
        using (var path = DshUi.RoundRect(rect, Radius)) {
            using (var brush = new SolidBrush(FillColor)) e.Graphics.FillPath(brush, path);
        }
        TextRenderer.DrawText(e.Graphics, Text, Font, rect, TextColor, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
    }
}

public class DshCardPanel : Panel {
    public Color FillColor = Color.White;
    public Color BorderColor = Color.FromArgb(226, 232, 240);
    public int Radius = 12;

    public DshCardPanel() {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        BackColor = Color.Transparent;
    }

    protected override void OnPaintBackground(PaintEventArgs e) {
        e.Graphics.Clear(Parent != null ? Parent.BackColor : Color.White);
    }

    protected override void OnPaint(PaintEventArgs e) {
        if (Width <= 1 || Height <= 1) return;
        base.OnPaint(e);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
        e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
        var rect = new Rectangle(0, 0, Width - 1, Height - 1);
        using (var path = DshUi.RoundRect(rect, Radius)) {
            using (var brush = new SolidBrush(FillColor)) e.Graphics.FillPath(brush, path);
            using (var pen = new Pen(BorderColor, 1)) e.Graphics.DrawPath(pen, path);
        }
    }
}

public class DshRoundButton : Button {
    public int Radius = 18;
    public Color FillColor = Color.FromArgb(37, 99, 235);
    public Color HoverColor = Color.FromArgb(29, 78, 216);
    public Color BorderColor = Color.Transparent;
    public Color TextColor = Color.White;
    private bool hover;

    public DshRoundButton() {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        FlatStyle = FlatStyle.Flat;
        FlatAppearance.BorderSize = 0;
        Cursor = Cursors.Hand;
    }

    protected override void OnPaintBackground(PaintEventArgs e) {
        e.Graphics.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
    }

    protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
    protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
    protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

    protected override void OnPaint(PaintEventArgs e) {
        if (Width <= 1 || Height <= 1) return;
        e.Graphics.Clear(Parent != null ? Parent.BackColor : SystemColors.Control);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        var rect = new Rectangle(0, 0, Width - 1, Height - 1);
        using (var path = DshUi.RoundRect(rect, Radius)) {
            using (var brush = new SolidBrush(hover && Enabled ? HoverColor : FillColor)) e.Graphics.FillPath(brush, path);
            if (BorderColor.A > 0) {
                using (var pen = new Pen(BorderColor, 1)) e.Graphics.DrawPath(pen, path);
            }
        }
        if (Focused) {
            using (var focusPath = DshUi.RoundRect(rect, Radius)) {
                using (var pen = new Pen(Color.FromArgb(245, 158, 11), 2)) e.Graphics.DrawPath(pen, focusPath);
            }
        }
        var color = Enabled ? TextColor : Color.FromArgb(148, 163, 184);
        TextRenderer.DrawText(e.Graphics, Text, Font, rect, color, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
    }
}
'@

    $payload = Get-Content -Raw -LiteralPath $env:DSH_APPROVAL_PAYLOAD -Encoding UTF8 | ConvertFrom-Json
    $highRisk = [bool]$payload.highRisk

    if ([string]::IsNullOrWhiteSpace([string]$payload.conversationLabel)) { $payload.conversationLabel = 'Conversation' }
    if ([string]::IsNullOrWhiteSpace([string]$payload.workspaceLabel)) { $payload.workspaceLabel = 'Workspace' }
    if ([string]::IsNullOrWhiteSpace([string]$payload.conversation)) { $payload.conversation = [string]$payload.title }

    if ($highRisk) {
        $accent = [System.Drawing.Color]::FromArgb(220, 38, 38)
        $accentText = [System.Drawing.Color]::White
        $surface = [System.Drawing.Color]::FromArgb(255, 245, 245)
        $border = [System.Drawing.Color]::FromArgb(254, 202, 202)
        $titleColor = [System.Drawing.Color]::FromArgb(153, 27, 27)
        $bodyColor = [System.Drawing.Color]::FromArgb(127, 29, 29)
        $mutedColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
    }
    else {
        $accentHex = [string]$payload.accentColor
        if ([string]::IsNullOrWhiteSpace($accentHex)) { $accentHex = '#1D4ED8' }
        $accentTextHex = [string]$payload.accentTextColor
        if ([string]::IsNullOrWhiteSpace($accentTextHex)) { $accentTextHex = '#FFFFFF' }
        $accent = [System.Drawing.ColorTranslator]::FromHtml($accentHex)
        $accentText = [System.Drawing.ColorTranslator]::FromHtml($accentTextHex)
        $surface = [System.Drawing.Color]::FromArgb(248, 250, 252)
        $border = [System.Drawing.Color]::FromArgb(226, 232, 240)
        $titleColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
        $bodyColor = [System.Drawing.Color]::FromArgb(51, 65, 85)
        $mutedColor = [System.Drawing.Color]::FromArgb(100, 116, 139)
    }

    $fontName = if ($payload.lang -eq 'zh') { 'Microsoft YaHei UI' } else { 'Segoe UI' }
    $titleFont = New-Object System.Drawing.Font($fontName, 15, [System.Drawing.FontStyle]::Bold)
    $subtitleFont = New-Object System.Drawing.Font($fontName, 9.5, [System.Drawing.FontStyle]::Regular)
    $labelFont = New-Object System.Drawing.Font($fontName, 8.5, [System.Drawing.FontStyle]::Regular)
    $valueFont = New-Object System.Drawing.Font($fontName, 9.5, [System.Drawing.FontStyle]::Regular)
    $buttonFont = New-Object System.Drawing.Font($fontName, 9.5, [System.Drawing.FontStyle]::Bold)
    $scale = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero).DpiX / 96
    function S([double]$value) { return [int][Math]::Round($value * $scale) }

    [void][DshApprovalNative]::SetCurrentProcessExplicitAppUserModelID('BlobfishSteelLiu.DshApprovalPopup')

    $formIcon = $null
    $iconPath = Join-Path $PSScriptRoot 'icon.ico'
    if (Test-Path $iconPath) {
        try { $formIcon = [System.Drawing.Icon]::new($iconPath, 256, 256) } catch { }
    }
    if ($null -ne $formIcon) {
        $form = [DshApprovalForm]::new($formIcon)
    }
    else {
        $form = New-Object DshApprovalForm
    }
    $form.Text = [string]$payload.title
    $form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::Dpi
    $form.AutoScaleDimensions = New-Object System.Drawing.SizeF(96, 96)
    $form.LayoutScale = $scale
    $form.ClientSize = New-Object System.Drawing.Size((S 620), (S 500))
    $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
    $workArea = [System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position).WorkingArea
    $left = $workArea.Left + [int](($workArea.Width - $form.Width) / 2)
    $top = $workArea.Top + [int](($workArea.Height - $form.Height) / 2)
    if ($left -lt $workArea.Left) { $left = $workArea.Left }
    if ($top -lt $workArea.Top) { $top = $workArea.Top }
    $form.Location = New-Object System.Drawing.Point($left, $top)
    $form.ShowInTaskbar = $true
    $form.TopMost = $true
    $form.ShowIcon = $true
    $form.Font = $subtitleFont
    $form.AccentColor = $accent
    $form.SurfaceColor = $surface
    $form.BorderColor = $border
    $form.BackColor = $surface

    $badge = New-Object DshBadge
    $badge.Location = New-Object System.Drawing.Point((S 28), (S 30))
    $badge.Size = New-Object System.Drawing.Size((S 44), (S 44))
    $badge.FillColor = $accent
    $badge.GlyphColor = $accentText

    $title = New-Object System.Windows.Forms.Label
    $title.Location = New-Object System.Drawing.Point((S 88), (S 26))
    $title.Size = New-Object System.Drawing.Size((S 400), (S 30))
    $title.Font = $titleFont
    $title.ForeColor = $titleColor
    $title.AutoEllipsis = $true
    if ([string]::IsNullOrWhiteSpace([string]$payload.dialogTitle)) {
        $title.Text = [string]$payload.title
    }
    else {
        $title.Text = [string]$payload.dialogTitle
    }

    $subtitle = New-Object System.Windows.Forms.Label
    $subtitle.Location = New-Object System.Drawing.Point((S 88), (S 58))
    $subtitle.Size = New-Object System.Drawing.Size((S 500), (S 40))
    $subtitle.Font = $subtitleFont
    $subtitle.ForeColor = $bodyColor
    $subtitle.Text = [string]$payload.header

    if ($highRisk) {
        $pill = New-Object DshPill
        $pill.Location = New-Object System.Drawing.Point((S 500), (S 30))
        $pill.Size = New-Object System.Drawing.Size((S 92), (S 24))
        $pill.FillColor = [System.Drawing.Color]::FromArgb(220, 38, 38)
        $pill.TextColor = [System.Drawing.Color]::White
        $pill.Font = New-Object System.Drawing.Font($fontName, 8.5, [System.Drawing.FontStyle]::Bold)
        $pill.Text = [string]$payload.highRiskLabel
        if ([string]::IsNullOrWhiteSpace($pill.Text)) { $pill.Text = 'HIGH RISK' }
        $form.Controls.Add($pill)
    }

    $divider = New-Object System.Windows.Forms.Panel
    $divider.Location = New-Object System.Drawing.Point((S 28), (S 112))
    $divider.Size = New-Object System.Drawing.Size((S 564), 1)
    $divider.BackColor = $border

    $labels = @()
    $values = @()
    $meta = @(
        @{ Label = [string]$payload.conversationLabel; Value = [string]$payload.conversation },
        @{ Label = [string]$payload.workspaceLabel; Value = [string]$payload.workspace }
    )
    $y = S 128
    foreach ($item in $meta) {
        $label = New-Object System.Windows.Forms.Label
        $label.Location = New-Object System.Drawing.Point((S 28), $y)
        $label.Size = New-Object System.Drawing.Size((S 64), (S 20))
        $label.Font = $labelFont
        $label.ForeColor = $mutedColor
        $label.Text = $item.Label
        $labels += $label

        $valueY = $y - [int][Math]::Round(1 * $scale)
        $value = New-Object System.Windows.Forms.Label
        $value.Location = New-Object System.Drawing.Point((S 96), $valueY)
        $value.Size = New-Object System.Drawing.Size((S 496), (S 22))
        $value.Font = $valueFont
        $value.ForeColor = $bodyColor
        $value.AutoEllipsis = $true
        $value.Text = $item.Value
        $values += $value
        $y += S 30
    }

    $toolLabel = New-Object System.Windows.Forms.Label
    $toolLabel.Location = New-Object System.Drawing.Point((S 28), $y)
    $toolLabel.Size = New-Object System.Drawing.Size((S 64), (S 20))
    $toolLabel.Font = $labelFont
    $toolLabel.ForeColor = $mutedColor
    $toolLabel.Text = [string]$payload.toolLabel

    $toolPillY = $y - [int][Math]::Round(2 * $scale)
    $toolPill = New-Object DshPill
    $toolPill.Location = New-Object System.Drawing.Point((S 96), $toolPillY)
    $toolPill.Size = New-Object System.Drawing.Size((S 180), (S 24))
    $toolPill.Radius = S 12
    $toolPill.Font = New-Object System.Drawing.Font($fontName, 8.5, [System.Drawing.FontStyle]::Regular)
    $toolPill.Text = [string]$payload.tool
    if ($highRisk) {
        $toolPill.FillColor = [System.Drawing.Color]::FromArgb(254, 226, 226)
        $toolPill.TextColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
    }
    else {
        $toolPill.FillColor = [System.Drawing.Color]::FromArgb(239, 246, 255)
        $toolPill.TextColor = [System.Drawing.Color]::FromArgb(29, 78, 216)
    }

    $reasonLabel = New-Object System.Windows.Forms.Label
    $reasonLabel.Location = New-Object System.Drawing.Point((S 28), (S 222))
    $reasonLabel.Size = New-Object System.Drawing.Size((S 564), (S 20))
    $reasonLabel.Font = New-Object System.Drawing.Font($fontName, 9, [System.Drawing.FontStyle]::Bold)
    $reasonLabel.ForeColor = $titleColor
    $reasonLabel.Text = [string]$payload.reasonLabel

    $reasonCard = New-Object DshCardPanel
    $reasonCard.Location = New-Object System.Drawing.Point((S 28), (S 246))
    $reasonCard.Size = New-Object System.Drawing.Size((S 564), (S 150))
    $reasonCard.Radius = S 12
    $reasonCard.FillColor = [System.Drawing.Color]::White
    $reasonCard.BorderColor = $border

    $reasonBox = New-Object System.Windows.Forms.TextBox
    $reasonBox.Location = New-Object System.Drawing.Point((S 12), (S 12))
    $reasonBox.Size = New-Object System.Drawing.Size((S 540), (S 126))
    $reasonBox.Multiline = $true
    $reasonBox.ReadOnly = $true
    $reasonBox.WordWrap = $true
    if (([string]$payload.reason).Length -gt 360) {
        $reasonBox.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    }
    else {
        $reasonBox.ScrollBars = [System.Windows.Forms.ScrollBars]::None
    }
    $reasonBox.BorderStyle = [System.Windows.Forms.BorderStyle]::None
    $reasonBox.BackColor = [System.Drawing.Color]::White
    $reasonBox.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
    $reasonBox.Font = New-Object System.Drawing.Font($fontName, 9.5, [System.Drawing.FontStyle]::Regular)
    $reasonBox.Text = [string]$payload.reason
    $reasonBox.TabStop = $false
    $reasonCard.Controls.Add($reasonBox)

    # Collapsible details: the rejection reason and the raw command/source.
    # Both start collapsed so the dialog keeps its compact size; opening one
    # grows the form downward instead of squeezing the fixed layout.
    # The dialog runs under Windows PowerShell 5.1, which reads .ps1 files in the
    # ANSI code page, so this file stays ASCII and every localized string comes
    # from the host payload. The literals below are last-resort fallbacks.
    $detailTop = S 430
    $detailGap = S 6
    $reasonCardHeight = S 64
    $commandCardHeight = S 92

    function Fallback([string]$value, [string]$en) {
        if (-not [string]::IsNullOrWhiteSpace($value)) { return $value }
        return $en
    }

    $reasonInputCard = New-Object DshCardPanel
    $reasonInputCard.Size = New-Object System.Drawing.Size((S 564), $reasonCardHeight)
    $reasonInputCard.Radius = S 12
    $reasonInputCard.FillColor = [System.Drawing.Color]::White
    $reasonInputCard.BorderColor = $border
    $reasonInputCard.Visible = $false

    $reasonInput = New-Object System.Windows.Forms.TextBox
    $reasonInput.Location = New-Object System.Drawing.Point((S 12), (S 10))
    $reasonInput.Size = New-Object System.Drawing.Size((S 540), ($reasonCardHeight - (S 20)))
    $reasonInput.Multiline = $true
    $reasonInput.WordWrap = $true
    $reasonInput.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    $reasonInput.MaxLength = 500
    $reasonInput.BorderStyle = [System.Windows.Forms.BorderStyle]::None
    $reasonInput.BackColor = [System.Drawing.Color]::White
    $reasonInput.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
    $reasonInput.Font = New-Object System.Drawing.Font($fontName, 9.5, [System.Drawing.FontStyle]::Regular)
    $reasonPlaceholder = Fallback ([string]$payload.reasonPlaceholder) 'Optional: tell the Agent why you reject'
    $reasonInput.Text = $reasonPlaceholder
    $reasonInput.ForeColor = $mutedColor
    $reasonInputCard.Controls.Add($reasonInput)

    $commandCard = New-Object DshCardPanel
    $commandCard.Size = New-Object System.Drawing.Size((S 564), $commandCardHeight)
    $commandCard.Radius = S 12
    $commandCard.FillColor = [System.Drawing.Color]::White
    $commandCard.BorderColor = $border
    $commandCard.Visible = $false

    $commandBox = New-Object System.Windows.Forms.TextBox
    $commandBox.Location = New-Object System.Drawing.Point((S 12), (S 10))
    $commandBox.Size = New-Object System.Drawing.Size((S 540), ($commandCardHeight - (S 20)))
    $commandBox.Multiline = $true
    $commandBox.ReadOnly = $true
    $commandBox.WordWrap = $true
    $commandBox.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    $commandBox.BorderStyle = [System.Windows.Forms.BorderStyle]::None
    $commandBox.BackColor = [System.Drawing.Color]::White
    $commandBox.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
    $commandBox.Font = New-Object System.Drawing.Font('Consolas', 9, [System.Drawing.FontStyle]::Regular)
    $commandBox.Text = [string]$payload.command
    $commandCard.Controls.Add($commandBox)

    $reasonToggle = New-Object System.Windows.Forms.LinkLabel
    $reasonToggle.Location = New-Object System.Drawing.Point((S 28), (S 404))
    $reasonToggle.Size = New-Object System.Drawing.Size((S 280), (S 20))
    $reasonToggle.Font = $labelFont
    $reasonToggle.LinkColor = $accent
    $reasonToggle.ActiveLinkColor = $accent
    $reasonToggle.LinkBehavior = [System.Windows.Forms.LinkBehavior]::NeverUnderline
    $reasonToggle.Text = Fallback ([string]$payload.addReason) 'Add rejection reason'
    $reasonToggle.TabStop = $true

    $commandToggle = New-Object System.Windows.Forms.LinkLabel
    $commandToggle.Location = New-Object System.Drawing.Point((S 348), (S 404))
    $commandToggle.Size = New-Object System.Drawing.Size((S 244), (S 20))
    $commandToggle.Font = $labelFont
    $commandToggle.LinkColor = $accent
    $commandToggle.ActiveLinkColor = $accent
    $commandToggle.LinkBehavior = [System.Windows.Forms.LinkBehavior]::NeverUnderline
    $commandToggle.Text = Fallback ([string]$payload.addCommand) 'Show raw command'
    $commandToggle.TabStop = $true
    if ([string]::IsNullOrWhiteSpace([string]$payload.command)) {
        $commandToggle.Visible = $false
    }

    $reasonInput.Add_GotFocus({
        if ($reasonInput.Text -eq $reasonPlaceholder) {
            $reasonInput.Text = ''
            $reasonInput.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
        }
    })
    $reasonInput.Add_LostFocus({
        if ([string]::IsNullOrWhiteSpace($reasonInput.Text)) {
            $reasonInput.Text = $reasonPlaceholder
            $reasonInput.ForeColor = $mutedColor
        }
    })


    $hint = New-Object System.Windows.Forms.Label
    $hint.Location = New-Object System.Drawing.Point((S 28), (S 432))
    $hint.Size = New-Object System.Drawing.Size((S 288), (S 38))
    $hint.Font = $labelFont
    $hint.ForeColor = $mutedColor
    $hint.Text = [string]$payload.hint

    $rejectButton = New-Object DshRoundButton
    $rejectButton.Location = New-Object System.Drawing.Point((S 326), (S 432))
    $rejectButton.Size = New-Object System.Drawing.Size((S 130), (S 40))
    $rejectButton.Text = [string]$payload.reject
    $rejectButton.Font = $buttonFont
    $rejectButton.Radius = S 20
    $rejectButton.FillColor = [System.Drawing.Color]::White
    $rejectButton.HoverColor = [System.Drawing.Color]::FromArgb(248, 250, 252)
    $rejectButton.TextColor = $bodyColor
    $rejectButton.BorderColor = $border
    $rejectButton.TabIndex = 1

    $allowButton = New-Object DshRoundButton
    $allowButton.Location = New-Object System.Drawing.Point((S 468), (S 432))
    $allowButton.Size = New-Object System.Drawing.Size((S 130), (S 40))
    $allowButton.Text = [string]$payload.allow
    $allowButton.Font = $buttonFont
    $allowButton.Radius = S 20
    $allowButton.FillColor = $accent
    if ($highRisk) {
        $allowButton.HoverColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
    }
    else {
        $allowButton.HoverColor = [System.Drawing.Color]::FromArgb(29, 78, 216)
    }
    $allowButton.TextColor = $accentText
    $allowButton.BorderColor = [System.Drawing.Color]::Transparent
    $allowButton.TabIndex = 0

    if ($highRisk) {
        $rejectButton.BorderColor = [System.Drawing.Color]::FromArgb(252, 165, 165)
        $rejectButton.TextColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
        $allowButton.TabStop = $false
    }

    $allowButton.Add_Click({
        $form.DialogResult = [System.Windows.Forms.DialogResult]::Yes
        $form.Close()
    })
    $rejectButton.Add_Click({
        $form.DialogResult = [System.Windows.Forms.DialogResult]::No
        $form.Close()
    })

    $state = @{ selected = 'reject'; reasonOpen = $false; commandOpen = $false }
    $rejectButton.Add_Enter({ $state.selected = 'reject' })
    $allowButton.Add_Enter({ $state.selected = 'allow' })

    $baseClientHeight = S 500
    $baseActionsTop = S 432

    function Update-DialogLayout {
        $stack = 0
        if ($state.reasonOpen) {
            $reasonInputCard.Location = New-Object System.Drawing.Point((S 28), ($detailTop + $stack))
            $stack += $reasonCardHeight + $detailGap
        }
        if ($state.commandOpen) {
            $commandCard.Location = New-Object System.Drawing.Point((S 28), ($detailTop + $stack))
            $stack += $commandCardHeight + $detailGap
        }
        $reasonInputCard.Visible = [bool]$state.reasonOpen
        $commandCard.Visible = [bool]$state.commandOpen
        $hint.Top = $baseActionsTop + $stack
        $rejectButton.Top = $baseActionsTop + $stack
        $allowButton.Top = $baseActionsTop + $stack
        $form.ClientSize = New-Object System.Drawing.Size((S 620), ($baseClientHeight + $stack))
    }

    $reasonToggle.Add_LinkClicked({
        $state.reasonOpen = -not $state.reasonOpen
        if ($state.reasonOpen) {
            $reasonToggle.Text = Fallback ([string]$payload.hideReason) 'Hide reason'
            Update-DialogLayout
            $reasonInput.Focus()
        }
        else {
            $reasonToggle.Text = Fallback ([string]$payload.addReason) 'Add rejection reason'
            Update-DialogLayout
            $rejectButton.Focus()
        }
    })

    $commandToggle.Add_LinkClicked({
        $state.commandOpen = -not $state.commandOpen
        if ($state.commandOpen) {
            $commandToggle.Text = Fallback ([string]$payload.hideCommand) 'Hide raw command'
        }
        else {
            $commandToggle.Text = Fallback ([string]$payload.addCommand) 'Show raw command'
        }
        Update-DialogLayout
    })

    $form.KeyInterceptor = [Func[System.Windows.Forms.Keys, bool]]{
        param($keyData)
        $key = $keyData -band [System.Windows.Forms.Keys]::KeyCode
        # Typing the rejection reason must not be swallowed by the approval keys.
        if ($reasonInput.Focused -or $commandBox.Focused) {
            return $false
        }
        if ($highRisk) {
            if ($key -in @(
                [System.Windows.Forms.Keys]::Enter,
                [System.Windows.Forms.Keys]::Space,
                [System.Windows.Forms.Keys]::Left,
                [System.Windows.Forms.Keys]::Right
            )) {
                return $true
            }
            return $false
        }
        if ($key -eq [System.Windows.Forms.Keys]::Left) {
            $state.selected = 'reject'
            $rejectButton.Focus()
            $hint.Text = "$($rejectButton.Text) (Enter)"
            return $true
        }
        if ($key -eq [System.Windows.Forms.Keys]::Right) {
            $state.selected = 'allow'
            $allowButton.Focus()
            $hint.Text = "$($allowButton.Text) (Enter)"
            return $true
        }
        if ($key -eq [System.Windows.Forms.Keys]::Enter) {
            if ($state.selected -eq 'allow') {
                $allowButton.PerformClick()
            }
            else {
                $rejectButton.PerformClick()
            }
            return $true
        }
        return $false
    }

    function Force-Foreground {
        try {
            $foreground = [DshApprovalNative]::GetForegroundWindow()
            [uint32]$foregroundPid = 0
            $foregroundThread = [DshApprovalNative]::GetWindowThreadProcessId($foreground, [ref]$foregroundPid)
            $currentThread = [DshApprovalNative]::GetCurrentThreadId()
            if ($foregroundThread -ne 0 -and $foregroundThread -ne $currentThread) {
                [void][DshApprovalNative]::AttachThreadInput($currentThread, $foregroundThread, $true)
            }
            [void][DshApprovalNative]::SetWindowPos($form.Handle, [IntPtr]::new(-1), 0, 0, 0, 0, 0x43)
            [void][DshApprovalNative]::BringWindowToTop($form.Handle)
            [void][DshApprovalNative]::SetForegroundWindow($form.Handle)
            [void][DshApprovalNative]::SetActiveWindow($form.Handle)
            [void][DshApprovalNative]::SetFocus($form.Handle)
            if ($foregroundThread -ne 0 -and $foregroundThread -ne $currentThread) {
                [void][DshApprovalNative]::AttachThreadInput($currentThread, $foregroundThread, $false)
            }
            try { [void][Microsoft.VisualBasic.Interaction]::AppActivate($PID) } catch { }
            $form.Activate()
            $form.BringToFront()
            if (-not $allowButton.ContainsFocus -and -not $rejectButton.ContainsFocus) {
                $rejectButton.Focus()
            }
        }
        catch { }
    }

    $topState = @{ ticks = 0 }
    $topmostTimer = New-Object System.Windows.Forms.Timer
    $topmostTimer.Interval = 200
    $topmostTimer.Add_Tick({
        $topState.ticks++
        $form.TopMost = $true
        if (-not $form.ContainsFocus) {
            Force-Foreground
        }
        if ($topState.ticks -ge 25) {
            $topmostTimer.Stop()
        }
    })
    $form.Add_FormClosed({
        $topmostTimer.Stop()
        $topmostTimer.Dispose()
    })

    $form.Controls.AddRange(@($badge, $title, $subtitle, $divider, $toolLabel, $toolPill, $reasonLabel, $reasonCard, $reasonToggle, $commandToggle, $reasonInputCard, $commandCard, $hint, $rejectButton, $allowButton))
    foreach ($control in $labels) { $form.Controls.Add($control) }
    foreach ($control in $values) { $form.Controls.Add($control) }

    $form.Add_Shown({
        [void][DshApprovalNative]::ShowWindow($form.Handle, 5)
        if ($null -ne $formIcon) {
            [void][DshApprovalNative]::SendMessage($form.Handle, 0x80, [IntPtr]::new(1), $formIcon.Handle)
            [void][DshApprovalNative]::SendMessage($form.Handle, 0x80, [IntPtr]::new(0), $formIcon.Handle)
            [void][DshApprovalNative]::SetClassLongPtr($form.Handle, -14, $formIcon.Handle)
            [void][DshApprovalNative]::SetClassLongPtr($form.Handle, -34, $formIcon.Handle)
        }
        Force-Foreground
        $rejectButton.Focus()
        $topmostTimer.Start()
        [System.Media.SystemSounds]::Exclamation.Play()
    })

    $result = $form.ShowDialog()
    $form.Dispose()

    if ($result -eq [System.Windows.Forms.DialogResult]::Yes) {
        exit 6
    }
    # The rejection reason travels through a result file so the host can inject
    # it as an interjection; exit codes alone only carry allow/reject.
    $resultPath = [string]$env:DSH_APPROVAL_RESULT
    if (-not [string]::IsNullOrWhiteSpace($resultPath)) {
        try {
            $text = [string]$reasonInput.Text
            if ($text -eq $reasonPlaceholder) { $text = '' }
            $json = ConvertTo-Json -Compress -InputObject @{ kind = 'rejected'; reason = $text.Trim() }
            [System.IO.File]::WriteAllText($resultPath, $json, (New-Object System.Text.UTF8Encoding($false)))
        }
        catch { }
    }
    exit 7
}
catch {
    [Console]::Error.WriteLine($_.InvocationInfo.PositionMessage)
    [Console]::Error.WriteLine($_.Exception.ToString())
    exit 3
}
