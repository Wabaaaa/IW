#!/usr/bin/env python3
"""
SafeChat Shield — Icon Generator

Creates the extension icons (16×16, 48×48, 128×128) as PNG files.
Requires: Pillow  (pip install Pillow)

Usage:
    python3 create_icons.py
"""

import os
import sys

try:
    from PIL import Image, ImageDraw
except ImportError:
    print("[ERROR] Pillow is required. Install with: pip install Pillow")
    sys.exit(1)


def create_shield_icon(size: int, path: str):
    """Draw a red shield with a white checkmark at the given resolution."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    cx = size / 2
    margin = size * 0.12

    # Shield outline — a hexagonal shield shape
    shield_pts = [
        (cx, margin),                      # top center
        (size - margin, margin * 1.6),     # top right
        (size - margin, size * 0.58),      # mid right
        (cx, size - margin),               # bottom point
        (margin, size * 0.58),             # mid left
        (margin, margin * 1.6),            # top left
    ]

    # Fill with red gradient effect (darker at top, brighter at bottom)
    draw.polygon(shield_pts, fill=(220, 40, 60, 255))

    # Slightly brighter inner shield for depth
    inner_margin = size * 0.18
    inner_pts = [
        (cx, inner_margin),
        (size - inner_margin, inner_margin * 1.5),
        (size - inner_margin, size * 0.56),
        (cx, size - inner_margin),
        (inner_margin, size * 0.56),
        (inner_margin, inner_margin * 1.5),
    ]
    draw.polygon(inner_pts, fill=(255, 59, 92, 255))

    # White checkmark
    lw = max(2, int(size / 10))
    check_start = (cx - size * 0.22, cx + size * 0.03)
    check_mid   = (cx - size * 0.05, cx + size * 0.20)
    check_end   = (cx + size * 0.24, cx - size * 0.14)

    draw.line([check_start, check_mid], fill=(255, 255, 255, 255), width=lw)
    draw.line([check_mid, check_end],   fill=(255, 255, 255, 255), width=lw)

    # Round the corners with a circular mask for a polished look
    mask = Image.new("L", (size, size), 0)
    mask_draw = ImageDraw.Draw(mask)
    radius = size * 0.18
    mask_draw.ellipse(
        [(size / 2 - radius, size / 2 - radius),
         (size / 2 + radius, size / 2 + radius)],
        fill=255
    )
    # Actually, for extension icons a square shape is fine.
    # Skip masking — shield shape already looks good.

    img.save(path, "PNG")
    print(f"[OK] {path}  ({size}×{size}, {os.path.getsize(path):,} bytes)")


def main():
    os.makedirs("icons", exist_ok=True)
    print("SafeChat Shield — Icon Generator")
    print("-" * 40)

    create_shield_icon(16,  "icons/icon16.png")
    create_shield_icon(48,  "icons/icon48.png")
    create_shield_icon(128, "icons/icon128.png")

    print("-" * 40)
    print("[DONE] All icons created in icons/")


if __name__ == "__main__":
    main()