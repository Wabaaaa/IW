#!/usr/bin/env python3
"""
SafeChat Shield — WASM Build Script

Compiles toxic_detector.c to WebAssembly using Emscripten.
Requires: Emscripten SDK installed and active (emsdk_env.sh sourced).

Usage:
    python3 build_wasm.py

Output:
    toxic_detector.js  — Emscripten JS glue code
    toxic_detector.wasm — Compiled WebAssembly binary
"""

import subprocess
import sys
import os
import shutil


def check_emscripten() -> bool:
    """Verify emcc is available on PATH."""
    try:
        result = subprocess.run(
            ["emcc", "--version"],
            capture_output=True, text=True, timeout=10
        )
        if result.returncode == 0:
            version_line = result.stdout.strip().split("\n")[0]
            print(f"[OK] Emscripten found: {version_line}")
            return True
    except FileNotFoundError:
        pass
    except subprocess.TimeoutExpired:
        print("[ERROR] emcc timed out.")
        return False

    print("[ERROR] Emscripten (emcc) not found on PATH.")
    print("")
    print("Install instructions:")
    print("  git clone https://github.com/emscripten-core/emsdk.git")
    print("  cd emsdk")
    print("  ./emsdk install latest")
    print("  ./emsdk activate latest")
    print("  source ./emsdk_env.sh")
    print("")
    print("Then re-run: python3 build_wasm.py")
    return False


def compile_to_wasm() -> bool:
    """Run emcc to compile C source to WASM + JS glue."""
    source = "toxic_detector.c"
    output_base = "toxic_detector"

    if not os.path.exists(source):
        print(f"[ERROR] Source file '{source}' not found in current directory.")
        return False

    print(f"\n[BUILD] Compiling {source} -> {output_base}.wasm + {output_base}.js")

    # Emscripten compiler flags:
    # -O3              : aggressive optimization for speed
    # -s WASM=1        : output WebAssembly
    # -s NO_ENTRY=1    : no main() function
    # --no-entry       : same as above, for newer emcc
    # EXPORTED_FUNCTIONS : which C functions to expose to JS
    # ALLOW_MEMORY_GROWTH : allow WASM memory to expand at runtime
    exported = [
        "_malloc",
        "_free",
        "_analyze_text",
        "_get_score",
        "_get_match_count",
        "_get_keyword_ptr",
    ]
    exported_str = "[" + ",".join(f"'{f}'" for f in exported) + "]"

    cmd = [
        "emcc",
        source,
        "-O3",
        "-s", "WASM=1",
        "-s", f"EXPORTED_FUNCTIONS={exported_str}",
        "-s", "ALLOW_MEMORY_GROWTH=1",
        "-s", "NO_ENTRY=1",
        "--no-entry",
        "-o", f"{output_base}.js",
    ]

    try:
        result = subprocess.run(
            cmd, capture_output=True, text=True, timeout=60
        )
    except subprocess.TimeoutExpired:
        print("[ERROR] Compilation timed out after 60s.")
        return False
    except Exception as e:
        print(f"[ERROR] Failed to run emcc: {e}")
        return False

    if result.returncode != 0:
        print("[ERROR] Compilation failed. emcc stderr:")
        print(result.stderr)
        return False

    # Verify output files exist
    wasm_path = f"{output_base}.wasm"
    js_path = f"{output_base}.js"

    if not os.path.exists(wasm_path):
        print(f"[ERROR] Expected output '{wasm_path}' was not created.")
        if result.stderr:
            print("emcc stderr:", result.stderr)
        return False

    wasm_size = os.path.getsize(wasm_path)
    js_size = os.path.getsize(js_path) if os.path.exists(js_path) else 0

    print(f"[OK] Compilation successful!")
    print(f"     {wasm_path}: {wasm_size:,} bytes")
    print(f"     {js_path}:   {js_size:,} bytes")

    return True


def print_summary(success: bool):
    """Print final build summary."""
    print("\n" + "=" * 52)
    if success:
        print("  BUILD SUCCESSFUL")
        print("")
        print("  Next steps:")
        print("    1. Copy toxic_detector.js and toxic_detector.wasm")
        print("       into your extension directory.")
        print("    2. Load the extension in chrome://extensions")
        print("       (Developer mode -> Load unpacked)")
        print("    3. The extension will auto-detect WASM and use it")
        print("       for text analysis. Falls back to JS if missing.")
    else:
        print("  BUILD FAILED")
        print("")
        print("  The extension will still work using the JavaScript")
        print("  fallback engine. WASM is an optional optimization.")
    print("=" * 52)


def main():
    print("=" * 52)
    print("  SafeChat Shield — WASM Build Tool")
    print("=" * 52)

    if not check_emscripten():
        print_summary(False)
        sys.exit(1)

    success = compile_to_wasm()
    print_summary(success)
    sys.exit(0 if success else 1)


if __name__ == "__main__":
    main()