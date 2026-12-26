# How it works

## Edits

SolidCraft keeps a design as a list of features and parameters, and builds the solid from it. When you finish an edit, the page compares the design with the one before and makes a change out of the difference: what was added, set or removed, and what its maker had seen until then. The changes go into a log that Yjs keeps the same in every browser.

Every browser builds the shared design from the same log with the same rules, and opens it in its own SolidCraft. The solid is never sent. That works because the program builds the same solid from the same design everywhere: 12 designs, 400 random pairs of edits and 49 scenarios came out identical, number for number, on Apple, Intel and AMD processors.

| When two edits meet | What happens |
|---|---|
| They touch different things | Both are kept |
| Both set the same value | One of them counts, the same for everybody. Everybody is told whose, and what the other one was |
| One removes what the other builds on | Everybody is told what does not work any more, and why |
| Both are valid but may not be meant together, such as moving a hole on a face that somebody else has just made smaller | Both are kept. The person whose edit is affected is asked whether it is still where they want it |

An edit from somebody else waits while you have a dialog open or are drawing.

## When a page joins a room

Only when others may have the link. A new part, a part from a file and a copy of your own are in your browser alone until you press **Share this part**.

| Who opens it | Joins a room |
|---|---|
| The maker of a part that has not been shared, also on another day | No. The address is `…/#unshared/<room>` |
| The same part in a second window of the same browser | Both windows, so that they show the same. It is still not shared |
| The maker, from **Share this part** on | Yes, at once and on every later visit. The address becomes the link, `…/#<room>` |
| Anybody who comes by a link | Yes |

What was made before goes to the first guest like everything else. There is no way back: whoever has the link keeps it.

## Who keeps the part

The browser in which the part was made, the host's, has it. Every other browser keeps a safety copy, which is only used in the same room. As long as somebody works on the part, everybody who comes can work on it too, also without the host. Who comes when nobody is there sees the last version, and chooses: wait, or make a copy of their own in a new room.

| Situation | What happens |
|---|---|
| The host closes the page, a guest goes on, the host returns while the guest is there | Both have everything; the host is told what came in |
| The host's browser crashes, a guest goes on and leaves, the host returns alone | The host has the part as it was at the crash, and is told who was still there. The guest's work comes with the guest's next visit |
| The host never returns, a guest comes back the next day | The guest sees the last version: wait, or make a copy |
| A guest works without a connection and returns | Everything is together afterwards |
| Somebody new opens the link and nobody is there | "This part is not here yet". It comes with the first person who has it |
| The host uses a second computer | There they are a guest like any other. To take the part along: save a file and open it there |
| The host's storage is cleared, or the window was private | A guest's safety copy shows the part to both. Either goes on in a copy with a new link |

**This is good order, not security.** Whoever has the link can join and change the part. "Host" is a note in the browser's own storage.

## People, chat and pointers

- **A browser is a person.** The page works out the person's id from a secret kept in the browser and the name of the room, so nobody can tell from it that two rooms have the same visitor. Several windows of one browser are one person. Two people of the same name are told apart: "Ada" and "Ada (2)".
- **The chat is not stored and is no part of the part.** Who comes later gets what the people in the room still have, up to the newest 200 messages.
- **A pointer is a spot on the part.** The page asks SolidCraft what is under the mouse, at most 25 times a second, and only when somebody else is there. The others place that spot in their own view. On nothing, the pointer fades out in a second and a half.
- **What comes from outside is checked** field by field and shown as text. An edit of another shape is left out, by every page in the same way. So is an edit with which SolidCraft does not open the part: everybody is told of it, and the rest of the part stays.

Others in the room can see your IP address, because the browsers connect directly. Where two networks do not allow that, jsflow's relay passes the data on. It is encrypted from browser to browser, so the relay cannot read it.

## Known limits

- **Whoever has the link can change everything in the part.** Give it to people you trust.
- **Tried with two computers on two networks:** a script worked on both sides for five minutes, through the relay. With up to five people only in Chrome on one computer. The page also opens in Safari. The CAD program itself builds the same parts in Edge and Firefox on Windows, and in the WebKit of a Mac, the engine of its Safari.
- **It needs a computer:** a mouse, and memory. While the CAD program loads, a first visit takes 2.6 GB for a moment (measured in the WebKit of a Mac). On a phone or a tablet, the page says so and asks before it loads anything of it. On the one phone tried, an iPhone 17 Pro, a shared part opens and turns smoothly, but the CAD program is not made for touch. Nobody has tried an iPad yet.
- **A change from somebody else stops the CAD program for a moment,** because the shared design is opened anew: well under a second for a small part, about two seconds from 60 features on. The page says so when it takes long.
- SolidCraft does not say which of its menus cover the part. The page works that out from the places of their buttons, and may miss one.
- What exists only in the preview of an open tool is not on the part yet: a pointer there shows the place on the part behind it.
- The page is English, and so is SolidCraft in it. A language chosen inside SolidCraft holds until the page is loaded again.
