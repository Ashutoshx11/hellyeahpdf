// Copy for the About, Blog, Sponsor and Donate pages. Replace each PLACEHOLDER with your own words;
// until then the page shows a clearly marked "coming soon" box in its place.
export const PLACEHOLDER = null
type Text = string | typeof PLACEHOLDER
type Link = { label: string; href: string | typeof PLACEHOLDER }
type Section = { heading: string; body: Text; links?: Link[] }
export type ContentPage = { intro: Text; sections: Section[] }

export const CONTENT: Record<"/about" | "/technical-blog" | "/sponsor" | "/donate", ContentPage> = {
  "/about": {
    intro: PLACEHOLDER,
    sections: [
      { heading: "Why we built it", body: PLACEHOLDER },
      { heading: "Who we are", body: PLACEHOLDER },
      { heading: "Contact", body: PLACEHOLDER, links: [{ label: "Email", href: PLACEHOLDER }, { label: "GitHub", href: "https://github.com/Ashutoshx7/hellyeahpdf" }] },
      {
        heading: "Licence and source code",
        body: "Hell Yeah PDF is free software under the GNU Affero General Public License v3.0. You can read, run, change and share its source code.",
        links: [{ label: "Source code", href: "https://github.com/Ashutoshx7/hellyeahpdf" }, { label: "AGPL-3.0", href: "https://www.gnu.org/licenses/agpl-3.0.html" }],
      },
    ],
  },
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
  { name: "docx", use: "PDF to Word", license: "MIT", href: "https://github.com/dolanmiu/docx" },
  { name: "React Flow", use: "Workflow Builder canvas", license: "MIT", href: "https://github.com/xyflow/xyflow" },
  { name: "JSZip", use: "ZIP downloads", license: "MIT or GPL-3.0 (used under MIT)", href: "https://github.com/Stuk/jszip" },
  { name: "Trystero", use: "P2P File Share: direct, encrypted browser-to-browser connections", license: "MIT", href: "https://github.com/dmotz/trystero" },
  { name: "QR Code Generator (qrcode-generator)", use: "P2P File Share QR codes", license: "MIT", href: "https://github.com/kazuhikoarase/qrcode-generator" },
]
