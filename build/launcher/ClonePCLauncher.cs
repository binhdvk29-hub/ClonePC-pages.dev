using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ClonePCLauncher
{
    internal static class Program
    {
        private static string GetMutexName()
        {
            string baseDir = (AppDomain.CurrentDomain.BaseDirectory ?? string.Empty)
                .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                .ToLowerInvariant();
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(baseDir));
                StringBuilder sb = new StringBuilder("Local\\ClonePCPagesDev_");
                for (int i = 0; i < 8; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool noUi = false;
            int portOverride = 0;
            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    string a = args[i] ?? string.Empty;
                    if (string.Equals(a, "--no-ui", StringComparison.OrdinalIgnoreCase))
                    {
                        noUi = true;
                    }
                    else if (a.StartsWith("--port=", StringComparison.OrdinalIgnoreCase))
                    {
                        int parsed;
                        if (int.TryParse(a.Substring(7), out parsed) && parsed > 0 && parsed <= 65535)
                        {
                            portOverride = parsed;
                        }
                    }
                }
            }

            bool createdNew = false;
            using (Mutex mutex = new Mutex(true, GetMutexName(), out createdNew))
            {
                if (!createdNew)
                {
                    if (!noUi)
                    {
                        string exeDir = AppDomain.CurrentDomain.BaseDirectory;
                        string dataDir = Path.Combine(exeDir, "data");
                        int port = portOverride > 0 ? portOverride : LauncherContext.ReadPortFromDb(dataDir, 8787);
                        string browserPath = LauncherContext.ReadBrowserPathFromDb(dataDir);
                        LauncherContext.LaunchAppWindow(port, dataDir, browserPath);
                    }
                    return;
                }

                using (LauncherContext ctx = new LauncherContext(noUi, portOverride))
                {
                    if (!ctx.Initialize())
                    {
                        return;
                    }
                    Application.Run(ctx);
                }
            }
        }
    }

    internal sealed class LauncherContext : ApplicationContext
    {
        private readonly string _exeDir;
        private readonly string _mainJsPath;
        private readonly string _appRootDir;
        private readonly string _dataDir;
        private readonly string _logsDir;
        private readonly string _logFilePath;
        private readonly string _nodePath;
        private readonly bool _noUi;
        private readonly int _portOverride;
        private readonly object _logLock = new object();

        private NotifyIcon _trayIcon;
        private Process _backendProc;
        private IntPtr _jobHandle = IntPtr.Zero;
        private string _shutdownToken = string.Empty;
        private volatile bool _isExiting = false;
        private volatile bool _restarting = false;
        private int _activePort = 8787;

        public LauncherContext(bool noUi, int portOverride)
        {
            _noUi = noUi;
            _portOverride = portOverride;
            _exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

            string bundledMain = Path.Combine(_exeDir, "app\\src\\main.js");
            string directMain = Path.Combine(_exeDir, "src\\main.js");
            if (File.Exists(bundledMain))
            {
                _mainJsPath = bundledMain;
                _appRootDir = Path.Combine(_exeDir, "app");
            }
            else
            {
                _mainJsPath = directMain;
                _appRootDir = _exeDir;
            }

            _dataDir = Path.Combine(_exeDir, "data");
            _logsDir = Path.Combine(_exeDir, "logs");
            _logFilePath = Path.Combine(_logsDir, "app.log");
            _nodePath = FindNodeExecutable(_exeDir);
        }

        public bool Initialize()
        {
            if (string.IsNullOrEmpty(_nodePath) || !File.Exists(_nodePath))
            {
                MessageBox.Show(
                    "Không tìm thấy Node.js (v22 trở lên) trên máy.\nVui lòng cài đặt Node.js rồi mở lại ứng dụng.",
                    "Clone PC pages.dev",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }

            if (!File.Exists(_mainJsPath))
            {
                MessageBox.Show(
                    "Không tìm thấy mã nguồn khởi động:\n" + _mainJsPath,
                    "Clone PC pages.dev",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }

            Directory.CreateDirectory(_dataDir);
            Directory.CreateDirectory(_logsDir);
            RotateLogIfNeeded();

            SetupTrayIcon();
            SystemEvents.SessionEnding += OnSessionEnding;

            if (!StartBackend())
            {
                CleanupTray();
                return false;
            }

            if (!_noUi)
            {
                OpenAppWindow();
            }

            return true;
        }

        private void SetupTrayIcon()
        {
            Icon appIcon = null;
            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            if (appIcon == null)
            {
                string icoPath = Path.Combine(_exeDir, "app.ico");
                if (File.Exists(icoPath))
                {
                    try { appIcon = new Icon(icoPath); } catch { }
                }
            }
            if (appIcon == null)
            {
                appIcon = SystemIcons.Application;
            }

            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem itemOpenApp = new ToolStripMenuItem("Mở Bảng Điều Khiển (App)");
            itemOpenApp.Font = new Font(itemOpenApp.Font, FontStyle.Bold);
            itemOpenApp.Click += delegate { OpenAppWindow(); };

            ToolStripMenuItem itemOpenBrowser = new ToolStripMenuItem("Mở trên Trình duyệt mặc định");
            itemOpenBrowser.Click += delegate { OpenInDefaultBrowser(); };

            ToolStripMenuItem itemStartAll = new ToolStripMenuItem("Chạy Tất Cả (Start All)");
            itemStartAll.Click += delegate { TriggerApiAsync("/api/system/start-all", "Đã gửi lệnh Chạy Tất Cả."); };

            ToolStripMenuItem itemStopAll = new ToolStripMenuItem("Dừng Tất Cả (Stop All)");
            itemStopAll.Click += delegate { TriggerApiAsync("/api/system/stop-all", "Đã gửi lệnh Dừng Tất Cả."); };

            ToolStripMenuItem itemFreeRam = new ToolStripMenuItem("Dọn RAM ngay (Giải phóng Heap)");
            itemFreeRam.Click += delegate { TriggerApiAsync("/api/system/free-ram", "Đã dọn RAM trên toàn bộ tab đang chạy."); };

            ToolStripMenuItem itemUpdateApp = new ToolStripMenuItem("Cập nhật App (Bản build mới)");
            itemUpdateApp.Click += delegate { TriggerApiJsonAsync("/api/system/apply-update", "{\"rebuildIfNeeded\":true,\"openUiAfterRestart\":true}", "Đang áp dụng bản cập nhật & khởi động lại..."); };

            ToolStripMenuItem itemDataDir = new ToolStripMenuItem("Mở thư mục Dữ liệu (data)");
            itemDataDir.Click += delegate { OpenPathInExplorer(_dataDir); };

            ToolStripMenuItem itemOpenLog = new ToolStripMenuItem("Xem File Log (app.log)");
            itemOpenLog.Click += delegate { OpenLogFile(); };

            ToolStripMenuItem itemRestart = new ToolStripMenuItem("Khởi động lại Backend");
            itemRestart.Click += delegate { RestartBackendAsync(); };

            ToolStripMenuItem itemExit = new ToolStripMenuItem("Thoát hoàn toàn (Dừng treo)");
            itemExit.Click += delegate { ExitApp(); };

            menu.Items.Add(itemOpenApp);
            menu.Items.Add(itemOpenBrowser);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(itemStartAll);
            menu.Items.Add(itemStopAll);
            menu.Items.Add(itemFreeRam);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(itemUpdateApp);
            menu.Items.Add(itemDataDir);
            menu.Items.Add(itemOpenLog);
            menu.Items.Add(itemRestart);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(itemExit);

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = "Clone PC pages.dev - Đang chạy nền";
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { OpenAppWindow(); };
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public Int64 PerProcessUserTimeLimit;
            public Int64 PerJobUserTimeLimit;
            public UInt32 LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public UInt32 ActiveProcessLimit;
            public UIntPtr Affinity;
            public UInt32 PriorityClass;
            public UInt32 SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public UInt64 ReadOperationCount;
            public UInt64 WriteOperationCount;
            public UInt64 OtherOperationCount;
            public UInt64 ReadTransferCount;
            public UInt64 WriteTransferCount;
            public UInt64 OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(
            IntPtr hJob,
            int JobObjectInfoClass,
            ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION lpJobObjectInfo,
            uint cbJobObjectInfoLength
        );

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        private void EnsureKillOnCloseJob()
        {
            try
            {
                if (_jobHandle != IntPtr.Zero) return;
                IntPtr job = CreateJobObject(IntPtr.Zero, null);
                if (job == IntPtr.Zero) return;

                JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                info.BasicLimitInformation.LimitFlags = 0x00002000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                if (SetInformationJobObject(job, 9, ref info, (uint)size))
                {
                    _jobHandle = job;
                }
                else
                {
                    CloseHandle(job);
                }
            }
            catch { }
        }

        private void ReleaseJobObject(bool disableKillOnClose)
        {
            IntPtr job = _jobHandle;
            _jobHandle = IntPtr.Zero;
            if (job == IntPtr.Zero) return;
            try
            {
                if (disableKillOnClose)
                {
                    JOBOBJECT_EXTENDED_LIMIT_INFORMATION zero = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                    zero.BasicLimitInformation.LimitFlags = 0;
                    int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                    SetInformationJobObject(job, 9, ref zero, (uint)size);
                }
            }
            catch { }
            try { CloseHandle(job); } catch { }
        }

        private void CleanupAppBrowsers(bool includeUiWindow)
        {
            try
            {
                string profilesRoot = Path.GetFullPath(Path.Combine(_dataDir, "profiles"));
                if (!profilesRoot.EndsWith("\\")) profilesRoot += "\\";
                string shellDir = Path.GetFullPath(Path.Combine(_dataDir, "runtime\\chrome-headless-shell"));
                string uiProfile = includeUiWindow ? Path.GetFullPath(Path.Combine(_dataDir, "ui-profile")) : string.Empty;

                string ps = string.Join("; ", new string[]
                {
                    "$ErrorActionPreference = 'SilentlyContinue'",
                    "$ProgressPreference = 'SilentlyContinue'",
                    "$prof = '" + profilesRoot.Replace("'", "''") + "'",
                    "$shell = '" + shellDir.Replace("'", "''") + "'",
                    "$ui = '" + uiProfile.Replace("'", "''") + "'",
                    "$all = Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('msedge.exe','chrome.exe','chrome-headless-shell.exe','brave.exe') }",
                    "$toKill = New-Object System.Collections.Generic.HashSet[int]",
                    "foreach ($p in $all) {",
                    "  $cmd = [string]$p.CommandLine",
                    "  $exe = [string]$p.ExecutablePath",
                    "  $hit = $false",
                    "  if ($cmd -and $cmd.IndexOf($prof, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $hit = $true }",
                    "  if ($ui -and $cmd -and $cmd.IndexOf($ui, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $hit = $true }",
                    "  if ($shell -and $exe -and $exe.StartsWith($shell, [System.StringComparison]::OrdinalIgnoreCase)) { $hit = $true }",
                    "  if ($hit) { [void]$toKill.Add([int]$p.ProcessId) }",
                    "}",
                    "$chg = $true",
                    "while ($chg) {",
                    "  $chg = $false",
                    "  foreach ($p in $all) {",
                    "    if ($toKill.Contains([int]$p.ParentProcessId) -and -not $toKill.Contains([int]$p.ProcessId)) {",
                    "      [void]$toKill.Add([int]$p.ProcessId)",
                    "      $chg = $true",
                    "    }",
                    "  }",
                    "}",
                    "foreach ($id in $toKill) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }"
                });

                string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(ps));
                ProcessStartInfo psi = new ProcessStartInfo("powershell.exe", "-NoProfile -NonInteractive -EncodedCommand " + encoded);
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                using (Process p = Process.Start(psi))
                {
                    if (p != null) p.WaitForExit(8000);
                }
            }
            catch { }

            try
            {
                string profilesDir = Path.Combine(_dataDir, "profiles");
                if (Directory.Exists(profilesDir))
                {
                    string[] dirs = Directory.GetDirectories(profilesDir);
                    for (int i = 0; i < dirs.Length; i++)
                    {
                        string name = Path.GetFileName(dirs[i]);
                        if (name.StartsWith("pool-", StringComparison.OrdinalIgnoreCase) ||
                            name.StartsWith("inspect-", StringComparison.OrdinalIgnoreCase))
                        {
                            try { Directory.Delete(dirs[i], true); } catch { }
                        }
                    }
                }
            }
            catch { }
        }

        private bool StartBackend()
        {
            _activePort = _portOverride > 0 ? _portOverride : ReadPortFromDb(_dataDir, 8787);
            _shutdownToken = Guid.NewGuid().ToString("N");

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = _nodePath;
            psi.Arguments = "\"" + _mainJsPath + "\"";
            psi.WorkingDirectory = _appRootDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            psi.EnvironmentVariables["CLONEPC_DATA_DIR"] = _dataDir;
            psi.EnvironmentVariables["CLONEPC_SHUTDOWN_TOKEN"] = _shutdownToken;
            psi.EnvironmentVariables["CLONEPC_LAUNCHER_PID"] = Process.GetCurrentProcess().Id.ToString();
            if (_portOverride > 0)
            {
                psi.EnvironmentVariables["CLONEPC_PORT"] = _portOverride.ToString();
            }

            Process proc = new Process();
            proc.StartInfo = psi;
            proc.EnableRaisingEvents = true;
            proc.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (!string.IsNullOrEmpty(e.Data)) AppendLog("[OUT] " + e.Data);
            };
            proc.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (!string.IsNullOrEmpty(e.Data)) AppendLog("[ERR] " + e.Data);
            };
            proc.Exited += delegate
            {
                if (proc.ExitCode == 42)
                {
                    _isExiting = true;
                    AppendLog("[SYS] Backend yeu cau cap nhat (ExitCode=42). Dang dong Launcher de thay file...");
                    SystemEvents.SessionEnding -= OnSessionEnding;
                    ReleaseJobObject(true);
                    CleanupAppBrowsers(true);
                    CleanupTray();
                    try
                    {
                        ExitThread();
                    }
                    catch { }
                    Environment.Exit(0);
                    return;
                }
                if (proc.ExitCode == 43)
                {
                    _isExiting = true;
                    AppendLog("[SYS] Nguoi dung yeu cau thoat app tu Dashboard (ExitCode=43). Dang don sach RAM...");
                    SystemEvents.SessionEnding -= OnSessionEnding;
                    CleanupAppBrowsers(true);
                    ReleaseJobObject(false);
                    CleanupTray();
                    try
                    {
                        ExitThread();
                    }
                    catch { }
                    Environment.Exit(0);
                    return;
                }
                if (!_isExiting && !_restarting)
                {
                    AppendLog("[SYS] Backend đã dừng bất ngờ (ExitCode=" + proc.ExitCode + ").");
                    ShowBalloon("Clone PC pages.dev", "Backend vừa dừng bất ngờ. Nhấp chuột phải vào biểu tượng khay để khởi động lại.", ToolTipIcon.Warning);
                }
            };

            try
            {
                EnsureKillOnCloseJob();
                AppendLog("[SYS] Khởi động Backend: " + _nodePath + " " + _mainJsPath + " (port=" + _activePort + ")");
                proc.Start();
                try
                {
                    if (_jobHandle != IntPtr.Zero)
                    {
                        AssignProcessToJobObject(_jobHandle, proc.Handle);
                    }
                }
                catch { }
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                _backendProc = proc;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Không thể khởi động tiến trình Node.js:\n" + ex.Message,
                    "Clone PC pages.dev",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }

            bool ready = WaitForBackendReady(_activePort, proc, 15000);
            if (!ready)
            {
                if (proc.HasExited)
                {
                    MessageBox.Show(
                        "Backend thoát sớm khi khởi động (mã lỗi " + proc.ExitCode + ").\nVui lòng kiểm tra file logs\\app.log.",
                        "Clone PC pages.dev",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return false;
                }
                ShowBalloon("Clone PC pages.dev", "Backend đang khởi tạo chậm hơn dự kiến, vui lòng chờ thêm vài giây.", ToolTipIcon.Info);
            }

            return true;
        }

        private static bool WaitForBackendReady(int port, Process proc, int timeoutMs)
        {
            Stopwatch sw = Stopwatch.StartNew();
            string healthUrl = "http://127.0.0.1:" + port + "/api/health";
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (proc.HasExited) return false;
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(healthUrl);
                    req.Method = "GET";
                    req.Timeout = 1000;
                    req.ReadWriteTimeout = 1000;
                    req.Proxy = null;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        if (resp.StatusCode == HttpStatusCode.OK)
                        {
                            return true;
                        }
                    }
                }
                catch { }
                Thread.Sleep(200);
            }
            return false;
        }

        private void StopBackend(bool killUiWindow)
        {
            Process proc = _backendProc;
            _backendProc = null;
            if (proc != null)
            {
                try
                {
                    if (!proc.HasExited && !string.IsNullOrEmpty(_shutdownToken))
                    {
                        try
                        {
                            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _activePort + "/api/system/shutdown");
                            req.Method = "POST";
                            req.ContentLength = 0;
                            req.Timeout = 5000;
                            req.Proxy = null;
                            req.Headers["X-Shutdown-Token"] = _shutdownToken;
                            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse()) { }
                        }
                        catch { }
                    }

                    if (!proc.HasExited)
                    {
                        if (!proc.WaitForExit(8000))
                        {
                            try
                            {
                                ProcessStartInfo tkPsi = new ProcessStartInfo("taskkill", "/PID " + proc.Id + " /T /F");
                                tkPsi.UseShellExecute = false;
                                tkPsi.CreateNoWindow = true;
                                tkPsi.WindowStyle = ProcessWindowStyle.Hidden;
                                using (Process tk = Process.Start(tkPsi))
                                {
                                    if (tk != null) tk.WaitForExit(4000);
                                }
                            }
                            catch
                            {
                                try { proc.Kill(); } catch { }
                            }
                        }
                    }
                }
                catch { }
                finally
                {
                    try { proc.Dispose(); } catch { }
                }
            }

            CleanupAppBrowsers(killUiWindow);
        }

        private void RestartBackendAsync()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                _restarting = true;
                try
                {
                    StopBackend(false);
                    Thread.Sleep(300);
                    if (StartBackend())
                    {
                        ShowBalloon("Clone PC pages.dev", "Đã khởi động lại Backend thành công.", ToolTipIcon.Info);
                    }
                }
                finally
                {
                    _restarting = false;
                }
            });
        }

        private void TriggerApiAsync(string path, string okMessage)
        {
            TriggerApiJsonAsync(path, null, okMessage);
        }

        private void TriggerApiJsonAsync(string path, string jsonBody, string okMessage)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _activePort + path);
                    req.Method = "POST";
                    req.Timeout = 10000;
                    req.Proxy = null;
                    if (!string.IsNullOrEmpty(jsonBody))
                    {
                        byte[] bytes = Encoding.UTF8.GetBytes(jsonBody);
                        req.ContentType = "application/json; charset=utf-8";
                        req.ContentLength = bytes.Length;
                        using (Stream s = req.GetRequestStream())
                        {
                            s.Write(bytes, 0, bytes.Length);
                        }
                    }
                    else
                    {
                        req.ContentLength = 0;
                    }
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        ShowBalloon("Clone PC pages.dev", okMessage, ToolTipIcon.Info);
                    }
                }
                catch (Exception ex)
                {
                    ShowBalloon("Clone PC pages.dev", "Lỗi gọi lệnh: " + ex.Message, ToolTipIcon.Warning);
                }
            });
        }

        private void OpenAppWindow()
        {
            string browserPath = ReadBrowserPathFromDb(_dataDir);
            LaunchAppWindow(_activePort, _dataDir, browserPath);
        }

        private void OpenInDefaultBrowser()
        {
            try
            {
                Process.Start(new ProcessStartInfo("http://127.0.0.1:" + _activePort) { UseShellExecute = true });
            }
            catch { }
        }

        private void OpenPathInExplorer(string dirPath)
        {
            try
            {
                Directory.CreateDirectory(dirPath);
                Process.Start(new ProcessStartInfo("explorer.exe", "\"" + dirPath + "\"") { UseShellExecute = true });
            }
            catch { }
        }

        private void OpenLogFile()
        {
            try
            {
                if (!File.Exists(_logFilePath))
                {
                    File.WriteAllText(_logFilePath, "", Encoding.UTF8);
                }
                Process.Start(new ProcessStartInfo(_logFilePath) { UseShellExecute = true });
            }
            catch { }
        }

        private void ShowBalloon(string title, string text, ToolTipIcon icon)
        {
            try
            {
                if (_trayIcon != null && _trayIcon.Visible)
                {
                    _trayIcon.ShowBalloonTip(2500, title, text, icon);
                }
            }
            catch { }
        }

        private void OnSessionEnding(object sender, SessionEndingEventArgs e)
        {
            _isExiting = true;
            StopBackend(true);
            ReleaseJobObject(false);
        }

        private void ExitApp()
        {
            if (_isExiting) return;
            _isExiting = true;
            SystemEvents.SessionEnding -= OnSessionEnding;
            CleanupTray();
            StopBackend(true);
            ReleaseJobObject(false);
            ExitThread();
        }

        private void CleanupTray()
        {
            if (_trayIcon != null)
            {
                try
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
                catch { }
                _trayIcon = null;
            }
        }

        private void RotateLogIfNeeded()
        {
            try
            {
                FileInfo fi = new FileInfo(_logFilePath);
                if (fi.Exists && fi.Length > 5 * 1024 * 1024)
                {
                    string oldLog = _logFilePath + ".old";
                    if (File.Exists(oldLog)) File.Delete(oldLog);
                    File.Move(_logFilePath, oldLog);
                }
            }
            catch { }
        }

        private void AppendLog(string line)
        {
            try
            {
                string formatted = string.Format("[{0}] {1}{2}", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"), line, Environment.NewLine);
                lock (_logLock)
                {
                    File.AppendAllText(_logFilePath, formatted, Encoding.UTF8);
                }
            }
            catch { }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                SystemEvents.SessionEnding -= OnSessionEnding;
                CleanupTray();
                ReleaseJobObject(false);
            }
            base.Dispose(disposing);
        }

        public static void LaunchAppWindow(int port, string dataDir, string configuredBrowserPath)
        {
            string url = "http://127.0.0.1:" + port;
            string browser = FindUiBrowser(configuredBrowserPath);
            if (!string.IsNullOrEmpty(browser))
            {
                try
                {
                    string uiProfile = Path.Combine(dataDir, "ui-profile");
                    Directory.CreateDirectory(uiProfile);
                    string prefsFile = Path.Combine(uiProfile, "Default", "Preferences");
                    string sizeFlag = string.Empty;
                    if (!File.Exists(prefsFile))
                    {
                        Rectangle workArea = Screen.PrimaryScreen != null
                            ? Screen.PrimaryScreen.WorkingArea
                            : new Rectangle(0, 0, 1360, 860);
                        int initW = Math.Min(1360, Math.Max(640, workArea.Width - 20));
                        int initH = Math.Min(860, Math.Max(480, workArea.Height - 20));
                        sizeFlag = string.Format(" --window-size={0},{1}", initW, initH);
                    }
                    string args = string.Format(
                        "--app={0} --user-data-dir=\"{1}\"{2} --disable-extensions --disable-sync --disable-background-networking --disk-cache-size=10485760 --disable-features=Translate,OptimizationHints,MediaRouter",
                        url,
                        uiProfile,
                        sizeFlag
                    );
                    Process.Start(new ProcessStartInfo(browser, args) { UseShellExecute = false });
                    return;
                }
                catch { }
            }

            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        public static int ReadPortFromDb(string dataDir, int fallbackPort)
        {
            try
            {
                string dbPath = Path.Combine(dataDir, "db.json");
                if (!File.Exists(dbPath)) return fallbackPort;
                string raw = File.ReadAllText(dbPath, Encoding.UTF8);
                Match m = Regex.Match(raw, "\"port\"\\s*:\\s*(\\d+)");
                int p;
                if (m.Success && int.TryParse(m.Groups[1].Value, out p) && p > 0 && p <= 65535)
                {
                    return p;
                }
            }
            catch { }
            return fallbackPort;
        }

        public static string ReadBrowserPathFromDb(string dataDir)
        {
            try
            {
                string dbPath = Path.Combine(dataDir, "db.json");
                if (!File.Exists(dbPath)) return string.Empty;
                string raw = File.ReadAllText(dbPath, Encoding.UTF8);
                Match m = Regex.Match(raw, "\"browserPath\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
                if (m.Success)
                {
                    return m.Groups[1].Value.Replace("\\\\", "\\").Replace("\\\"", "\"");
                }
            }
            catch { }
            return string.Empty;
        }

        private static string FindUiBrowser(string configuredPath)
        {
            if (!string.IsNullOrEmpty(configuredPath) && File.Exists(configuredPath))
            {
                return configuredPath;
            }
            string[] candidates = new string[]
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }
            return string.Empty;
        }

        private static string FindNodeExecutable(string exeDir)
        {
            string localNode = Path.Combine(exeDir, "runtime\\node.exe");
            if (File.Exists(localNode)) return localNode;

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            string[] dirs = pathEnv.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < dirs.Length; i++)
            {
                try
                {
                    string cand = Path.Combine(dirs[i].Trim().Trim('"'), "node.exe");
                    if (File.Exists(cand)) return cand;
                }
                catch { }
            }

            string[] fallbacks = new string[]
            {
                @"C:\Program Files\nodejs\node.exe",
                @"C:\Program Files (x86)\nodejs\node.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\nodejs\node.exe")
            };
            for (int i = 0; i < fallbacks.Length; i++)
            {
                if (File.Exists(fallbacks[i])) return fallbacks[i];
            }
            return string.Empty;
        }
    }
}
