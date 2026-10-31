# Sign PDF

Sign a PDF on this device with a typed, drawn or uploaded signature, placed wherever it's needed.

## Making a signature

[signature-image.ts](../lib/document-runtime/sign/signature-image.ts) makes every signature as a PNG with a transparent background, trimmed to its ink (`inkBounds`):

- **Type:** the name is written in Dancing Script or Caveat (SIL Open Font Licence, from Fontsource), in black or blue ink. The fonts are bundled by Next and served from this site; the browser test checks that no request leaves it.
- **Draw:** a pad that follows a mouse, pen or finger, with strokes smoothed through quadratic curves.
- **Upload:** a photo or scan, shrunk to at most 1600 px. "Remove the white paper behind it" (`liftFromPaper`) fades light pixels out with a soft edge and keeps the ink's own colour.

Up to six signatures are kept in this browser with the tool's other state, so they're there next time. They are not uploaded. When a new one makes seven, the oldest unused one is dropped; signatures placed on the document are never dropped.

## Placing it

Clicking the page puts the chosen signature there, 28% of the page wide. It can be dragged, resized from its corner (keeping its proportions), removed, or copied to every page, for initials. A copy keeps the same size in points and the same distance from the left and bottom edges, so it isn't stretched on pages of another size or orientation. Positions are stored as fractions of the page as shown, so they don't depend on zoom or screen size. The whole page fits in the window, so the bottom of the page can be signed without scrolling.

## Signing

`pdf.place-images` ([pdf-lib-sign.ts](../lib/document-runtime/engines/pdf-lib-sign.ts)) embeds each picture once, however many pages use it, and draws it at each placement:

- **Mapping into the page.** `displayedPage` maps each placement from the page as shown into the page's own coordinates.
- **Rotated pages.** The picture is turned with the page, so it reads upright even on pages saved with `/Rotate`.

The signature becomes part of the page, like ink on paper. This is an electronic signature; the tool says plainly that it is not a certificate-based digital signature.
