// XMP metadata (ISO 16684-1) for the fields Edit Metadata shows. Workers have no DOMParser, so the packet is
// read with patterns that follow XMP's two ways of writing a property: as an element, or as an attribute of
// rdf:Description. Prefixes are resolved through the packet's own xmlns declarations.

import type { PdfMetadata } from "../contracts.ts"

const NS = {
  dc: "http://purl.org/dc/elements/1.1/",
  pdf: "http://ns.adobe.com/pdf/1.3/",
  xmp: "http://ns.adobe.com/xap/1.0/",
  pdfaid: "http://www.aiim.org/pdfa/ns/id/",
  pdfuaid: "http://www.aiim.org/pdfua/ns/id/",
  xmpMM: "http://ns.adobe.com/xap/1.0/mm/",
} as const
type Namespace = keyof typeof NS

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function unescapeXml(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&")
}

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    // Control characters other than tab and newline aren't allowed in XML 1.0.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
}

/** Decodes a metadata stream's bytes: UTF-8 normally, UTF-16 when it starts with a byte order mark. */
export function decodeXmp(bytes: Uint8Array) {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2))
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2))
  return new TextDecoder("utf-8").decode(bytes)
}

/** Every prefix the packet binds to each namespace, plus the usual one. */
function prefixes(xml: string) {
  const found = Object.fromEntries(Object.entries(NS).map(([name]) => [name, new Set([name])])) as Record<Namespace, Set<string>>
  for (const match of xml.matchAll(/xmlns:([\w.-]+)\s*=\s*["']([^"']+)["']/g)) {
    const name = (Object.keys(NS) as Namespace[]).find((key) => NS[key] === match[2])
    if (name) found[name].add(match[1])
  }
  return found
}

/** The text of one property: its first x-default (or first) list item, or its plain value. */
function property(xml: string, names: Set<string>, local: string, list: "alt" | "seq" | "plain") {
  for (const prefix of names) {
    const name = escapeRegExp(`${prefix}:${local}`)
    const element = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml)
    if (element) {
      const items = [...element[1].matchAll(/<rdf:li(\s[^>]*)?>([\s\S]*?)<\/rdf:li>/g)]
      if (!items.length) return unescapeXml(element[1]).trim()
      if (list === "seq") return items.map((item) => unescapeXml(item[2]).trim()).filter(Boolean).join("; ")
      const preferred = items.find((item) => /xml:lang\s*=\s*["']x-default["']/.test(item[1] ?? "")) ?? items[0]
      return unescapeXml(preferred[2]).trim()
    }
    const attribute = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(xml)
    if (attribute) return unescapeXml(attribute[1] ?? attribute[2]).trim()
  }
  return ""
}

/** The Edit Metadata fields found in an XMP packet (empty where it has none). */
export function readXmp(xml: string): PdfMetadata {
  const names = prefixes(xml)
  return {
    title: property(xml, names.dc, "title", "alt"),
    author: property(xml, names.dc, "creator", "seq"),
    subject: property(xml, names.dc, "description", "alt"),
    keywords: property(xml, names.pdf, "Keywords", "plain"),
    creator: property(xml, names.xmp, "CreatorTool", "plain"),
    producer: property(xml, names.pdf, "Producer", "plain"),
  }
}

/** A date as XMP writes it: ISO 8601 with the offset from UTC. */
export function xmpDate(date: Date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z")
}

/**
 * A fresh XMP packet holding the same values as the document information dictionary, as PDF/A asks.
 * Conformance claims (PDF/A, PDF/UA) and the document ID are carried over from the old packet, so an
 * archival or accessible file keeps saying what it is.
 */
export function buildXmp(metadata: PdfMetadata, dates: { created?: Date; modified: Date }, previous = "") {
  const names = prefixes(previous)
  const kept = (namespace: Namespace, local: string) => property(previous, names[namespace], local, "plain")
  const alt = (value: string) => `<rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(value)}</rdf:li></rdf:Alt>`
  const lines: string[] = ["<dc:format>application/pdf</dc:format>"]
  const add = (tag: string, value: string, wrap: (value: string) => string = escapeXml) => { if (value.trim()) lines.push(`<${tag}>${wrap(value.trim())}</${tag}>`) }
  add("dc:title", metadata.title, alt)
  add("dc:creator", metadata.author, (value) => `<rdf:Seq><rdf:li>${escapeXml(value)}</rdf:li></rdf:Seq>`)
  add("dc:description", metadata.subject, alt)
  add("pdf:Keywords", metadata.keywords)
  add("pdf:Producer", metadata.producer)
  add("xmp:CreatorTool", metadata.creator)
  if (dates.created) add("xmp:CreateDate", xmpDate(dates.created))
  add("xmp:ModifyDate", xmpDate(dates.modified))
  add("xmp:MetadataDate", xmpDate(dates.modified))
  add("xmpMM:DocumentID", kept("xmpMM", "DocumentID"))
  add("pdfaid:part", kept("pdfaid", "part"))
  add("pdfaid:conformance", kept("pdfaid", "conformance"))
  add("pdfuaid:part", kept("pdfuaid", "part"))
  const declarations = (Object.keys(NS) as Namespace[]).map((name) => `xmlns:${name}="${NS[name]}"`).join("\n    ")
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    ${declarations}>
   ${lines.join("\n   ")}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
${" ".repeat(100).concat("\n").repeat(20)}<?xpacket end="w"?>`
}
