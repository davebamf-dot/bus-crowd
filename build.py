#!/usr/bin/env python3
"""Inline src/ into a single offline index.html."""
from pathlib import Path
root = Path(__file__).parent
shell = (root / 'src/shell.html').read_text()
out = (shell.replace('/*STYLE*/', (root / 'src/style.css').read_text())
            .replace('/*CORE*/', (root / 'src/core.js').read_text())
            .replace('/*GAME*/', (root / 'src/game.js').read_text()))
(root / 'index.html').write_text(out)
print('index.html', len(out) // 1024, 'KB')
