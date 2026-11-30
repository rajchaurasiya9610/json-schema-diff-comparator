# JSON Schema & Diff Comparator

A browser-based utility for comparing two JSON documents, checking JSON syntax, and inspecting data structure. All processing happens locally in the browser.

## Features

- Compare added, removed, and modified values, with an unchanged count.
- Validate JSON syntax and show parse error locations when available.
- Format, minify, clear, and load sample documents.
- Inspect JSON paths and inferred data types.
- Build and copy an inferred JSON Schema report.
- Copy formatted JSON and the difference report.
- Responsive layout for desktop and mobile screens.

## Controls

- **Format / Minify:** Reformat the active JSON document.
- **Load sample:** Insert the sample document for that pane.
- **Clear:** Empty the active pane.
- **Compare documents:** Validate both documents and build the difference report.
- **Ctrl+Enter / Cmd+Enter:** Run the comparison from either editor.
- **Original / Modified:** Choose which document to inspect in the structure panel.

Object keys are matched by name. Array items are compared by index. The inferred schema marks keys present in the sample object as required; a single JSON document cannot establish whether a field is optional across all valid records.

## GitHub Pages

1. Create a GitHub repository and add `index.html`, `style.css`, `script.js`, and `README.md` to the repository root.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then save.
5. Open the published Pages URL after deployment completes.

No build step, server, or external dependency is required.
