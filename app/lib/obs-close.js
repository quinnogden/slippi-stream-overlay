/**
 * obs-close.js — closing OBS without freezing it (the dock's Close OBS).
 *
 * Source Record 0.5.0 can hang OBS as it closes (docs/OBS.md "Closing OBS").
 * On the way out it stops the clip feed's buffer from OBS's graphics thread and
 * waits there for the stop; the buffer only stops on its next encoded frame,
 * and that thread is what makes the frames. A buffer already stopped has
 * nothing to wait for, so: stop it while OBS is still drawing, wait until it
 * has really stopped, and only then ask OBS to close, as its own X would.
 *
 * The filter keeps a mark that the app turned its buffer off, saved with OBS's
 * scenes, so the next connect turns it back on (obs-client.js _fresh).
 *
 * OBS is never killed here: a close it doesn't finish is said, and the buffer
 * comes back if OBS stayed open.
 */
"use strict";

const { execFile } = require("child_process");

const EXIT_WAIT_SEC = 20;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * PowerShell: the process holding OBS's websocket port, if it's OBS; WM_CLOSE to
 * its main window (by title: a projector or a floating dock is a window of its
 * too); then wait for the process to go. Prints one word.
 */
const script = (port) => `
$ErrorActionPreference = 'Stop'
$own = (Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
$p = if ($own) { Get-Process -Id $own -ErrorAction SilentlyContinue }
if (-not $p -or $p.ProcessName -notmatch '^obs(64|32)?$') { 'notfound'; exit }
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class ObsWindow {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", SetLastError = true)] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static string Close(uint want) {
    string said = "nowindow";
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid != want) return true;
      var s = new StringBuilder(512); GetWindowText(h, s, 512);
      if (!System.Text.RegularExpressions.Regex.IsMatch(s.ToString(), @"^OBS (Studio )?\\d+\\.\\d+.* - ")) return true;
      said = PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero) ? "asked" : "denied";
      return false;
    }, IntPtr.Zero);
    return said;
  }
}
'@
$said = [ObsWindow]::Close([uint32]$p.Id)
if ($said -ne 'asked') { $said; exit }
if ($p.WaitForExit(${EXIT_WAIT_SEC * 1000})) { 'closed'; exit }
$p.Refresh()
if ($p.Responding) { 'open' } else { 'frozen' }
`;

/** Ask the OBS on this PC to close: "closed" | "open" | "frozen" | "notfound" | "nowindow" | "denied". */
function closeWindow(port) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script(port), "utf16le").toString("base64");
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true, timeout: (EXIT_WAIT_SEC + 20) * 1000 },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout).trim())));
  });
}

const WHY = {
  open: "OBS is still open: it may be asking you something. The clip buffer is back on",
  frozen: "OBS stopped answering as it closed. End it in Task Manager; its scenes are already saved",
  notfound: "Couldn't find OBS on this PC. The clip buffer is back on",
  nowindow: "Couldn't find OBS's main window. The clip buffer is back on",
  denied: "Windows wouldn't let the app close OBS (is it running as administrator?). The clip buffer is back on",
};

/**
 * @param {object} deps — obs (the ObsClient), url() (OBS's websocket address), and for the tests closeWindow and log
 * @returns {{ close(): Promise<{ ok: boolean, error?: string }> }}
 */
function createObsClose({ obs, url, closeWindow: ask = closeWindow, log = console }) {
  let closing = null;

  async function run() {
    let at;
    try { at = new URL(url() || "ws://127.0.0.1:4455"); } catch { return { ok: false, error: "OBS's address isn't a valid one" }; }
    if (!LOOPBACK.has(at.hostname)) return { ok: false, error: "OBS is on another PC: close it there" };

    const busy = await obs.busyOutputs();
    if (!busy.ok) return busy;
    if (busy.outputs.length) return { ok: false, error: `Stop ${busy.outputs.join(" and ")} first` };

    const stopped = await obs.stopFeedToClose();
    if (!stopped.ok) {
      await obs.undoStopFeed();
      return stopped;
    }
    log.log("[obs] The clip buffer has stopped: closing OBS");
    let said;
    try { said = await ask(Number(at.port) || 4455); } catch (e) { said = `error: ${e.message}`; }
    if (said === "closed") {
      log.log("[obs] OBS closed");
      return { ok: true };
    }
    if (said !== "frozen") await obs.undoStopFeed();
    const error = WHY[said] || "Couldn't ask OBS to close. The clip buffer is back on";
    log.warn(`[obs] Close OBS: ${WHY[said] ? error : said}`);
    return { ok: false, error };
  }

  return {
    /** One at a time: a second press gets the first one's answer. */
    close() {
      closing ??= run().finally(() => { closing = null; });
      return closing;
    },
  };
}

module.exports = { createObsClose };
