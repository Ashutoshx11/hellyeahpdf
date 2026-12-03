import type { Category, Studio } from "./types.ts"

export const studios: Studio[] = [
  { id: "pdf", name: "PDF Studio", route: "/pdf", icon: "PiFilePdf", status: "available", tagline: "Merge, split, edit, sign, convert and secure PDFs.",
    description: "Every PDF tool in one place: organise pages, edit and annotate, convert to and from PDF, and protect documents, all on this device." },
  { id: "image", name: "Image Studio", route: "/image", icon: "PiImageBroken", status: "available", tagline: "Compress, convert, resize and edit images.",
    description: "Image tools that run in your browser: compression, format conversion, resizing, cropping and cleanup." },
  { id: "video", name: "Video Studio", route: "/video", icon: "PiFilmSlate", status: "available", tagline: "Trim, convert, compress and caption video.",
    description: "Video tools for everyday edits: compress and convert, trim and merge, captions, GIFs and social formats." },
  { id: "audio", name: "Audio Studio", route: "/audio", icon: "PiWaveform", status: "available", tagline: "Clean up, convert and transcribe audio.",
    description: "Audio tools for podcasts and voice: compress and convert, trim and merge, noise reduction and transcripts." },
  { id: "product", name: "Product Studio", route: "/product", icon: "PiRocketLaunch", status: "available", tagline: "Screen recordings, demos and mockups.",
    description: "Make product demos: record your screen and polish it with backgrounds, zooms, a webcam bubble and captions, and put screenshots in device mockups. Launch videos are coming." },
  { id: "design", name: "Design Studio", route: "/design", icon: "PiPaintBrush", status: "planned", tagline: "Social graphics, thumbnails and beautiful screenshots.",
    description: "Quick, good-looking graphics: screenshot and code images, social posts, thumbnails, banners and Open Graph images." },
  { id: "motion", name: "Motion Studio", route: "/motion", icon: "PiSparkle", status: "planned", tagline: "Keyframe animation, animated type and logos.",
    description: "Animate text, logos and SVGs with keyframes, and reuse motion templates." },
  { id: "files", name: "File Utilities", route: "/files", icon: "PiFolders", status: "available", tagline: "Send, package and inspect any file.",
    description: "Tools for any kind of file, such as sending files straight to another device." },
  { id: "workflow", name: "Workflow Studio", route: "/workflow", icon: "PiTreeStructure", status: "available", tagline: "Chain tools together and run them in batches.",
    description: "Connect tools into reusable workflows and run them on many files at once." },
]

/**
 * Categories group a studio's tools. PDF Studio's keep their original hub pages and URLs; a category only
 * gets a hub page once it has tools that work.
 */
export const categories: Category[] = [
  { id: "scan-workflow", studio: "pdf", name: "Scan & Workflow", description: "Capture paper documents and make scans searchable with OCR.", icon: "PiScan", route: "/tools/scan-workflow" },
  { id: "page-management", studio: "pdf", name: "Page Management", description: "Merge, split, reorder, rotate, and organize pages with precision.", icon: "PiFiles", route: "/tools/page-management" },
  { id: "edit-annotate", studio: "pdf", name: "Edit & Annotate", description: "Edit PDF content, add notes, highlight text, and collect feedback.", icon: "PiPencilLine", route: "/tools/edit-annotate" },
  { id: "create-convert-pdf", studio: "pdf", name: "Create & Convert to PDF", shortName: "Create & Convert → PDF", description: "Build PDFs from documents, images, spreadsheets, and presentations.", icon: "PiFilePlus", route: "/tools/create-convert-pdf" },
  { id: "convert-other", studio: "pdf", name: "Convert to Other Formats", shortName: "Convert → Other", description: "Export PDF content into editable, shareable file formats.", icon: "PiArrowsLeftRight", route: "/tools/convert-other" },
  { id: "security-privacy", studio: "pdf", name: "Security & Privacy", description: "Protect, redact, sign, and securely share sensitive documents.", icon: "PiShieldCheck", route: "/tools/security-privacy" },
  { id: "business", studio: "pdf", name: "Business", description: "Prepare professional documents and streamline team approvals.", icon: "PiBriefcase", route: "/tools/business" },

  { id: "image-optimize", studio: "image", name: "Optimize & Convert", description: "Make images smaller, change their format, size or shape.", icon: "PiResize" },
  { id: "image-edit", studio: "image", name: "Edit & Enhance", description: "Remove backgrounds and objects, upscale, and edit in layers.", icon: "PiMagicWand" },
  { id: "image-create", studio: "image", name: "Create", description: "Passport photos, collages and vector tracing.", icon: "PiSquaresFour" },

  { id: "video-convert", studio: "video", name: "Convert & Compress", description: "Smaller files and the formats you need.", icon: "PiFilmStrip" },
  { id: "video-edit", studio: "video", name: "Edit", description: "Trim, crop, merge, retime and caption.", icon: "PiScissorsFill" },
  { id: "video-timeline", studio: "video", name: "Timeline Editor", description: "Multitrack editing with transitions and keyframes.", icon: "PiMonitorPlay" },

  { id: "audio-convert", studio: "audio", name: "Convert & Edit", description: "Compress, convert, trim and merge audio.", icon: "PiMusicNotes" },
  { id: "audio-enhance", studio: "audio", name: "Enhance & Transcribe", description: "Cleaner voice, less noise, and text from speech.", icon: "PiMicrophone" },

  { id: "product-video", studio: "product", name: "Launch Videos", description: "Cinematic launches, trailers and feature announcements.", icon: "PiRocketLaunch" },
  { id: "product-capture", studio: "product", name: "Capture & Mockups", description: "Screen recordings with zooms, webcam and captions, and device frames.", icon: "PiVideoCamera" },

  { id: "design-social", studio: "design", name: "Social Graphics", description: "Posts, carousels, thumbnails and banners.", icon: "PiShareFat" },
  { id: "design-screenshots", studio: "design", name: "Screenshots & Code", description: "Beautified screenshots and code images.", icon: "PiCode" },
  { id: "design-vector", studio: "design", name: "Vector & Colour", description: "SVG editing, gradients and Open Graph images.", icon: "PiBezierCurve" },

  { id: "motion-animate", studio: "motion", name: "Animate", description: "Keyframes, animated text, logos and SVGs.", icon: "PiSparkle" },
  { id: "motion-templates", studio: "motion", name: "Templates & Lottie", description: "Lottie editing, backgrounds and reusable motion.", icon: "PiPath" },

  { id: "workflow-build", studio: "workflow", name: "Build & Run", description: "Chain tools into workflows and run them on many files.", icon: "PiTreeStructure" },

  { id: "collaborate-share", studio: "files", name: "Collaborate & Share", description: "Send documents to other people and devices, privately.", icon: "PiUsersThree", route: "/tools/collaborate-share" },
]
