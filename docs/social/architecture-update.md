# Build-in-public post

Spent some time cleaning up the architecture of Hell Yeah PDF.

Very little changed on screen. Most of the work was figuring out what belongs where.

As the tools grew, UI, browser storage, PDF generation and download logic ended up sharing the same files. It was getting harder to follow a feature from clicking a button to getting the finished PDF.

Now each tool has its own home. Shared UI stays separate from the document-processing code.

Merge PDFs is the first feature with a clearer split: a screen for interactions, a controller for the workflow, and a state model that tracks inputs and results. The heavy PDF work runs in a browser worker.

The details I care about: cancelling keeps your original files selected, and changing the file order clears the old result so you don't accidentally download an outdated merge.

28 automated tests are passing. I also checked real downloads and repeated exports in the browser.

Still work to do. Invoice and POS still have too much happening inside their screen components. Moving them into better folders didn't magically fix that.

Sharing this part too, because it's a real chunk of building the thing.

#BuildInPublic

---

Graphic: [architecture-build-in-public.png](architecture-build-in-public.png)

Suggested alt text: Monochrome Hell Yeah PDF architecture diagram. The merge screen sends actions to a controller, which updates a session model and sends jobs to a browser worker. The worker runs an operation through a pdf-lib adapter and returns a validated PDF to the controller for download. A footer notes that invoice and POS cleanup is still ongoing.

The graphic was generated with the built-in image generation tool using a monochrome treatment inspired by the current UI. [Exact generation prompt](architecture-image-prompt.md).
