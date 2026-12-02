import type { Engine, FileFormat, IconName, StudioId, Tool } from "./types.ts"

/** On the roadmap: shown on studio pages as planned, with no page or button until they work. */
function planned(studio: StudioId, category: string, id: string, name: string, description: string, icon: IconName, inputs: FileFormat[], outputs: FileFormat[], engine: Engine[], keywords: string[]): Tool {
  return { id, studio, category, name, description, icon, inputs, outputs, engine, execution: "local", requires: [], batch: false, workflow: false, keywords, status: "planned" }
}

const IMG: FileFormat[] = ["image"]
const VID: FileFormat[] = ["video"]
const AUD: FileFormat[] = ["audio"]

export const plannedTools: Tool[] = [
  planned("image", "image-optimize", "compress-image", "Compress Images", "Make photos smaller with little visible change.", "PiArrowsIn", IMG, IMG, ["canvas"], ["reduce size", "jpg", "png", "webp"]),
  planned("image", "image-optimize", "convert-image", "Convert Images", "Change images between JPG, PNG, WebP and AVIF.", "PiArrowsClockwise", IMG, IMG, ["canvas"], ["jpg to png", "png to jpg", "webp", "avif", "heic"]),
  planned("image", "image-optimize", "resize-image", "Resize Images", "Resize many images at once to exact sizes.", "PiResize", IMG, IMG, ["canvas"], ["scale", "dimensions", "batch resize"]),
  planned("image", "image-optimize", "crop-image", "Crop Images", "Cut images to a shape or aspect ratio.", "PiCrop", IMG, IMG, ["canvas"], ["trim", "aspect ratio"]),
  planned("image", "image-optimize", "remove-image-metadata", "Remove Image Metadata", "Strip location, camera and other hidden details from photos.", "PiFingerprint", IMG, IMG, ["canvas"], ["exif", "gps", "privacy"]),
  planned("image", "image-edit", "remove-background", "Remove Background", "Cut out the subject of a photo.", "PiSelectionBackground", IMG, ["png"], ["onnx"], ["transparent", "cutout"]),
  planned("image", "image-edit", "upscale-image", "Upscale Image", "Enlarge images while keeping them sharp.", "PiArrowsOut", IMG, IMG, ["onnx"], ["enlarge", "super resolution"]),
  planned("image", "image-edit", "remove-object", "Remove Objects", "Erase unwanted things from a photo.", "PiEraser", IMG, IMG, ["onnx"], ["inpaint", "erase"]),
  planned("image", "image-edit", "image-editor", "Image Editor", "Edit images in layers.", "PiPaintBrush", IMG, IMG, ["canvas"], ["layers", "photo editor"]),
  planned("image", "image-create", "passport-photo", "Passport Photo", "Make passport and ID photos to official sizes.", "PiUserSquare", IMG, ["jpg", "pdf"], ["canvas"], ["id photo", "visa photo"]),
  planned("image", "image-create", "collage", "Collage Maker", "Arrange photos into a collage.", "PiSquaresFour", IMG, IMG, ["canvas"], ["grid", "photo layout"]),
  planned("image", "image-create", "image-to-svg", "Image to SVG", "Trace images into scalable vectors.", "PiBezierCurve", IMG, ["svg"], ["canvas"], ["vectorize", "trace"]),

  planned("video", "video-convert", "compress-video", "Compress Video", "Make videos smaller to share.", "PiArrowsIn", VID, VID, ["webcodecs", "ffmpeg"], ["reduce size", "mp4"]),
  planned("video", "video-convert", "convert-video", "Convert Video", "Change videos between MP4, WebM and MOV.", "PiArrowsClockwise", VID, VID, ["ffmpeg"], ["mp4", "webm", "mov"]),
  planned("video", "video-convert", "video-to-gif", "Video to GIF", "Turn a clip into a GIF.", "PiGif", VID, ["gif"], ["ffmpeg"], ["gif maker"]),
  planned("video", "video-convert", "extract-audio", "Extract Audio", "Save the soundtrack of a video.", "PiMusicNotes", VID, AUD, ["ffmpeg"], ["mp3 from video"]),
  planned("video", "video-convert", "extract-frames", "Extract Frames", "Save frames from a video as images.", "PiFilmStrip", VID, IMG, ["webcodecs"], ["screenshots", "stills"]),
  planned("video", "video-edit", "trim-video", "Trim & Crop Video", "Cut clips to length and frame.", "PiScissors", VID, VID, ["ffmpeg"], ["cut", "crop"]),
  planned("video", "video-edit", "merge-videos", "Merge Videos", "Join clips into one video.", "PiCopySimple", VID, VID, ["ffmpeg"], ["combine", "join"]),
  planned("video", "video-edit", "video-speed", "Change Speed", "Speed up or slow down a video.", "PiTimer", VID, VID, ["ffmpeg"], ["slow motion", "timelapse"]),
  planned("video", "video-edit", "auto-subtitles", "Automatic Subtitles", "Caption videos from their speech.", "PiSubtitles", VID, VID, ["onnx"], ["captions", "srt"]),
  planned("video", "video-edit", "social-resize-video", "Social Formats", "Reframe videos for Reels, Shorts and posts.", "PiDeviceMobile", VID, VID, ["ffmpeg"], ["9:16", "aspect ratio", "reels"]),
  planned("video", "video-timeline", "video-editor", "Video Editor", "Multitrack timeline with transitions and keyframes.", "PiMonitorPlay", VID, VID, ["webcodecs"], ["timeline", "editor"]),

  planned("audio", "audio-convert", "compress-audio", "Compress & Convert Audio", "Smaller audio files in MP3, WAV, OGG or M4A.", "PiArrowsClockwise", AUD, AUD, ["ffmpeg"], ["mp3", "wav", "convert"]),
  planned("audio", "audio-convert", "trim-audio", "Trim & Merge Audio", "Cut and join audio clips.", "PiScissors", AUD, AUD, ["ffmpeg"], ["cut", "join"]),
  planned("audio", "audio-convert", "remove-silence", "Remove Silence", "Cut the pauses out of recordings.", "PiWaveform", AUD, AUD, ["webcodecs"], ["pauses", "gaps"]),
  planned("audio", "audio-enhance", "noise-reduction", "Noise Reduction", "Clean background noise from voice.", "PiSpeakerHigh", AUD, AUD, ["onnx"], ["denoise", "clean audio"]),
  planned("audio", "audio-enhance", "speech-to-text", "Speech to Text", "Transcribe recordings into text.", "PiTextAlignLeft", AUD, ["txt"], ["onnx"], ["transcribe", "transcript"]),
  planned("audio", "audio-enhance", "podcast-editor", "Podcast Editor", "Edit episodes and make audiograms.", "PiMicrophone", AUD, ["audio", "video"], ["webcodecs"], ["audiogram", "episode"]),

  planned("product", "product-video", "launch-video", "Launch Video", "Cinematic product launch videos and trailers from templates.", "PiRocketLaunch", ["image", "video"], VID, ["webcodecs"], ["trailer", "announcement"]),
  planned("product", "product-video", "animated-typography", "Animated Typography", "Feature announcements in moving type.", "PiTextAa", ["none"], VID, ["webcodecs"], ["kinetic type"]),
  planned("product", "product-capture", "screen-recorder", "Screen Recorder", "Record your screen with automatic zoom and smooth cursor.", "PiCursorClick", ["none"], VID, ["webcodecs"], ["screen capture", "walkthrough", "demo"]),
  planned("product", "product-capture", "device-mockups", "Device Mockups", "Put screenshots and videos in browser, desktop and phone frames.", "PiBrowser", ["image", "video"], ["image", "video"], ["canvas"], ["mockup", "frame"]),
  planned("product", "product-capture", "gif-demo", "GIF Demo", "Short looping product demos.", "PiGif", VID, ["gif"], ["webcodecs"], ["gif"]),

  planned("design", "design-screenshots", "screenshot-beautifier", "Screenshot Beautifier", "Backgrounds, shadows and padding for screenshots.", "PiImageSquare", IMG, IMG, ["canvas"], ["pretty screenshot"]),
  planned("design", "design-screenshots", "code-screenshot", "Code Screenshot", "Turn code into a clean image.", "PiCode", ["text"], IMG, ["canvas"], ["code image", "snippet"]),
  planned("design", "design-social", "post-card", "X Post Card", "Turn a post into a shareable image.", "PiXLogo", ["none"], IMG, ["canvas"], ["tweet image"]),
  planned("design", "design-social", "linkedin-carousel", "LinkedIn Carousel", "Multi-slide carousels as PDF.", "PiLinkedinLogo", ["none"], ["pdf"], ["canvas", "pdf-lib"], ["carousel", "slides"]),
  planned("design", "design-social", "youtube-thumbnail", "YouTube Thumbnail", "Thumbnails at the right size.", "PiYoutubeLogo", IMG, IMG, ["canvas"], ["thumbnail"]),
  planned("design", "design-social", "profile-banner", "Profile Picture & Banner", "Avatars and banners for every platform.", "PiUserSquare", IMG, IMG, ["canvas"], ["avatar", "header"]),
  planned("design", "design-vector", "svg-editor", "SVG Editor", "Edit SVG files.", "PiBezierCurve", ["svg"], ["svg"], ["browser"], ["vector"]),
  planned("design", "design-vector", "gradient-generator", "Gradient Generator", "Make gradients and export them as CSS or images.", "PiGradient", ["none"], IMG, ["canvas"], ["css gradient"]),
  planned("design", "design-vector", "og-image", "Open Graph Image", "Social preview images for links.", "PiShareFat", ["none"], IMG, ["canvas"], ["og image", "social card"]),

  planned("motion", "motion-animate", "keyframe-animator", "Keyframe Animator", "Animate anything with keyframes.", "PiPath", ["svg", "image"], VID, ["webcodecs"], ["keyframes"]),
  planned("motion", "motion-animate", "logo-animation", "Logo Animation", "Animated logo reveals.", "PiSealCheck", ["svg", "image"], VID, ["webcodecs"], ["logo reveal"]),
  planned("motion", "motion-animate", "svg-animation", "SVG Animation", "Animate SVG paths and shapes.", "PiBezierCurve", ["svg"], ["svg", "video"], ["browser"], ["svg motion"]),
  planned("motion", "motion-templates", "lottie-editor", "Lottie Editor", "Edit Lottie animations.", "PiLightning", ["json"], ["json"], ["browser"], ["lottie"]),
  planned("motion", "motion-templates", "animated-background", "Animated Backgrounds", "Looping backgrounds for videos and sites.", "PiGradient", ["none"], VID, ["webcodecs"], ["loop", "background"]),
]
