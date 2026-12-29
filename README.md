# Collaborative CAD

Several people design one 3D part together, live, straight from browser to browser.

<a href="https://jsflow.com/examples/cad/?ref=github"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/film-still.webp"><img src="docs/film.webp" width="1200" alt="Ada and Bo design one 3D box together, each in a browser window of their own. A film of 26 seconds without sound, described below."></picture></a>

<details>
<summary>What the film shows</summary>

Two browser windows side by side show the same grey 3D box from two sides, Ada's on the left and Bo's on the right. Their pointers, with their names, move over the lid. Ada types 40 mm as the height, and the box gets taller in Ada's window and then in Bo's. Bo changes a number, and the USB opening moves along the wall, in Bo's window and then in Ada's. Bo presses the eye beside Ada's name, and from then on Bo's view turns along when Ada turns the part. At the end it says: "Collaborative CAD. No account. Nothing to install. Open it on a computer: jsflow.com/cad."

</details>

**Try it: [jsflow.com/examples/cad](https://jsflow.com/examples/cad/?ref=github)**

That page, which is also the one in the film, runs a build of the CAD program that we made ourselves, with our own name and icons; that build is not public. A copy you build from this repository runs SolidCraft's official release, with its own name and icons, so it looks different.

- **[SolidCraft](https://solidcraft.io)** 0.69.2 does the CAD: a complete, open source CAD program that runs in the browser.
- **[jsflow](https://jsflow.com/?ref=github)** connects the browsers.
- **[Yjs](https://yjs.dev)** keeps the changes, so that everybody ends up with the same part, also after working without a connection.

The part is kept in the browsers of the people who work on it. No server stores it.

This project is not affiliated with SolidCraft or endorsed by its makers.

## Try it on your computer

You need Node 22 or newer, and a publishable key for a jsflow app that allows `http://localhost:8080`. You get one at [app.jsflow.com](https://app.jsflow.com/signin?ref=github).

```sh
npm install
npm run cad                       # gets SolidCraft's official web release (114 MB) and checks its SHA-256
echo pk_your_key > .jsflow-key    # not in git
npm run build -- --formats gzip   # writes dist/
npm start                         # http://localhost:8080/
```

Press **Share this part**, copy the link, and open it in a private window or in another browser: that is the second person. A second window of the same browser is you again.

`dist/` is a folder of plain files. [docs/hosting.md](docs/hosting.md) says what a server has to send with them, and how to make the download a third smaller.

## What it does

- **Edits from everybody, at the same time.** A finished edit goes to the others as a change of its own, with what its maker saw. Two edits that both make sense are both kept. When they pull a part in two directions, everybody is told, and somebody decides.
- **Undo is your own.** It never takes back what somebody else did.
- **Pointers on the part.** A pointer is a spot on the part, not on the screen, so everybody sees it from their own side, with a name and the tool in use.
- **See what somebody else sees, or show them a place:** the eye beside a name, and "Look here" beside the chat.
- **Work goes on without a connection,** and comes together afterwards.
- **A part you begin is yours until you share it.** Until you press the button, its page contacts nobody but the server it came from. Only a second window of the same browser with the same part joins the two in a room. Whoever opens a link joins its room at once.

[docs/how-it-works.md](docs/how-it-works.md) has the details and the known limits.

## How the CAD program is used

It runs in a frame of the page, with its program files exactly as released. Only its start page (`index.html`), its offline worker (`sw.js`) and what only those two use are left out: our own small page starts it instead ([src/embed.js](src/embed.js)). That page tells it to speak English and lets it contact no server but the one it came from. In Safari it also has the graphics programs prepared in the background; without that, a first visit there does not get past the start ([src/graphics.js](src/graphics.js) says why).

The demo talks to it through the interface it offers for that (`window.solidcraft`). The program itself is not in this repository: `npm run cad` gets it, and its files stay out of git. One file here comes from SolidCraft: the part that a new page begins with ([src/start.json](src/start.json)) is made from its example `sensor_enclosure.json`. The notice and the licence for it are beside it, in [src/start.json.license](src/start.json.license). The recorded edits in `test/fixtures` begin with the same part.

**With another build of SolidCraft:** `npm run build -- --cad <folder of an unpacked web build>`. The name and the icons of SolidCraft have a [licence of their own](https://github.com/tangency-labs/solidcraft/blob/v0.69.2/LICENSE-BRAND). Read it before you publish a page that shows them.

## Tests

```sh
npm test                                                                    # about a minute, no browser and no network
node test/browser/run.js --page http://localhost:8080/ --plan two           # two real Chromes on the page of `npm start`, connected by jsflow
node test/browser/first-visit.js http://localhost:8080/                     # on a Mac: first visits in the WebKit of its Safari
```

The first lines of [test/browser/run.js](test/browser/run.js) say how to choose other plans. Outside macOS, name your browser: `CHROME=/usr/bin/chromium`.

## Licence

MIT, see [LICENSE](LICENSE). These have terms of their own:

- **SolidCraft** is MIT or Apache-2.0, at your choice, except its name and icons, see above. The starting part comes from it and has the same terms.
- **The demo's logo** ([src/icon.svg](src/icon.svg), [src/icon-32.png](src/icon-32.png)) is not part of the MIT licence. Use your own if you publish a version of your own.
- **The film** ([docs/film.webp](docs/film.webp) and the picture from it) shows that logo and jsflow's, and is not part of the MIT licence either.
- **The jsflow SDK,** which `npm install` brings, has [a licence of its own](https://www.npmjs.com/package/jsflow-sdk).

The build writes the licences of everything it contains into `dist/LICENSES.txt`.
