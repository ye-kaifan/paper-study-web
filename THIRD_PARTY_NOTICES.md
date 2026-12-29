# Third-party notices

The [MIT license](LICENSE) covers the original Paper Study Web code, artwork and demonstration material. The following bundled dependencies retain their own terms. Versions refer to the shipped files. The generated [demo](examples/demo-paper/assets/) contains copies of the same assets and license files.

| Component | Version | Terms and local notices |
| --- | --- | --- |
| [KaTeX](https://github.com/KaTeX/KaTeX) | 0.19.1 | [MIT](plugins/paper-reader/skills/study-paper/assets/reader/assets/katex/LICENSE). The stylesheet refers only to the bundled WOFF2 fonts. |
| KaTeX fonts | 20 WOFF2 files | [SIL Open Font License 1.1](plugins/paper-reader/skills/study-paper/assets/reader/assets/katex/fonts/OFL.txt). The copyright notices and reserved names come from the font metadata. |
| [CodeMirror 6](https://codemirror.net/) and dependencies | commands 6.11.2, language 6.13.1, state 6.7.6, view 6.44.3 | [MIT and package notices](plugins/paper-reader/skills/study-paper/assets/reader/assets/codemirror/LICENSE.txt), including the bundled Lezer and utility packages |
| [markdown-it](https://github.com/markdown-it/markdown-it) | 14.3.3 | [MIT](plugins/paper-reader/skills/study-paper/assets/reader/assets/markdown-it/LICENSE) |
| MathJax (mathjax-full), mhchemparser | 3.2.2, 4.2.1 | [Apache License 2.0](plugins/paper-reader/skills/study-paper/assets/reader/assets/note-libs/LICENSE.txt) |
| Prism, Turndown, turndown-plugin-gfm, markdown-it-footnote | 1.30.0, 7.2.1, 1.0.2, 4.0.0 | [MIT and copyright notices](plugins/paper-reader/skills/study-paper/assets/reader/assets/note-libs/LICENSE.txt) |
| diff | 8.0.3 | [BSD 3-Clause](plugins/paper-reader/skills/study-paper/assets/reader/assets/note-libs/LICENSE.txt) |

[Bundle sources and the dependency lockfile](tests/note-libs/) include the build inputs for the note libraries. When redistributing a generated reader, keep the license files under `assets/`.

## Separately installed tools

Building a reader uses [PyMuPDF](https://pymupdf.readthedocs.io/en/latest/about.html#license-and-copyright) (AGPL or commercial license) and [lxml](https://lxml.de/FAQ.html#what-license-does-lxml-use) (BSD-style license). They are installed separately. Python, Chromium-based browsers, Playwright, Node.js, esbuild and the Apple toolchain are also external tools. Review upstream terms for your own distribution. The local save service uses only the Python standard library.

A user-supplied paper, its figures and translations are not covered by this repository's license.
