# Documentation map

Start with the question you have. These guides serve different purposes; you do not need to read all of them before contributing.

| Your question | Read this |
| --- | --- |
| How do I install and run the app? | [Project README](../README.md#get-started) |
| Where does my change belong? | [Project structure](project-structure.md) |
| How do I make a focused contribution? | [Contributing](../CONTRIBUTING.md) |
| How does the app work, in plain language? | [Understanding Hell Yeah PDF, together](understanding-hell-yeah-pdf.md) |
| What is implemented in the first worker-backed tool, and how do I test it? | [Merge worker milestone](merge-worker-milestone.md) |
| How do actual PDF previews, thumbnails and renderer cleanup work? | [PDF preview milestone](pdf-preview-milestone.md) |
| How does the PDF editor work, and how is redaction made safe? | [Edit & Annotate](edit-pdf-milestone.md) |
| How do Office to PDF, PDF to Word, image export, Recent files and the content pages work? | [Conversions and workspace](conversions-and-workspace.md) |
| How do watermarks, page numbers, Bates, flatten, repair and PDF to Text work? | [Stamping, page edits and clean-up](page-stamping-and-cleanup.md) |
| How does OCR make scanned PDFs searchable? | [OCR](ocr.md) |
| How does the layer-based Image Editor work, and what is in a `.hyimage` project file? | [Image Editor](image-editor.md) |
| How does the multitrack Video Editor work, and what is in a `.hyvideo` project file? | [Video Editor](video-editor.md) |
| How do Speech to Text, Automatic Subtitles and Noise Reduction work, and what do they download? | [Speech tools](speech.md) |
| How does the multitrack Podcast Editor mix, measure loudness and make audiograms, and what is in a `.hypodcast` file? | [Podcast Editor](podcast-editor.md) |
| How does compressing to a size target work, and why does it stop where it does? | [Compression to a size target](compression.md) |
| How did Rotate move onto the worker, and what does it preserve? | [Rotate milestone](rotate-worker-milestone.md) |
| Where are we heading architecturally? | [Target architecture blueprint](hell-yeah-pdf-target-architecture.md) |
| What can we learn from BentoPDF? | [BentoPDF source study](bentopdf-learning-guide.md) |

## Current code versus plans

[Project structure](project-structure.md) describes the folders that exist now. The [merge](merge-worker-milestone.md), [preview](pdf-preview-milestone.md) and [rotate](rotate-worker-milestone.md) guides describe implemented runtime slices and their limits.

The longer learning guides include dated source snapshots and proposed architecture. Historical behavior descriptions refer to each guide's stated baseline. The PDF.js preview now exists for Merge; a proposed general scheduler, operation registry or persistent project store is not implemented just because it appears in a diagram.

## Diagrams

- [Current architecture](images/current-architecture.svg): what the application does today.
- [Target architecture](images/target-architecture.svg): the broader, partly implemented direction.

Both are editable SVGs. Keep their accessible descriptions and implementation-status labels accurate when updating them.

## Keeping documentation useful

- Update the guide closest to the behavior you change.
- Update the structure guide and source links when moving a file.
- Mark plans as plans and verification as verification; do not turn intended features into capability claims.
- Record test commands and known limitations alongside a new implementation.
- Keep these document URLs stable unless there is a clear reason to move them.
