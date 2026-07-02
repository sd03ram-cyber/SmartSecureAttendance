"""
Attendance Management System — Launcher
Starts the Flask backend and opens the browser automatically.
Usage: python run.py
"""

import os
import sys
import subprocess
import time
import webbrowser
import urllib.request
import urllib.error


def wait_for_server(url, timeout=15):
    """Wait until the backend server responds."""
    start_time = time.time()
    while time.time() - start_time < timeout:
        try:
            response = urllib.request.urlopen(url)
            if response.getcode() == 200:
                return True
        except (urllib.error.URLError, ConnectionResetError, ConnectionRefusedError):
            time.sleep(0.5)
    return False


def main():
    print("\n" + "=" * 50)
    print("  Attendance Management System")
    print("=" * 50 + "\n")

    # ── Define paths ─────────────────────────────────────────────
    base_dir = os.path.dirname(os.path.abspath(__file__))
    backend_dir = os.path.join(base_dir, 'backend')
    app_path = os.path.join(backend_dir, 'app.py')

    if not os.path.exists(app_path):
        print(f"[!] Error: Could not find backend/app.py")
        sys.exit(1)

    # ── Start the backend server ─────────────────────────────────
    url = "http://127.0.0.1:5000"
    print(f"[*] Starting server...")

    # Use a clean environment — do NOT set WERKZEUG_RUN_MAIN
    # as that causes WERKZEUG_SERVER_FD errors on Windows
    env = os.environ.copy()
    # Remove any stale Werkzeug env vars that could cause issues
    env.pop('WERKZEUG_RUN_MAIN', None)
    env.pop('WERKZEUG_SERVER_FD', None)

    server_process = subprocess.Popen(
        [sys.executable, app_path],
        cwd=backend_dir,
        env=env
    )

    # ── Wait for the server to be ready ──────────────────────────
    print(f"[*] Waiting for server at {url}...")

    if wait_for_server(url):
        print("[OK] Server is running!")
        print("[*] Opening browser...\n")

        # Small extra delay for stability
        time.sleep(0.5)
        
        opened = False
        chrome_paths = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
        ]
        for path in chrome_paths:
            if os.path.exists(path):
                try:
                    subprocess.Popen([path, "--new-window", url])
                    opened = True
                    break
                except Exception as e:
                    print(f"[*] Failed to launch Chrome: {e}")
                    
        if not opened:
            webbrowser.open(url)


        print("=" * 50)
        print(f"  App running at: {url}")
        print("  Press Ctrl+C to stop the server.")
        print("=" * 50 + "\n")

        try:
            server_process.wait()
        except KeyboardInterrupt:
            print("\n[*] Shutting down server...")
            server_process.terminate()
            try:
                server_process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server_process.kill()
            print("[OK] Server stopped. Goodbye!")
    else:
        print("\n[!] Error: Server did not start within 15 seconds.")
        print("[!] Check for errors above (port in use, missing packages, etc.)")
        server_process.terminate()
        sys.exit(1)


if __name__ == "__main__":
    main()
