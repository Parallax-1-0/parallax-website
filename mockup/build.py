#!/usr/bin/env python3
"""Join the mockup's parts into one page.

Run `python3 mockup/build.py`, then open mockup/index.html in a browser.
Edit the parts in sections/, cursor/, base.css and px.js, never index.html itself.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SECTIONS = ["opening", "how", "build", "candles", "pods", "end"]  # page order

# The sections use short names; these are the site's own files in assets/.
ASSETS = {
    "../assets/mark.svg": "../assets/parallax-fund-mark.svg",
    "../assets/wordmark.svg": "../assets/parallax-fund-wordmark.svg",
    "../assets/nvidia-inception.svg": "../assets/nvidia-inception-program-badge-rgb-for-screen.svg",
}

HEAD = """<!DOCTYPE html>
<html lang="en">
<!-- Made by build.py. Edit the parts, not this file. -->
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Parallax Fund mockup</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500&family=Geist+Mono&family=Inter:wght@400;500&display=swap" rel="stylesheet">
<style>
"""

# NVIDIA's official badge, used unaltered. Do not recolor, crop or redraw it.
NVIDIA_STRIP = """<div class="strip light gutter"><div class="member"><span>A Member of</span><img src="../assets/nvidia-inception.svg" alt="NVIDIA Inception Program" width="167" height="72"></div></div>
"""

FOOTER = """<footer class="foot light gutter"><div class="in"><span>© 2026 Parallax Fund</span><p class="legal">NVIDIA and the NVIDIA logo are trademarks and/or registered trademarks of NVIDIA Corporation in the U.S. and other countries.</p></div></footer>
"""


def read(path: str) -> str:
    """Return one part of the mockup as text."""
    return (ROOT / path).read_text(encoding="utf-8")


def build() -> str:
    """Return the whole page. Raises FileNotFoundError if a part is missing."""
    css = [read("base.css")]
    scripts = [read("px.js")]
    body = []
    for name in SECTIONS:
        if name == "pods":  # the pods drawings are shared with the ending
            css.append(read("sections/pods/lib.css"))
            scripts.append(read("sections/pods/lib.js"))
        css.append(read(f"sections/{name}/section.css"))
        scripts.append(read(f"sections/{name}/section.js"))
        body.append(read(f"sections/{name}/section.html"))
        if name == "how":
            body.append(NVIDIA_STRIP)
    css.append(read("cursor/cursor.css"))
    scripts.append(read("cursor/cursor.js"))
    scripts.append("if(PX.cursors.solid)PX.cursors.solid.start();")

    page = HEAD + "\n".join(css) + "\n</style>\n</head>\n<body>\n<main>\n" + "\n".join(body) + "</main>\n" + FOOTER
    page += "".join(f"<script>\n{script}\n</script>\n" for script in scripts) + "</body>\n</html>\n"
    for short, real in ASSETS.items():
        page = page.replace(short, real)
    return page


if __name__ == "__main__":
    (ROOT / "index.html").write_text(build(), encoding="utf-8")
    print("wrote", ROOT / "index.html")
