# Documentation of nestjs-scaleql

A React site, built with Vite. Pages are written in MDX.

```sh
npm install      # run it in the folder above first
npm run dev      # http://localhost:5173
npm run build    # checks all code, then writes one HTML file per page to dist/
npm run preview  # shows the finished build
```

| Folder              | What is in it                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `content/guide`     | Pages that explain, step by step                                                             |
| `content/reference` | Pages that list every option                                                                 |
| `examples`          | All code samples, as real TypeScript files                                                   |
| `src/home`          | The home page                                                                                |
| `src/layout`        | Header, sidebar, search and the docs page                                                    |
| `src/mdx`           | What pages can use: code blocks, tabs, callouts                                              |
| `src/demos`         | The interactive parts                                                                        |
| `plugins`           | Vite plugins that insert the samples, build the search index and write each page as Markdown |

## Publish

Every push to `main` that changes the docs or the package's code puts them on <https://generalsimus.github.io/nestjs-scaleql/>, with `.github/workflows/pages.yml`.

The address is set when the site is built. To build the same site here:

```sh
SITE_URL=https://generalsimus.github.io/nestjs-scaleql npm run build
```

The address adds canonical links, `sitemap.xml`, the picture for link previews and structured data. Without it the build leaves these out, and everything else works the same.

`public/social.png` is the picture for link previews. After a change in `scripts/social.html`, make it again:

```sh
google-chrome-stable --headless --allow-file-access-from-files --hide-scrollbars \
  --window-size=1200,630 --screenshot=public/social.png scripts/social.html
```

The README of the package has its own picture, in a light and a dark version. After a change in `scripts/banner.html`, make both again:

```sh
for theme in light dark; do
  google-chrome-stable --headless --allow-file-access-from-files --hide-scrollbars \
    --default-background-color=00000000 --force-device-scale-factor=2 --window-size=1200,400 \
    --screenshot="../.github/assets/banner-$theme.png" \
    "file://$PWD/scripts/banner.html?$theme"
done
```

## Add a page

1. Create `content/guide/my-page.mdx` with a `title` and a `description` at the top. Search results show them: use the words people search for, at most 50 characters for the title and 160 for the description.
2. Add it to `src/navigation.ts`.

## Add a code sample

Put it in `examples/` and mark it with `// #region name` and `// #endregion name`. Then insert it, with lines 2 to 4 highlighted:

````md
```ts file=queries.ts#name {2-4}

```
````

Lines between `// #hide` and `// #show` are not on the page. Use it for code that only the type check needs, and leave a comment that says what belongs there.

`npm run check` checks the samples against `../src`. It also fails when two colors in `src/styles/base.css` are too close to read. Run `npm install` in the folder of the package first.
