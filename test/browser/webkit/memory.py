# How much memory a page takes in the Mac's own WebKit: python3 -I memory.py <process id of the app> [seconds between two looks]
# One line of JSON per look, until the app has ended: the app and its helpers (the page, the graphics process, the network, the services
# that translate graphics programs), each with its memory now and its own highest value so far, in MB ("physical footprint", the number
# the Activity Monitor shows). A helper is a process of WebKit or of Metal's compiler that is younger than the app and that macOS puts
# to the same account: the app's own, or, for an app started in a terminal, the terminal's. Only the same user's; nothing is changed.
import ctypes, json, os, sys, time

lib = ctypes.CDLL(None, use_errno=True)
lib.responsibility_get_pid_responsible_for_pid.restype = ctypes.c_int
app, pause, began = int(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 0.1, time.time()


class Usage(ctypes.Structure):  # rusage_info_v4 in <sys/resource.h>
    _fields_ = [('uuid', ctypes.c_uint8 * 16), ('n', ctypes.c_uint64 * 40)]


def pids():
    room = (ctypes.c_int * 8192)()
    return [p for p in room[:lib.proc_listallpids(room, ctypes.sizeof(room))] if p > 0]


def name(pid):
    text = ctypes.create_string_buffer(4096)
    return os.path.basename(text.value.decode(errors='replace')) if lib.proc_pidpath(pid, text, 4096) > 0 else '?'


def usage(pid):
    use = Usage()
    return use.n if lib.proc_pid_rusage(pid, 4, ctypes.byref(use)) == 0 else None


names, account, born = {}, {app, lib.responsibility_get_pid_responsible_for_pid(app)}, usage(app)[8]
while True:
    try: os.kill(app, 0)
    except ProcessLookupError: break
    look = []
    for pid in pids():
        if pid not in names: names[pid] = name(pid)
        if pid != app and not (names[pid].startswith(('com.apple.WebKit.', 'MTLCompiler')) and lib.responsibility_get_pid_responsible_for_pid(pid) in account): continue
        n = usage(pid)
        if n and n[8] >= born: look.append([names[pid], pid, round(n[7] / 1e6), round(n[28] / 1e6)])
    print(json.dumps({'at': round(time.time() - began, 2), 'all': sum(p[2] for p in look), 'each': look}), flush=True)
    time.sleep(pause)
