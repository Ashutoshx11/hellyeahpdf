/**
 * The shape of everything HellYeah offers. Navigation, search, the command palette, the home page,
 * related tools, the sitemap and page metadata all read the registry, so a new tool is one entry.
 * Plain data only (no React), so it works on the server, in workers and in Node tests.
 */

export type StudioId = "pdf" | "image" | "video" | "audio" | "product" | "design" | "files" | "workflow"

/** "available" works today; "planned" is on the roadmap and never gets a page or a working button. */
export type Availability = "available" | "planned"

/**
 * What a tool takes and makes. Families ("image") match any of their formats; "any" matches every file;
 * "none" means the tool starts from a blank form (an invoice, a recording).
 */
export type FileFormat =
  | "none" | "any"
  | "pdf"
  | "image" | "jpg" | "png" | "webp" | "avif" | "gif" | "bmp" | "heic" | "tiff" | "svg"
  | "video" | "mp4" | "webm" | "mov"
  | "audio" | "mp3" | "wav" | "ogg" | "m4a"
  | "office" | "docx" | "xlsx" | "pptx" | "odt"
  | "text" | "txt" | "md" | "csv" | "tex"
  | "zip" | "json"

export type Engine =
  | "pdf-lib" | "pdfjs" | "pdfium" | "qpdf" | "tesseract" | "libreoffice" | "docx" | "busytex"
  | "canvas" | "webcodecs" | "ffmpeg" | "onnx" | "rnnoise" | "webrtc" | "browser"

/** Browser features a tool needs; the UI checks them and explains when one is missing. */
export type Capability = "web-workers" | "webassembly" | "shared-array-buffer" | "webrtc" | "camera" | "offscreen-canvas" | "webcodecs" | "webgpu"

/** Icon names from Phosphor (react-icons/pi). components/registry/registry-icon.tsx maps each to its component. */
export type IconName =
  | "PiArrowArcRight" | "PiArrowClockwise" | "PiArrowsDownUp" | "PiArrowsIn" | "PiArrowsInLineVertical" | "PiArrowsLeftRight" | "PiArrowsOutSimple"
  | "PiBookOpenText" | "PiBriefcase" | "PiCalculator" | "PiCamera" | "PiCards" | "PiCircleHalf" | "PiClipboardText" | "PiCopySimple" | "PiCrop"
  | "PiDrop" | "PiEraser" | "PiExport" | "PiFileDashed" | "PiFileDoc" | "PiFileMinus" | "PiFilePlus" | "PiFileText" | "PiFileTxt" | "PiFileZip" | "PiFiles"
  | "PiFlipHorizontal" | "PiFlowArrow" | "PiGitDiff" | "PiGridFour" | "PiHash" | "PiImage" | "PiImageSquare" | "PiImages" | "PiListNumbers" | "PiLock"
  | "PiLockOpen" | "PiPaintBucket" | "PiPencilLine" | "PiPencilSimpleLine" | "PiReceipt" | "PiRows" | "PiScan" | "PiScissors" | "PiShareNetwork"
  | "PiShieldCheck" | "PiSignature" | "PiSquareSplitHorizontal" | "PiSquaresFour" | "PiStack" | "PiStackPlus" | "PiStackSimple" | "PiStamp" | "PiSwap"
  | "PiTag" | "PiTextAa" | "PiTextT" | "PiUsersThree" | "PiWrench"
  // Studios and the tools they plan
  | "PiHouse" | "PiFilePdf" | "PiImageBroken" | "PiFilmSlate" | "PiWaveform" | "PiRocketLaunch" | "PiPaintBrush" | "PiSparkle" | "PiFolders" | "PiTreeStructure"
  | "PiArrowsOut" | "PiUserSquare" | "PiSelectionBackground" | "PiMagicWand" | "PiBezierCurve" | "PiResize" | "PiFileImage"
  | "PiVideoCamera" | "PiGif" | "PiMusicNotes" | "PiSubtitles" | "PiTimer" | "PiFilmStrip" | "PiMonitorPlay" | "PiCursorClick" | "PiDeviceMobile"
  | "PiBrowser" | "PiMicrophone" | "PiSpeakerHigh" | "PiTextAlignLeft" | "PiScissorsFill" | "PiCode" | "PiXLogo" | "PiLinkedinLogo" | "PiYoutubeLogo"
  | "PiGradient" | "PiShareFat" | "PiPath" | "PiSealCheck" | "PiLightning" | "PiArchive" | "PiFingerprint" | "PiArrowsClockwise" | "PiChalkboardSimple"
  | "PiSlidersHorizontal" | "PiSpeakerSlash" | "PiArrowCounterClockwise" | "PiRepeat" | "PiFileVideo"

export type Studio = {
  id: StudioId
  name: string
  /** The studio's landing page. */
  route: `/${string}`
  icon: IconName
  /** One line for cards and the rail tooltip. */
  tagline: string
  description: string
  /** Studios with no working tools yet still have a landing page that lists what's planned. */
  status: Availability
}

export type Category = {
  id: string
  studio: StudioId
  name: string
  /** A shorter label for navigation, when the name is long. */
  shortName?: string
  description: string
  icon: IconName
  /** Hub page listing the category's tools. Existing PDF hubs keep their URLs. */
  route?: `/tools/${string}`
}

export type Tool = {
  id: string
  studio: StudioId
  category: string
  name: string
  description: string
  icon: IconName
  /** Every available tool has its own indexable page; planned tools have none. */
  route?: `/tools/${string}`
  inputs: FileFormat[]
  outputs: FileFormat[]
  engine: Engine[]
  /** Where files are processed. "cloud" tools must ask before anything leaves the device. */
  execution: "local" | "cloud"
  requires: Capability[]
  /** Takes several files at once. */
  batch: boolean
  /** Has a step in the workflow builder. */
  workflow: boolean
  keywords: string[]
  shortcut?: string
  status: Availability
}
