# HellYeahPDF

Next.js App Router with TypeScript, Tailwind CSS 4, and shadcn/ui's `sidebar-08` block. The dark inset sidebar includes Dashboard, Recent files, Starred, nine tool categories with counts, resource links, Sponsor a slot, and Donate. Search filters the tool categories; Ctrl+K or Cmd+K focuses the search field.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Check and build

```bash
npm run typecheck
npm run build
```

## Files

- `app/page.tsx`: sidebar preview and placeholder content.
- `components/app-sidebar.tsx`: sidebar options, category counts, search, and footer links.
- `components/ui/`: editable shadcn/ui components.
- `app/globals.css`: dark theme and Tailwind tokens.
- `components.json`: shadcn/ui configuration.

The sidebar block and UI components come from the official [shadcn/ui registry](https://github.com/shadcn-ui/ui/tree/main/apps/v4/registry/new-york-v4/blocks/sidebar-08). Radix primitives use their individual packages.
