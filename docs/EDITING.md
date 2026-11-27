# Editing the guide

## Open the editor
Double-click **Open Editor.command** in the project folder. A Terminal window opens (leave it open) and the editor opens in your browser.

- The first time, macOS may say it can't verify the file. Right-click it, choose **Open**, then **Open** again.
- Or in the VS Code terminal: `python3 tools/editor_server.py`

Your changes **save automatically** to the project folder on your Mac. Guests don't see them until you **Publish**.

## How the guide is organised
```
Room            (e.g. Kitchen)           – marked with a box on the floor plan
  Spot          (e.g. Sink Drawer)       – has a close-up photo
    Thing       (e.g. Colander)          – marked on the spot's photo
```

## Common jobs

**Start from your existing list:** click **Paste a list** and paste it in the same format you already use:
```
Kitchen
- Sink Drawer (Upper)
    - Colander
    - Mixing Bowl
```
Rooms, spots and things are created in one go. Existing ones are reused, and nothing is deleted.

**Floor plan:** click **House & floor plan**, then **Add floor plan**. A photo of a hand sketch is fine. Then click each room and drag a box around it on the plan. Mark the front door too.

**Photos:** take them on your iPhone and AirDrop them to the Mac. In the editor, open a spot and drag the photo onto **Add the close-up photo**. iPhone HEIC photos work. Every photo is shrunk automatically, and its **location data is removed**.
*Tips: landscape, step back so a handle or edge is visible, lights on.*

**Mark where a thing is:** open the thing. On its spot's photo, **drag a box** around it, or choose **Dot** and click for small things. Drag the box to move it, and drag its corners to resize. Arrow keys nudge it.

**Add things to a spot:** open the spot and type one per line in **Quick add**.

**Move a thing to another spot:** open it and choose the new spot from the **Spot** menu, then mark it on the new photo. Its link stays the same, so printed QR codes keep working.

**A thing kept in two places** (towels, batteries): open it and click **+ Also kept somewhere else**.

**Rename:** just change the name. Links don't break.

**Delete:** use the red **Delete** button. The editor tells you what else goes with it. **Undo** (⌘Z) brings it back.

**Re-take a spot photo:** on the spot, click **Replace**. Every highlight on that photo is flagged with ⚠ *check highlight*. Open each one: the old photo shows faded on top so you can line the box up again, then click **Looks right ✓**.

**How-to guides:** add steps, each with an optional photo and highlight (e.g. the coffee machine's start button). Link the things guests will need.

**Things to do:** add places with a note and a Google Maps link.

**Search words:** each item has a *Search words* box for other names (“whisk” for Egg Beater). **Search words (synonyms)** in the sidebar holds groups that mean the same thing everywhere (“trash, garbage, 垃圾”).

## Chinese
Leave the Chinese boxes empty. When you've added things, ask Claude in VS Code:
```
/fill-translations
```
It fills in Traditional Chinese names and extra search words (including Simplified Chinese) for everything that's missing them. **Reload the editor page afterwards.** You can then correct any word in the editor.

## Check and publish
- **Check** lists problems. Errors (e.g. a missing photo) stop publishing; warnings don't.
- **Check** also offers to delete photo files that nothing uses any more.
- **Publish…** uploads your changes to GitHub. The live site updates in 1–2 minutes.
- **Open guest site ↗** shows the guide exactly as guests see it, using your saved changes, before you publish.

## If something goes wrong
- **Undo** (⌘Z) steps back through your recent changes.
- Earlier versions of `content.json` are kept in `tools/.backups/` (one every 10 minutes). Ask Claude to “restore the content from the backup at 3pm”.
- Every published version is also in GitHub's history.
