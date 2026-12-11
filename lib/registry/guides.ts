/**
 * "How to" steps and common questions shown under the most-searched tools. Every line describes what the tool
 * really does today (its labels, defaults and limits), so update a guide when its tool changes.
 */
export type ToolGuide = {
  heading: string
  steps: string[]
  faq: { q: string; a: string }[]
}

const PRIVATE_IMAGES = "No. Every image is processed inside this browser tab, so nothing is uploaded and nothing is kept on a server. You don't need an account either."
const PRIVATE_VIDEO = "No. The video is processed in your browser, using its built-in video encoder where it can and ffmpeg (running locally as WebAssembly) where it can't. Nothing is uploaded."

const PRIVATE_PDF = "No. The PDF is read and changed inside this browser tab, so it never reaches a server. There's no account, no watermark and no daily limit."

export const toolGuides: Partial<Record<string, ToolGuide>> = {
  // PDF

  "merge-pdfs": {
    heading: "How to merge PDF files",
    steps: [
      "Drop two or more PDFs on the page, or choose them. Up to 30 files.",
      "Put them in order with the up and down buttons, and remove any you don't need. You can preview each one.",
      "Press Merge & download. The files are joined top to bottom into one PDF.",
    ],
    faq: [
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
      { q: "How many files can I combine?", a: "Up to 30 PDFs, 250 MB each and 500 MB in total." },
      { q: "Can I merge password-protected PDFs?", a: "Yes. You're asked for the password of any locked file, and it's used once and never saved." },
      { q: "Are bookmarks and forms kept?", a: "Not always. The pages are kept exactly, but forms, bookmarks and digital signatures may not carry over to the merged file." },
    ],
  },

  "compress-pdf": {
    heading: "How to compress a PDF",
    steps: [
      "Drop in a PDF of up to 250 MB.",
      "Choose a compression level: Lossless, Balanced (the default), Strong, or Target size in MB.",
      "Press Compress & download. You'll see how much smaller it got.",
    ],
    faq: [
      { q: "Which compression level should I use?", a: "Balanced suits most files. Strong makes scans and photo-heavy PDFs much smaller, but fine print in scans can blur. Lossless only tidies the file, so savings are usually small." },
      { q: "Will the text get blurry?", a: "No. Only photos and scanned pages are shrunk. Text, fonts and vector graphics are never touched." },
      { q: "Can I compress a PDF to a specific size?", a: "Yes. Pick Target size and type the size you need, such as 1 MB for a form upload. Photos are shrunk only as far as needed." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  "split-pdf": {
    heading: "How to split a PDF",
    steps: [
      "Drop in the PDF you want to split.",
      "Choose Every page to get one PDF per page, or Ranges to choose the parts yourself.",
      "For ranges, type them separated by commas, like 1-3, 5, 8-10. Each range becomes its own PDF.",
      "Press Split & download. Several parts download together as a ZIP.",
    ],
    faq: [
      { q: "How do I write page ranges?", a: "Separate ranges with commas: 1-3, 5, 8-10. 8- means from page 8 to the end, -3 means pages 1 to 3, and last is the final page." },
      { q: "How do I pull out just a few pages?", a: "Type one range, such as 4-6, to get a single PDF of just those pages. The Extract Pages tool does this too." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  "pdf-to-word": {
    heading: "How to convert a PDF to Word",
    steps: [
      "Drop in a PDF.",
      "Press Convert to Word. The .docx file downloads when it's ready.",
      "If it's a scanned PDF with no selectable text, choose a language and press Read with OCR to turn the scan into text first.",
    ],
    faq: [
      { q: "What comes across into Word?", a: "The text, with its paragraphs, headings and lists, and each PDF page starts a new page. The exact layout, tables, columns and pictures aren't reproduced, so it's best for documents you want to edit as text." },
      { q: "Does it work on scanned PDFs?", a: "Yes, with OCR. It reads English, or English and Hindi. The first time, the OCR engine downloads once (about 6 MB)." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  "latex-editor": {
    heading: "How to compile LaTeX to PDF",
    steps: [
      "Start from a template (resume, article or letter), paste your own LaTeX, or open a .tex file or a project ZIP (such as an Overleaf download).",
      "Add any pictures, .bib, .sty or chapter files your document uses, or make new ones with the + beside the file tabs.",
      "Press Compile, or Ctrl+Enter. The first time, the LaTeX engine downloads once (about 41 MB). After that the PDF updates as you type.",
      "Check the preview, then press Download PDF. ZIP keeps the whole project and Word (.docx) makes an editable copy.",
    ],
    faq: [
      { q: "Is my document uploaded?", a: "No. LaTeX runs inside this browser tab as WebAssembly, so your source, pictures and PDF never leave your device." },
      { q: "Which packages and engines work?", a: "pdfLaTeX and XeLaTeX (with fontspec and polyglossia), BibTeX, Biber and makeindex, and TeX Live's packages: the common ones load with the engine and the rest download the first time a document uses them. LuaLaTeX and shell escape (minted) aren't supported." },
      { q: "What happens when there's an error?", a: "Each error is listed with its file, line number and a hint, and the line is underlined in the editor. Press the line number to jump to it." },
      { q: "Can I jump between the PDF and the source?", a: "Yes. Double-click a place in the PDF to open its source line, or press Find in PDF to see where the line you're on ended up." },
    ],
  },

  "images-to-pdf": {
    heading: "How to convert images to PDF",
    steps: [
      "Add your images: JPG, PNG, WebP, GIF, BMP or AVIF, up to 100 at once.",
      "Put them in order. Each image becomes one page.",
      "Choose the page size (A4, Letter, or the size of each image) and the margin.",
      "Press Create PDF.",
    ],
    faq: [
      { q: "Does it lower the image quality?", a: "No. JPG and PNG are placed into the PDF as they are, with no re-compression, and other formats are converted losslessly. Phone photos keep the right way up." },
      { q: "Can I convert HEIC photos from an iPhone?", a: "Not yet. Export them as JPG first, or turn on Most Compatible in the iPhone's camera settings." },
      { q: "Are my images uploaded?", a: PRIVATE_IMAGES },
    ],
  },

  "pdf-to-images": {
    heading: "How to convert a PDF to images",
    steps: [
      "Drop in a PDF.",
      "Choose PNG or JPG, and a resolution: 72, 150 or 300 DPI.",
      "Keep all pages, or type the ones you want, such as 1-3, 5.",
      "Press Convert & download. One page downloads as an image, and several come as a ZIP.",
    ],
    faq: [
      { q: "PNG or JPG?", a: "PNG keeps text and lines perfectly sharp. JPG makes smaller files for pages that are mostly photos." },
      { q: "What resolution should I use?", a: "150 DPI suits screens and sharing, 300 DPI suits printing, and 72 DPI gives small previews." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  "rotate-pdf": {
    heading: "How to rotate a PDF",
    steps: [
      "Drop in a PDF.",
      "Choose how far to turn it clockwise: 90°, 180° or 270°.",
      "Press Rotate & download, and preview the result if you like.",
    ],
    faq: [
      { q: "Can I rotate just one page?", a: "This tool turns every page by the same amount. To straighten a crooked scan by a few degrees, use Rotate by Any Angle." },
      { q: "Is the rotation saved permanently?", a: "Yes. It's written into the PDF, so it opens the right way up everywhere." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  "protect-pdf": {
    heading: "How to password-protect a PDF",
    steps: [
      "Drop in a PDF.",
      "Type the password needed to open it, twice.",
      "To stop printing, copying or editing, untick those and set a separate owner password.",
      "Press Protect & download.",
    ],
    faq: [
      { q: "How strong is the encryption?", a: "AES-256, the strongest PDF encryption. The file is checked after it's made, to be sure it needs the password." },
      { q: "What if I forget the password?", a: "The file can't be opened without it, and nobody can recover it for you, so keep the password somewhere safe." },
      { q: "Is my password sent anywhere?", a: "No. The PDF is encrypted in your browser, and the password never leaves this tab." },
    ],
  },

  "unlock-pdf": {
    heading: "How to remove a password from a PDF",
    steps: [
      "Drop in one or more locked PDFs.",
      "Files that only block printing or editing are unlocked straight away. For the rest, type the password when asked.",
      "Download each unlocked PDF, or all of them as a ZIP.",
    ],
    faq: [
      { q: "Can it unlock a PDF without the password?", a: "Only when the PDF opens without one and just blocks printing, copying or editing. If a password is needed to open it, you have to know it. Only unlock files you have the right to open." },
      { q: "Is my password saved?", a: "No. It's used once, in this tab, and never saved or sent anywhere." },
      { q: "Can I unlock several PDFs at once?", a: "Yes, up to 30. Each one shows whether it was unlocked, wasn't locked, or was skipped." },
    ],
  },

  "sign-pdf": {
    heading: "How to sign a PDF",
    steps: [
      "Drop in the PDF you need to sign.",
      "Create your signature: type your name, draw it, or upload a photo of it.",
      "Click the page to place it, then drag it into position and resize it from a corner. Copy it to every page if you need to.",
      "Press Sign & download.",
    ],
    faq: [
      { q: "Is this a legally valid signature?", a: "It's an electronic signature, which many everyday documents accept. It isn't a certificate-based digital signature, which some official forms require." },
      { q: "Can I use a photo of my signature?", a: "Yes. Upload a PNG, JPG or WebP and tick Remove the white paper behind it, so only the ink is kept." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  "office-to-pdf": {
    heading: "How to convert Word, Excel or PowerPoint to PDF",
    steps: [
      "Add documents: Word, Excel, PowerPoint, OpenDocument, RTF, CSV, text or HTML. Up to 20 at once.",
      "Press Convert to PDF. The first time, the converter downloads once (about 77 MB) and is kept for next time.",
      "Download each PDF, or all of them as a ZIP.",
    ],
    faq: [
      { q: "How does it convert without uploading?", a: "It runs LibreOffice, the open-source office suite, inside your browser as WebAssembly. Your documents never leave your device." },
      { q: "Will it look exactly like it does in Word?", a: "Very close. Layout can differ slightly from Microsoft Office, mostly when a document uses fonts that aren't available." },
      { q: "Which files can I convert?", a: "DOC, DOCX, ODT, RTF, TXT, HTML, XLS, XLSX, ODS, CSV, PPT, PPTX, ODP and ODG, up to 100 MB each." },
    ],
  },

  "ocr-pdf": {
    heading: "How to make a scanned PDF searchable",
    steps: [
      "Drop in a scanned PDF.",
      "Choose the language (English, or English and Hindi) and the detail level. Pick Small print for tiny text.",
      "Press Make searchable. Each page takes a few seconds.",
      "Download the searchable PDF, and the text on its own as a .txt file if you want it.",
    ],
    faq: [
      { q: "Does OCR change how my PDF looks?", a: "No. The pages look exactly the same, and the recognised text is laid invisibly on top so you can search, select and copy it." },
      { q: "Which languages does it read?", a: "English, and English with Hindi. The first time, the OCR engine downloads once (about 6 MB)." },
      { q: "Are my PDFs uploaded?", a: PRIVATE_PDF },
    ],
  },

  // Media

  "compress-image": {
    heading: "How to compress images",
    steps: [
      "Drop your images on the page, or choose them. JPG, PNG, WebP, AVIF, GIF and BMP all work, as many as you like.",
      "Set the quality. 80% is the default and looks the same as the original to most people.",
      "Keep the same format, or save as WebP for much smaller files.",
      "Compress, then download each image or all of them as one ZIP.",
    ],
    faq: [
      { q: "Are my images uploaded?", a: PRIVATE_IMAGES },
      { q: "Why didn't my PNG get smaller?", a: "PNG is lossless, so the quality setting doesn't change it. Save it as WebP instead for a much smaller file. If compressing would make any image bigger, the original is kept." },
      { q: "Is there a size or count limit?", a: "There's no limit on the number of files. Each image can be up to 32,767 pixels on a side." },
    ],
  },

  "resize-image": {
    heading: "How to resize images",
    steps: [
      "Add one image or a whole batch.",
      "Choose how to resize: by percentage, to an exact width and height, or by the longest side (1080, 1920, 2560 or 3840 px).",
      "For a width and height, pick Fit inside, Fill & crop, or Exact.",
      "Pick a format (JPG, PNG, WebP or AVIF) and a quality, resize, and download them one by one or as a ZIP.",
    ],
    faq: [
      { q: "Will it make small images bigger?", a: "Only if you turn on Allow enlarging. Otherwise images that are already smaller than the size you set keep their size." },
      { q: "Can I resize many images at once?", a: "Yes. Every image gets the same settings, and you can download them all together as a ZIP." },
      { q: "Does it keep GIF animation?", a: "No. A GIF is saved as a still PNG of its first frame." },
    ],
  },

  "convert-image": {
    heading: "How to convert images",
    steps: [
      "Drop in your images. JPG, PNG, WebP, AVIF, GIF and BMP are accepted, and HEIC works in browsers that can open it, such as Safari.",
      "Choose the format to convert to: JPG, PNG, WebP or AVIF.",
      "Set the quality (90% by default). For JPG, also pick the colour that fills transparent areas.",
      "Convert and download, one by one or all in a ZIP.",
    ],
    faq: [
      { q: "How do I convert PNG to JPG, or WebP to PNG?", a: "Add the images, pick the format you want under Format, and convert. Any of the input formats can become any of the four output formats." },
      { q: "What happens to transparency when I save as JPG?", a: "JPG can't be transparent, so transparent areas are filled with the background colour you choose. It's white by default." },
      { q: "Why can't I pick AVIF?", a: "Some browsers can open AVIF but can't save it. If yours can't, the page tells you, and WebP is a good alternative." },
    ],
  },

  "rotate-image": {
    heading: "How to rotate and flip images",
    steps: [
      "Add one image or a whole batch. JPG, PNG, WebP, AVIF, GIF and BMP all work.",
      "Press Left or Right to turn them a quarter at a time, and Flip to mirror them. The preview shows the result.",
      "Keep the same format, or save as JPG, PNG, WebP or AVIF.",
      "Rotate, then download each image or all of them as one ZIP.",
    ],
    faq: [
      { q: "Are my images uploaded?", a: PRIVATE_IMAGES },
      { q: "Why does my sideways phone photo look fine here?", a: "Phones often save photos sideways with a note saying which way is up. The tool reads that note, so the saved image is upright everywhere, even with no turn chosen." },
      { q: "Does rotating lower the quality?", a: "PNG stays lossless. JPG, WebP and AVIF are saved again at the quality you set; 92% looks the same as the original to most people." },
    ],
  },

  "watermark-image": {
    heading: "How to watermark images",
    steps: [
      "Add the photos you want to protect, as many as you like.",
      "Type your text, or choose a logo (a PNG with a transparent background looks best).",
      "Set the size, opacity and angle, and pick a corner, the centre, or Repeat across the image.",
      "Check the preview, watermark them all, and download each image or a ZIP.",
    ],
    faq: [
      { q: "Are my images or logo uploaded?", a: PRIVATE_IMAGES },
      { q: "Will the watermark be the same size on every photo?", a: "It's sized as a share of each photo, so it looks the same on a small and a large picture." },
      { q: "Can someone remove the watermark?", a: "A watermark repeated across the image, at an angle, is much harder to crop or paint out than one in a corner." },
    ],
  },

  "photo-filters": {
    heading: "How to add filters to photos",
    steps: [
      "Add one photo or a whole batch.",
      "Pick a look such as Vivid, Warm, Black & white or Sepia.",
      "Fine-tune brightness, contrast, saturation and warmth while you watch the preview.",
      "Apply the filter to every photo, then download them one by one or as a ZIP.",
    ],
    faq: [
      { q: "Are my photos uploaded?", a: PRIVATE_IMAGES },
      { q: "Does it work on many photos at once?", a: "Yes. Every photo gets the same settings, so a whole set keeps one look." },
      { q: "Is the original changed?", a: "No. You download a new copy; the photo on your device stays as it was." },
    ],
  },

  "remove-background": {
    heading: "How to remove a background from a photo",
    steps: [
      "The first time, download the AI model (about 88 MB). It's kept in your browser, so it works offline after that.",
      "Add your photos. It works best on a clear subject such as a person, a product or an animal.",
      "Choose a transparent background, or fill it with white or any colour. For hair and fur, a soft edge of 2–4 helps.",
      "Remove the background, compare before and after, and download a PNG, WebP or JPG.",
    ],
    faq: [
      { q: "Is it really free, with no credits?", a: "Yes. The AI model runs on your own device, so there's nothing to pay for per image and no watermark. Each photo is cut out at its full size." },
      { q: "Do I need a graphics card?", a: "No. It uses WebGPU when your browser has it and falls back to your processor, which is slower but works everywhere." },
      { q: "Are my photos uploaded?", a: "No. Only the model is downloaded, once. Your photos never leave the browser." },
      { q: "Is there a size limit?", a: "Photos up to 40 megapixels. Resize bigger ones first." },
    ],
  },

  "passport-photo": {
    heading: "How to make a passport photo",
    steps: [
      "Add a clear, front-facing photo taken in good light.",
      "Pick the size: India (the default), United States, UK / EU / Schengen, Canada, China, Japan, or a custom size.",
      "Drag and zoom until the head fits the guide, then set the background colour and the brightness and contrast if needed.",
      "Make the photo, then download it on its own or as a 4 × 6 in or A4 print sheet (JPG or PDF).",
    ],
    faq: [
      { q: "What size is a passport photo?", a: "It depends on the country: 35 × 45 mm for India, the UK, the EU and Japan, 2 × 2 in for the United States, 50 × 70 mm for Canada and 33 × 48 mm for China. Rules change, so check your passport office's current ones before you print." },
      { q: "How do I print it at the right size?", a: "Print the sheet at 100% (actual size), not 'fit to page'. Photos are made at 300 dpi." },
      { q: "Does it change the background behind me?", a: "No. The background colour only fills the empty space around the photo, so take the photo against a plain, light wall." },
    ],
  },

  "compress-video": {
    heading: "How to compress a video",
    steps: [
      "Drop in one or more videos: MP4, MOV, WebM, MKV, AVI and more.",
      "Aim for quality (Smaller, Balanced or High quality), or for a file size in MB.",
      "Optionally lower the resolution to 1080p, 720p or 480p, or remove the audio.",
      "Compress, then download each video or all of them as a ZIP. Videos are saved as MP4, and WebM stays WebM.",
    ],
    faq: [
      { q: "Are my videos uploaded?", a: PRIVATE_VIDEO },
      { q: "How big a video can I compress?", a: "Up to 2 GB when your browser can encode video itself, which most up-to-date browsers can, and up to 1 GB otherwise." },
      { q: "How do I get a video under a size limit?", a: "Choose File size and type the size you need, for example 10 MB for a chat app. Very small targets will look blocky." },
    ],
  },

  "video-to-gif": {
    heading: "How to turn a video into a GIF",
    steps: [
      "Add a video.",
      "Set where the GIF starts and ends, by typing seconds or using the player position. It takes the first 5 seconds by default.",
      "Choose a width (320–800 px) and a frame rate. 10–15 frames a second looks smooth and keeps the file small.",
      "Make the GIF and download it. It loops forever unless you turn that off.",
    ],
    faq: [
      { q: "How long can the GIF be?", a: "Up to 600 frames, which is 50 seconds at 12 frames a second. For a longer clip, lower the frame rate." },
      { q: "Why is my GIF so big?", a: "GIFs store every frame as a picture. A smaller width, a lower frame rate or a shorter clip all shrink it, and the page shows an estimate before you start." },
      { q: "Are my videos uploaded?", a: PRIVATE_VIDEO },
    ],
  },

  "mute-video": {
    heading: "How to remove sound from a video",
    steps: [
      "Add one video or several. MP4, MOV, WebM, MKV and AVI all work.",
      "Press Mute. The picture is copied as it is, so it takes seconds and loses nothing.",
      "Download each silent video, or all of them as one ZIP.",
    ],
    faq: [
      { q: "Are my videos uploaded?", a: PRIVATE_VIDEO },
      { q: "Does muting lower the video quality?", a: "No. H.264 and VP9 video is copied without re-encoding, so the picture is exactly the same. Only the sound track is left out." },
      { q: "Can I remove the sound from just one part?", a: "Not here: the whole sound track goes. To keep sound in some parts, use the Video Editor." },
    ],
  },

  "reverse-video": {
    heading: "How to reverse a video",
    steps: [
      "Add the video you want to play backwards.",
      "Choose whether the sound plays backwards too or is muted, and MP4 or WebM.",
      "Press Reverse. The clip is prepared first, then read from its last frame to its first.",
      "Watch the result on the page and download it.",
    ],
    faq: [
      { q: "Are my videos uploaded?", a: PRIVATE_VIDEO },
      { q: "How long can the video be?", a: "A few minutes at 1080p, and less at 4K. The page tells you if a clip is too long; trim it first with Trim & Crop." },
      { q: "Can I make a boomerang?", a: "Reverse the clip, then join the original and the reversed copy with Merge Videos." },
    ],
  },

  "loop-video": {
    heading: "How to loop a video",
    steps: [
      "Add one or more short clips.",
      "Choose how many times each plays in a row: 2, 3, 5, 10, or any number up to 20.",
      "Press Loop and download the longer video, or a ZIP of them all.",
    ],
    faq: [
      { q: "Are my videos uploaded?", a: PRIVATE_VIDEO },
      { q: "Is there a gap or jump between repeats?", a: "No. The copies are joined frame to frame, and the sound runs straight on." },
      { q: "How long can the result be?", a: "Up to an hour. For longer loops, set your player to repeat instead." },
    ],
  },

  "gif-to-video": {
    heading: "How to convert a GIF to MP4",
    steps: [
      "Add one GIF or many.",
      "Choose MP4 (plays everywhere) or WebM, and how many times the GIF plays in the video.",
      "Press Convert. GIFs are read with the compatibility engine, which downloads once.",
      "Download each video, or all of them as one ZIP.",
    ],
    faq: [
      { q: "Are my GIFs uploaded?", a: PRIVATE_VIDEO },
      { q: "Why turn a GIF into a video?", a: "The video is usually many times smaller and sharper, and many sites and apps take videos where they don't take GIFs." },
      { q: "What happens to transparent parts?", a: "MP4 has no transparency, so they become black." },
    ],
  },

  "extract-audio": {
    heading: "How to extract audio from a video",
    steps: [
      "Add one or more videos.",
      "Choose the format: M4A (AAC), WebM (Opus), WAV or MP3, and a bitrate of 128, 192 or 320 kb/s.",
      "To keep only part of the sound, set a start and end.",
      "Extract, listen to the preview, and download.",
    ],
    faq: [
      { q: "How do I convert a video to MP3?", a: "Pick MP3 under Save as. Browsers can't make MP3 themselves, so the first time ffmpeg downloads once (about 10 MB) and runs on your device." },
      { q: "Does it lose quality?", a: "If the video's sound is already AAC or Opus and you pick M4A or WebM, it's copied as it is, with no quality lost. WAV is uncompressed, about 10 MB a minute." },
      { q: "Are my videos uploaded?", a: PRIVATE_VIDEO },
    ],
  },
}
