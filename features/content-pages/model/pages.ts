// Copy for the Blog, Sponsor and Donate pages (About has its own layout in content-page.tsx). Replace each PLACEHOLDER
// with your own words. Until a page has real copy it shows an honest "not yet" state with only links that exist.
export const PLACEHOLDER = null
type Text = string | typeof PLACEHOLDER
type Link = { label: string; href: string | typeof PLACEHOLDER }
type Section = { heading: string; body: Text; links?: Link[] }
export type ContentPage = { intro: Text; sections: Section[] }

export const CONTENT: Record<"/technical-blog" | "/sponsor" | "/donate", ContentPage> = {
  "/technical-blog": {
    intro: PLACEHOLDER,
    // Each post: { heading: title, body: summary, links: [{ label: "Read", href: url }] }
    sections: [],
  },
  "/sponsor": {
    intro: PLACEHOLDER,
    sections: [
      { heading: "What a sponsored slot includes", body: PLACEHOLDER },
      { heading: "Get in touch", body: PLACEHOLDER, links: [{ label: "Email us", href: PLACEHOLDER }] },
    ],
  },
  "/donate": {
    intro: PLACEHOLDER,
    sections: [
      { heading: "Ways to give", body: PLACEHOLDER, links: [{ label: "GitHub Sponsors", href: PLACEHOLDER }, { label: "UPI", href: PLACEHOLDER }] },
    ],
  },
}

/** True once a page has any real copy: then it shows that copy instead of its "not yet" state. */
export function hasContent(page: ContentPage) {
  return page.intro !== PLACEHOLDER || page.sections.some((section) => section.body !== PLACEHOLDER || section.links?.some((link) => link.href !== PLACEHOLDER))
}

/** The repository and licence, as shown on About. The licence matches LICENSE at the repo root. */
export const SOURCE = { href: "https://github.com/Karnx7/hellyeahpdf", label: "github.com/Karnx7/hellyeahpdf" }
export const LICENCE = { name: "GNU Affero General Public License v3.0", short: "AGPL-3.0", href: "https://www.gnu.org/licenses/agpl-3.0.html" }
/** Files that exist at the root of the repository. */
export const REPO_FILES = {
  contributing: `${SOURCE.href}/blob/main/CONTRIBUTING.md`,
  commits: `${SOURCE.href}/commits/main`,
  issues: `${SOURCE.href}/issues`,
}

/** Third-party engines bundled with the app, with their licences (shown on About for attribution). */
export const CREDITS: Array<{ name: string; use: string; license: string; href: string }> = [
  { name: "BentoPDF", use: "Tool designs and approaches this project learns from and adapts", license: "AGPL-3.0", href: "https://github.com/alam00000/bentopdf" },
  { name: "pdf.js", use: "Previews, PDF to Images, PDF to Word", license: "Apache-2.0", href: "https://github.com/mozilla/pdf.js" },
  { name: "pdf-lib", use: "Page tools, merging, compression, filing", license: "MIT", href: "https://github.com/Hopding/pdf-lib" },
  { name: "qpdf (qpdf-wasm)", use: "Unlock and Protect", license: "Apache-2.0 (wrapper ISC)", href: "https://github.com/qpdf/qpdf" },
  { name: "EmbedPDF and PDFium", use: "Edit & Annotate", license: "MIT (PDFium: BSD-3-Clause/Apache-2.0)", href: "https://github.com/embedpdf/embed-pdf-viewer" },
  { name: "LibreOffice (libreoffice-converter)", use: "Office to PDF", license: "MPL-2.0", href: "https://www.libreoffice.org/" },
  { name: "Noto Sans", use: "Editor text font", license: "SIL Open Font License 1.1", href: "https://fonts.google.com/noto" },
  { name: "DejaVu Sans", use: "₹, Greek and Cyrillic in stamps and Text to PDF", license: "Bitstream Vera licence (free use and redistribution)", href: "https://dejavu-fonts.github.io" },
  { name: "Noto Sans Devanagari", use: "Hindi in stamps, Text to PDF and searchable scans", license: "SIL Open Font License 1.1", href: "https://fonts.google.com/noto/specimen/Noto+Sans+Devanagari" },
  { name: "HarfBuzz (harfbuzzjs)", use: "Shaping Hindi text so its letters join and reorder correctly", license: "MIT (HarfBuzz: Old MIT)", href: "https://github.com/harfbuzz/harfbuzzjs" },
  { name: "Dancing Script and Caveat", use: "Typed signatures in Sign PDF", license: "SIL Open Font License 1.1", href: "https://fontsource.org" },
  { name: "fontkit (pdf-lib fork)", use: "Embedding fonts", license: "MIT", href: "https://github.com/Hopding/fontkit" },
  { name: "BusyTeX (texlyre-busytex)", use: "LaTeX Editor: pdfTeX, XeTeX and BibTeX compiled to WebAssembly", license: "AGPL-3.0-or-later", href: "https://github.com/TeXlyre/texlyre-busytex" },
  { name: "Biber", use: "LaTeX Editor: biblatex bibliographies", license: "Artistic-2.0", href: "https://github.com/plk/biber" },
  { name: "TeX Live", use: "LaTeX Editor: the packages, classes and fonts", license: "Free licences (LPPL, GPL, OFL and others; see TeX Live's LICENSE.TL)", href: "https://tug.org/texlive/" },
  { name: "CodeMirror", use: "LaTeX Editor: the code editor, its LaTeX mode, search and autocompletion", license: "MIT", href: "https://codemirror.net" },
  { name: "docx", use: "PDF to Word and LaTeX Editor", license: "MIT", href: "https://github.com/dolanmiu/docx" },
  { name: "React Flow", use: "Workflow Builder canvas", license: "MIT", href: "https://github.com/xyflow/xyflow" },
  { name: "JSZip", use: "ZIP downloads", license: "MIT or GPL-3.0 (used under MIT)", href: "https://github.com/Stuk/jszip" },
  { name: "Trystero", use: "P2P File Share: direct, encrypted browser-to-browser connections", license: "MIT", href: "https://github.com/dmotz/trystero" },
  { name: "QR Code Generator (qrcode-generator)", use: "P2P File Share QR codes", license: "MIT", href: "https://github.com/kazuhikoarase/qrcode-generator" },
  { name: "Screenshot Studio", use: "Screenshot Editor: its canvas sizes and motion presets, adapted; its editor as the model for one place to beautify screenshots", license: "Apache-2.0", href: "https://github.com/opennookorg/screenshot-studio" },
  { name: "Shiki", use: "Screenshot Editor code images: syntax highlighting and its bundled VS Code themes", license: "MIT", href: "https://github.com/shikijs/shiki" },
  { name: "Inter, Geist, JetBrains Mono and Instrument Serif", use: "Screenshot Editor text and code fonts, served from this site", license: "SIL Open Font License 1.1", href: "https://fontsource.org" },
]
