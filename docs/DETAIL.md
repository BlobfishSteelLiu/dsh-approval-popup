![Approval popup on Windows: in-app modal and native dialog](preview.svg)

## Core features

- **Three approval surfaces**: sandbox escalations show as a global in-app modal; when DSH is not in the foreground you can choose a system notification bubble or a native WinForms dialog you can answer in. Read the raw command and attach a rejection reason (sent to the Agent as a user interjection).
- **App operation approvals**: takes over DSH computer-use application-access and system-input approvals; independent dialog style (accent colour, light/dark) and sound; no raw command is shown; supports rejection reasons and remembering the choice.
- **High-risk detection**: pwsh, bash, cmd and other shells are translated to PowerShell and judged by the real PowerShell AST with three verdicts (high / safe / unknown). Unknown counts as high risk; suspending or terminating a process is high risk; eight per-category switches and an optional Agent second opinion that can only escalate.
- **Auto-approval**: off by default. Only commands the AST proved safe (read-only whitelist, no unknown member calls, no output redirection) are released automatically; unknown, high-risk and non-shell requests always go to a human. Read-only, Git read-only and navigation/output can be enabled separately.
- **Overlay**: always-on-top session, model, status, turn, token, balance and peak/off-peak display; expandable for multiple sessions, draggable and resizable, collapsible into a screen-edge circle with three rotating light bands; pulses in the accent colour or alert red while a question, escalation or app request is waiting.
- **Alerts**: independent sound for normal, high-risk, question and app-operation requests (toggle / sound / volume / preview); outside question bubble; light, dark and accent colours.
