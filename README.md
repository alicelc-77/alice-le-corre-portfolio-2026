# Alice Le Corre — portfolio

A minimal, responsive portfolio with a built-in backoffice at `/admin`.

- **Public site:** home (intro, work grid with filters, testimonial), one page per case study, about, imprint and privacy.
- **Admin (`/admin`):** edit every text, add / reorder / hide / delete case studies, build each case study from blocks (text, image or video, image pair, gallery, key numbers, quote, clickable prototype), drag ⠿ to reorder, turn a block into another type, click any block in the live preview to edit it, upload images, videos and your CV, with a live desktop and mobile preview.
- **No database, no server, no dependencies.** All content lives in `content/site.json` and `content/images/`. Publishing from the admin commits to GitHub, and your host rebuilds the site in about a minute.

## Put it online (about 15 minutes, free)

1. **Create a GitHub repository** (private is fine) and upload this folder to it.
   With the GitHub website: *Add file → Upload files*, drag the whole folder content in, commit.
2. **Deploy on Netlify:** netlify.com → *Add new site → Import an existing project → GitHub* → pick the repository.
   The settings are read from `netlify.toml` (build `node build.js`, publish `dist`). Click *Deploy*.
3. **Custom domain (optional):** Netlify → *Domain management → Add a domain*.
4. **Connect the admin:** open `https://your-site/admin/` → *Set up publishing* (bottom left) and follow the four steps there to create a GitHub token that can only write to this one repository. Do this once per browser.

From then on: edit in `/admin`, press **Publish** (or Cmd/Ctrl + S), and the live site updates within a minute or two.

> Prefer GitHub Pages? Set repository variable `DEPLOY_TARGET` to `github-pages`, enable *Settings → Pages → Source: GitHub Actions*. Free plans need the repo to be public.

## How the admin saves work

- Changes are kept in your browser as a draft until you publish, so closing the tab loses nothing.
- New images are resized to 2400 px max and uploaded on publish.
- The admin page is public but useless without your token, and it is hidden from search engines.
- *Publishing settings → Download backup* gives you a full copy of your content.

## Work offline (on a plane, a train…)

1. Install Node.js once from nodejs.org (the LTS version). Do this while you still have internet.
2. Unzip this folder somewhere, for example in Documents.
3. Double-click **Open admin.command**. The first time, macOS may say it is from an unidentified developer: right-click it, choose *Open*, then *Open* again.
   A Terminal window opens (keep it open) and the admin opens in your browser at http://localhost:4321/admin/.
4. Edit text, swap images, add videos, reorder blocks. Press **Save** (or Cmd + S): your changes are written into this folder (`content/site.json`, `content/images/`) and the local site is rebuilt. Open http://localhost:4321/ to see it.
5. Close the Terminal window to stop.

Everything works without internet. Your unsaved edits are also kept in the browser, so nothing is lost if you close the tab.
Once the site is online, upload the changed folder to GitHub (or keep editing at `your-site/admin/`).

## Run it locally

```bash
node build.js        # builds into dist/
node serve.js        # http://localhost:4321 (admin at /admin/)
```

Needs Node 18 or newer. No `npm install`.

## Files

```
content/site.json      all text and settings
content/images/        images, one folder per case study
content/files/         CV
src/render.js          page templates (shared by the build and the admin preview)
src/styles.css         site design
src/site.js            clock, filters, reveal animation
admin/                 the backoffice
build.js               static site generator
```

## Before going live

- Add your postal address to the **Imprint** (required in Germany for most websites).
- Check the **Behance** link: it assumes behance.net/alicelecorre.
- Optional: add a portrait in *About → Heading & photo*.
