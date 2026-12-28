using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Security.AccessControl;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

// 由 Windows PowerShell 在本机编译。每个活跃实例持有自己的受管 Job 句柄。
public static class AppServiceJob {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Startup {
        public int size;
        public string reserved, desktop, title;
        public int x, y, width, height, charsX, charsY, fill, flags;
        public short show, reservedSize;
        public IntPtr reservedBytes, input, output, error, attributes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }
    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits {
        public long processTime, jobTime;
        public uint flags;
        public UIntPtr minWorking, maxWorking;
        public uint activeLimit;
        public UIntPtr affinity;
        public uint priority, scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits {
        public BasicLimits basic;
        public ulong readOps, writeOps, otherOps, readBytes, writeBytes, otherBytes;
        public UIntPtr processMemory, jobMemory, peakProcessMemory, peakJobMemory;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Accounting {
        public long user, kernel, periodUser, periodKernel;
        public uint faults, total, active, terminated;
    }

    const string Kernel = "kernel32.dll";
    [DllImport(Kernel, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport(Kernel, SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref ExtendedLimits info, int size);
    [DllImport(Kernel, SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting info, int size, IntPtr returned);
    [DllImport(Kernel, SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport(Kernel, SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attr, ref IntPtr value, IntPtr size, IntPtr old, IntPtr returned);
    [DllImport(Kernel)] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport(Kernel, SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcessW(string exe, StringBuilder cmd, IntPtr ps, IntPtr ts, bool inherit, uint flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo proc);
    [DllImport(Kernel, SetLastError=true)] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport(Kernel)] static extern bool CloseHandle(IntPtr handle);
    [DllImport(Kernel)] static extern bool GetExitCodeProcess(IntPtr proc, out uint code);
    [DllImport(Kernel)] static extern bool FreeConsole();
    [DllImport(Kernel)] static extern bool AttachConsole(int pid);
    [DllImport(Kernel, SetLastError=true)] static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
    [DllImport(Kernel)] static extern bool GenerateConsoleCtrlEvent(uint signal, uint group);

    static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
    static void Reply(string text) { Console.Out.WriteLine(text); Console.Out.Flush(); }

    static ProcessInfo Launch(IntPtr job, string exe, string line, string cwd) {
        var limits = new ExtendedLimits();
        limits.basic.flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        Check(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
        var list = Marshal.AllocHGlobal(size);
        try {
            Check(InitializeProcThreadAttributeList(list, 1, 0, ref size));
            try {
                // PROC_THREAD_ATTRIBUTE_JOB_LIST 在创建进程时就绑定 Job，消除先启动再收编的窗口。
                Check(UpdateProcThreadAttribute(list, 0, (IntPtr)0x2000D, ref job, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero));
                var startup = new Startup { size = Marshal.SizeOf(typeof(Startup)), flags = 1, attributes = list };
                ProcessInfo proc;
                // 分离宿主的 Ctrl+C 忽略位可被继承，必须在创建业务进程前恢复。
                Check(SetConsoleCtrlHandler(IntPtr.Zero, false));
                Check(CreateProcessW(exe, new StringBuilder(line), IntPtr.Zero, IntPtr.Zero, false,
                    0x80010, IntPtr.Zero, cwd, ref startup, out proc)); // 扩展属性与独立隐藏控制台
                CloseHandle(proc.thread);
                return proc;
            } finally { DeleteProcThreadAttributeList(list); }
        } finally { Marshal.FreeHGlobal(list); }
    }

    static uint Active(IntPtr job) {
        Accounting value;
        Check(QueryInformationJobObject(job, 1, out value, Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero));
        return value.active;
    }

    static bool WaitEmpty(IntPtr job, int milliseconds) {
        var time = Stopwatch.StartNew();
        while (Active(job) != 0) {
            if (time.ElapsedMilliseconds >= milliseconds) return false;
            Thread.Sleep(40);
        }
        return true;
    }

    static void Finish(IntPtr job, int pid, bool graceful) {
        if (graceful) {
            // 根进程句柄仍在本进程手中。通知只广播到启动时分配的独立控制台。
            FreeConsole();
            if (AttachConsole(pid)) {
                SetConsoleCtrlHandler(IntPtr.Zero, true);
                GenerateConsoleCtrlEvent(0, 0);
                FreeConsole();
                if (WaitEmpty(job, 2500)) return;
            }
        }
        if (Active(job) != 0) Check(TerminateJobObject(job, 1));
        if (!WaitEmpty(job, 5000)) throw new Exception("stop_timeout");
    }

    // Win32 argv 引号规则，保留空参数、引号以及引号前和末尾的反斜线。
    public static string Quote(string arg) {
        var word = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in arg) {
            if (c == '\\') { slashes++; continue; }
            word.Append('\\', c == '"' ? 2 * slashes + 1 : slashes).Append(c);
            slashes = 0;
        }
        return word.Append('\\', 2 * slashes).Append('"').ToString();
    }

    static string Channel(SecurityIdentifier sid, string prefix, string state) {
        var bytes = new byte[16];
        using (var proof = MemoryMappedFile.OpenExisting(state, MemoryMappedFileRights.Read | MemoryMappedFileRights.ReadPermissions)) {
            if (!sid.Equals(proof.GetAccessControl().GetOwner(typeof(SecurityIdentifier)))) throw new Exception("ownership");
            using (var view = proof.CreateViewAccessor(0, 16, MemoryMappedFileAccess.Read)) view.ReadArray(0, bytes, 0, 16);
        }
        var token = new Guid(bytes);
        if (token == Guid.Empty) throw new Exception("busy");
        return prefix + "." + token.ToString("N");
    }

    [DllImport(Kernel, CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr OpenJobObject(uint access, bool inherit, string name);

    public static string Query(string key) {
        var sid = WindowsIdentity.GetCurrent().User;
        string instance = "AppServicesSkills." + sid.Value + "." + key;
        string prefix = @"Global\" + instance;
        string state = @"Local\" + instance + ".proof";
        EventWaitHandle owner;
        if (!EventWaitHandle.TryOpenExisting(prefix + ".owner", EventWaitHandleRights.Synchronize, out owner)) {
            Mutex gate;
            if (Mutex.TryOpenExisting(prefix + ".gate", MutexRights.Synchronize, out gate)) {
                gate.Dispose();
                throw new Exception("busy");
            }
            try {
                using (MemoryMappedFile.OpenExisting(state, MemoryMappedFileRights.Read)) throw new Exception("ownership");
            } catch (FileNotFoundException) { return "not_running"; }
        }
        using (owner) {
            string channel = Channel(sid, prefix, state);
            using (var stop = EventWaitHandle.OpenExisting(channel + ".stop", EventWaitHandleRights.Synchronize))
            using (var done = EventWaitHandle.OpenExisting(channel + ".done", EventWaitHandleRights.Synchronize)) {
                if (stop.WaitOne(0) || done.WaitOne(0)) throw new Exception("busy");
                var job = OpenJobObject(4, false, channel + ".job"); // JOB_OBJECT_QUERY
                if (job == IntPtr.Zero && Marshal.GetLastWin32Error() == 2) throw new Exception("legacy");
                Check(job != IntPtr.Zero);
                try {
                    if (!owner.WaitOne(0) || Active(job) == 0 || stop.WaitOne(0) || done.WaitOne(0)) throw new Exception("busy");
                    return "running";
                } finally { CloseHandle(job); }
            }
        }
    }

    public static void Run(string action, string key, string exe, string line, string cwd, string[] names, string[] values) {
        var sid = WindowsIdentity.GetCurrent().User;
        string instance = "AppServicesSkills." + sid.Value + "." + key;
        string prefix = @"Global\" + instance;
        string state = @"Local\" + instance + ".proof";
        if (action != "start" && action != "stop") throw new ArgumentException();
        using (var gate = new Mutex(false, prefix + ".gate")) {
            bool held = true;
            try {
                try { held = gate.WaitOne(20000); } catch (AbandonedMutexException) { }
                if (!held) throw new Exception("busy");
                bool fresh;
                using (var owner = new EventWaitHandle(false, EventResetMode.ManualReset, prefix + ".owner", out fresh)) {
                    if (!fresh) {
                        string channel = Channel(sid, prefix, state);
                        using (var stop = EventWaitHandle.OpenExisting(channel + ".stop"))
                        using (var done = EventWaitHandle.OpenExisting(channel + ".done")) {
                            if (action == "start") { Reply("already_running"); return; }
                            stop.Set();
                            if (!done.WaitOne(10000)) throw new Exception("stop_timeout");
                            Reply("stopped");
                            return;
                        }
                    }
                    if (action == "stop") { Reply("not_running"); return; }

                    var token = Guid.NewGuid();
                    string current = prefix + "." + token.ToString("N");
                    var security = new MemoryMappedFileSecurity();
                    security.SetOwner(sid);
                    security.AddAccessRule(new AccessRule<MemoryMappedFileRights>(sid, MemoryMappedFileRights.FullControl, AccessControlType.Allow));
                    using (var proof = MemoryMappedFile.CreateNew(state, 16, MemoryMappedFileAccess.ReadWrite,
                        MemoryMappedFileOptions.None, security, HandleInheritability.None))
                    using (var stop = new EventWaitHandle(false, EventResetMode.ManualReset, current + ".stop"))
                    using (var done = new EventWaitHandle(false, EventResetMode.ManualReset, current + ".done")) {
                        var job = CreateJobObject(IntPtr.Zero, current + ".job");
                        Check(job != IntPtr.Zero);
                        try {
                            using (var view = proof.CreateViewAccessor()) view.WriteArray(0, token.ToByteArray(), 0, 16);
                            for (int i = 0; i < names.Length; i++) Environment.SetEnvironmentVariable(names[i], values[i]);
                            var proc = Launch(job, exe, line, cwd);
                            using (var exited = new EventWaitHandle(false, EventResetMode.ManualReset)) {
                                exited.SafeWaitHandle = new SafeWaitHandle(proc.process, true);
                                if (exited.WaitOne(1500)) {
                                    uint code;
                                    GetExitCodeProcess(proc.process, out code);
                                    Finish(job, proc.pid, false);
                                    throw new Exception("exit_" + code);
                                }
                                owner.Set();
                                Reply("started");
                                gate.ReleaseMutex();
                                held = false;
                                int signal = WaitHandle.WaitAny(new WaitHandle[] { stop, exited });
                                stop.Set();
                                owner.Reset();
                                Finish(job, proc.pid, signal == 0 && !exited.WaitOne(0));
                            }
                        } finally { CloseHandle(job); }
                        proof.Dispose();
                        owner.Close();
                        done.Set();
                    }
                }
            } finally { if (held) gate.ReleaseMutex(); }
        }
    }
}
