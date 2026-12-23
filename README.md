# JSON viewer and compare

View, edit, query and compare JSON in the browser, and copy valid JSON from any nesting level of the tree.

**Live site:** https://my-json-viewer.web.app

It is plain HTML, CSS and JavaScript, with no framework, build step or backend.

## Features

### Copy from the tree

- Click a row to select it with everything inside it, then copy it as valid JSON.
- Drag, Shift-click or ⌘/Ctrl-click to select several rows. Brackets and commas are fixed for you.
- Select part of a value as ordinary text.
- Right-click to copy a value minified, with its key, as a path (JSONPath, code or JSON Pointer), or as YAML, CSV, JavaScript, Python or an escaped string.

### View and edit

- Text and tree side by side, kept in sync.
- Edit values, rename keys, and add, duplicate, move or delete items in the tree, with undo and redo.
- Search keys and values, with regular expressions if you want them, or query with JSONPath such as `$.items[?(@.qty > 1)].title`.
- Format, minify, sort keys, remove nulls and empty values, change key case, flatten and unflatten.
- Repair broken JSON: single quotes, comments, trailing or missing commas, unquoted keys, Python values, JSON Lines and more.
- See lists as a sortable table.
- Convert to YAML, CSV, XML, TypeScript, JSON Schema, JavaScript, Python or a Markdown table.

### Compare

- Side-by-side or one-column differences, highlighted down to the character.
- Match lists by similarity, position or key, or ignore their order.
- Ignore chosen keys, letter case, spacing, or numbers in quotes.
- Push any single change to the left or right.
- Export a list of differences or a [JSON Patch (RFC 6902)](https://www.rfc-editor.org/rfc/rfc6902).

### Exact data

Long numbers keep every digit, and key order and repeated keys are preserved. `JSON.parse` can lose all three, so the site uses its own parser.

## Privacy

There is no server that receives your JSON. It is kept in the browser tab's session storage and cleared when the tab closes. Your settings, such as indentation, are saved in the browser.

The page loads its fonts from Google Fonts. "Open a web address" requests that address directly from your browser, and works only if the other site allows it.

## Keyboard shortcuts

On Windows and Linux, use Ctrl in place of ⌘.

| Keys | Action |
| --- | --- |
| ⌘C | Copy the selection |
| ⇧⌘C | Copy its path |
| Arrows | Move, open and close rows; add Shift to select |
| 1 to 9 | Open that many levels |
| Enter | Edit a value |
| F2 | Rename a key |
| Delete | Delete the selection |
| ⌘D | Duplicate |
| Alt ↑, Alt ↓ | Move up or down |
| ⌘F | Search |
| ⌘Z, ⇧⌘Z | Undo, redo |
| N, P | Next or previous difference, in Compare |

## Run it locally

With the [Firebase CLI](https://firebase.google.com/docs/cli), which applies the same headers as the live site:

```bash
firebase emulators:start --only hosting --project demo-json-viewer
```

Then open http://localhost:5050.

Any static file server also works:

```bash
python3 -m http.server 5050 --bind 127.0.0.1 --directory public
```

## Test

The tests need Node.js 18 or later and no packages. They cover the parser, repair, queries, compare, merging and conversions, including randomised checks.

```bash
node tests/core.test.js
```

## Deploy

```bash
firebase deploy --only hosting
```

This publishes `public/` to the project named in `.firebaserc`. To deploy to a project of your own, run `firebase use --add` first.

## Project structure

```
├── public/              the deployed site
│   ├── index.html       page structure
│   ├── style.css        styles, light and dark
│   ├── core.js          JSON engine, with no interface code
│   └── app.js           interface
├── tests/
│   └── core.test.js     tests for core.js
├── firebase.json        hosting, security headers and local port
└── .firebaserc          Firebase project ID
```

## Author

Developed by [imroshan12](https://github.com/imroshan12).
