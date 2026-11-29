"""Installs Elmo tool on this PC and makes the "Elmo tool" shortcuts (desktop + Start menu).

Run by "Elmo tool.bat" with the Python that works:  python install.py
- A downloaded copy is copied once into %LOCALAPPDATA%\\Programs\\Elmo tool, so the app stays on the PC even when
  the download folder is deleted. That copy updates itself (server.py), so an existing install is never overwritten.
- The shortcuts start the helper with pythonw.exe (no console window) and the helper opens the app window.
- The owner's working copy (it has a .git folder) is not copied; it gets its own "Elmo tool (dev)" shortcut.
Prints the folder to start the app from as the last line (the .bat reads it). Everything else goes to stderr.

For tests: ELMO_INSTALL_DIR replaces the install folder, ELMO_SHORTCUT_DIRS (separated by ;) the shortcut folders,
ELMO_NO_MESSAGE=1 skips the "installed" message box.
"""
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
NAME = 'Elmo tool'
SKIP_DIRS = {'.git', '__pycache__', '.claude', 'node_modules'}
SKIP_EXT = ('.pyc', '.lnk', '.fbnew', '.fbtmp', '.tmp')
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def log(*a):
    print(*a, file=sys.stderr)


def norm(p):
    return os.path.normcase(os.path.realpath(p))


def install_dir():
    if os.environ.get('ELMO_INSTALL_DIR'):
        return os.path.normpath(os.environ['ELMO_INSTALL_DIR'])
    base = os.environ.get('LOCALAPPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Local')
    return os.path.normpath(os.path.join(base, 'Programs', NAME))


def shortcut_dirs():
    """The user's desktop and Start menu "Programs" folder (also when the desktop lives in OneDrive)."""
    if os.environ.get('ELMO_SHORTCUT_DIRS'):
        return [d for d in os.environ['ELMO_SHORTCUT_DIRS'].split(';') if d]
    out = []
    try:
        import ctypes
        from ctypes import wintypes
        for csidl in (0x0010, 0x0002):   # CSIDL_DESKTOPDIRECTORY, CSIDL_PROGRAMS
            buf = ctypes.create_unicode_buffer(wintypes.MAX_PATH)
            if ctypes.windll.shell32.SHGetFolderPathW(None, csidl, None, 0, buf) == 0 and buf.value:
                out.append(buf.value)
    except (ImportError, AttributeError, OSError):
        pass
    if not out:
        out = [os.path.join(os.path.expanduser('~'), 'Desktop')]
    return out


def copy_app(src, dest):
    """Copies the app files (not git data, caches or shortcuts). Writes to a new folder first, then renames it."""
    tmp = dest + '.fbtmp'
    if os.path.isdir(tmp):
        shutil.rmtree(tmp, ignore_errors=True)
    for root, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        rel = os.path.relpath(root, src)
        target = os.path.join(tmp, rel) if rel != '.' else tmp
        os.makedirs(target, exist_ok=True)
        for f in files:
            if f.lower().endswith(SKIP_EXT):
                continue
            shutil.copy2(os.path.join(root, f), os.path.join(target, f))
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    os.replace(tmp, dest)


def pythonw():
    """The windowless Python next to the one running this script (same Python, so Pillow is there too)."""
    exe = sys.executable
    w = os.path.join(os.path.dirname(exe), 'pythonw.exe')
    return w if os.path.isfile(w) else exe


def make_shortcuts(app, label):
    """Desktop and Start menu shortcuts that start <app>/server.py --open with pythonw.exe and the Elmo icon."""
    icon = os.path.join(app, 'assets', 'icon.ico')
    items = [{'lnk': os.path.join(d, label + '.lnk'), 'target': pythonw(), 'args': '"%s" --open' % os.path.join(app, 'server.py'),
              'wd': app, 'icon': icon if os.path.isfile(icon) else ''} for d in shortcut_dirs()]
    # WScript.Shell writes .lnk files; the values travel in an environment variable, so no quoting problems
    ps = ("$items = $env:ELMO_LNKS | ConvertFrom-Json; $sh = New-Object -ComObject WScript.Shell; "
          "foreach ($i in $items) { $s = $sh.CreateShortcut($i.lnk); $s.TargetPath = $i.target; $s.Arguments = $i.args; "
          "$s.WorkingDirectory = $i.wd; if ($i.icon) { $s.IconLocation = $i.icon + ',0' }; "
          "$s.Description = 'Elmo tool: Hearts of Iron IV modding'; $s.Save() }")
    env = dict(os.environ, ELMO_LNKS=json.dumps(items))
    r = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], env=env,
                       capture_output=True, text=True, timeout=60, creationflags=NO_WINDOW)
    if r.returncode != 0:
        log('Could not make the shortcuts:', (r.stderr or '').strip()[:500])
        return []
    return [i['lnk'] for i in items]


def tell_installed(app):
    if os.environ.get('ELMO_NO_MESSAGE'):
        return
    text = ('Elmo tool is now installed on this PC.\n\n'
            'Start it from the Elmo tool icon on your desktop or in the Start menu. '
            'You do not need the .bat file any more, and you can delete the folder you downloaded.\n\n'
            'Installed in: ' + app)
    ps = ("Add-Type -AssemblyName PresentationFramework; "
          "[System.Windows.MessageBox]::Show($env:ELMO_MSG, 'Elmo tool', 'OK', 'Information') | Out-Null")
    try:   # does not wait: the app window opens at the same time
        subprocess.Popen(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps],
                         env=dict(os.environ, ELMO_MSG=text), creationflags=NO_WINDOW)
    except OSError:
        pass


def main():
    dev = os.path.isdir(os.path.join(HERE, '.git'))
    if dev:
        app, label, fresh = HERE, NAME + ' (dev)', False
    else:
        app, label, fresh = install_dir(), NAME, False
        if norm(app) != norm(HERE) and not os.path.isfile(os.path.join(app, 'server.py')):
            try:
                copy_app(HERE, app)
                fresh = True
                log('Installed Elmo tool in', app)
            except OSError as e:   # cannot write there: keep running from the downloaded folder
                log('Could not install in %s (%s); running from %s' % (app, e, HERE))
                app = HERE
    if os.name == 'nt':
        try:
            made = make_shortcuts(app, label)
            if made:
                log('Shortcuts:', ', '.join(made))
        except (OSError, subprocess.SubprocessError) as e:
            log('Could not make the shortcuts:', e)
    if fresh:
        tell_installed(app)
    print(app)


if __name__ == '__main__':
    main()
