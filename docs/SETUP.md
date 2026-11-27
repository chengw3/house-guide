# Setting up

You do this once. Afterwards, updating the site is just **Publish** in the editor.

The easiest route: in VS Code, ask Claude *“set up GitHub publishing for this project”* and it will run these steps with you. Or do them yourself:

## 1. Make git work on your Mac
In the VS Code terminal:
```
sudo xcodebuild -license
```
Scroll to the end and type `agree`. Then tell git who you are (use the email on your GitHub account):
```
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

## 2. Install the GitHub command-line tool and log in
Download the Mac installer from **cli.github.com**, run it, then:
```
gh auth login
```
Choose **GitHub.com → HTTPS → Login with a web browser**.

## 3. Put the project on GitHub
In the project folder:
```
git init -b main
git add -A
git commit -m "First version of the house guide"
gh repo create house-guide --public --source=. --push
```
(Free GitHub Pages needs a **public** repository. The site is public either way; see the privacy note in the README.)

## 4. Turn on the website
On github.com, open the repository, go to **Settings → Pages**, and under **Source** choose **GitHub Actions**.

Then open the **Actions** tab. When “Check and deploy” shows a green tick (about 1 minute), your site is live at:
```
https://<your-github-username>.github.io/house-guide/
```
Open it on your phone. Consider printing a QR code of this link for guests.

## 5. From now on
Edit in the editor, then click **Publish…**. Changes appear on the live site in 1–2 minutes.
If a publish ever shows a red ✗ in the Actions tab, the content check found a problem. The live site keeps the last good version until it's fixed. Open **Check** in the editor to see what's wrong.

---

## Another home
1. On GitHub, open this repository → **Settings** → tick **Template repository**.
2. Click **Use this template → Create a new repository** (for example `lake-house-guide`), then clone it to your Mac (`gh repo clone lake-house-guide`).
3. In the new folder, run `python3 tools/new_home.py "Lake House"`. This starts a blank guide and removes the old photos.
4. Double-click **Open Editor.command**, add the floor plan, rooms, spots and things, then follow steps 4–5 above for the new repository.
