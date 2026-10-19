# Build-in-public architecture update

The PDF isn’t always the source of truth.

That’s one thing I’m working through behind the Hell Yeah PDF updates.

For merging, it’s the original PDFs and their order. For invoices and POS, it’s the customer, items and totals. For scanning, it’s the images and the adjustments made to them.

They all end up as PDFs, but I don’t want to force them into one editing model.

I’m keeping those feature models separate, with reusable UI and a processing layer that can gradually be shared.

Merge is the first worker-backed path. The heavier work happens away from the main UI thread, while the feature tracks the selected files, the current job and which result is still valid.

Invoice/POS writers and scan processing are still feature-owned. I’m not moving everything into a universal runtime in one go.

Still building this out. The question I keep coming back to is: what actually needs to be shared, and what belongs to the tool?

#BuildInPublic

---

Graphic: [architecture-build-in-public-v2.png](architecture-build-in-public-v2.png)

Alt text: Hell Yeah PDF’s red and white flame/document logo appears beside a three-lane architecture diagram on a dark background. A Next.js workspace contains merge, invoice/POS and scan experiences. Merge uses original PDFs and file order, a controller/session and a browser worker with a pdf-lib adapter. Invoice/POS uses business data and a feature-owned preview/writer; scan uses images, adjustments and canvas/PDF export. Muted amber, copper and teal correspond to the project’s dashboard categories. The diagram labels the broader runtime as still in progress.

Brand sources: [existing logo](../../public/images/hell_yeah_pdf_flame_logo.png), [UI tokens](../../app/globals.css), [dashboard category colors](../../features/dashboard/components/dashboard-page.tsx).

Generated and refined with the built-in image generation tool through the imagegen skill. [Exact prompt set](architecture-image-prompt-v2.md).
