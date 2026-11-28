# Bulk Sender for WhatsApp - download site

This repo has two parts:

- `extension/` - the Chrome extension source (load it with Chrome > Extensions > Load unpacked).
- `server.js` + `public/` - a small Node web server that shows a download page and serves `public/whatsapp-bulk-sender.zip`.

The server has no dependencies. Railway runs `npm start` (`node server.js`) and sets `PORT` automatically.

## Deploy on Railway
1. Railway > New Project (or New in an existing project) > Deploy from GitHub repo > pick this repo.
2. Service > Settings > Networking > Generate Domain.
3. Open the domain. `/health` should say `ok`.

## Update the extension
1. Change the files in `extension/` and bump `version` in `extension/manifest.json` and `package.json`.
2. Rebuild the zip from inside `extension/` so that `manifest.json` is at the top level of the zip:
   `cd extension && zip -r ../public/whatsapp-bulk-sender.zip . && cd ..`
3. Commit and push. Railway redeploys automatically.

Note: the extension itself runs in the user's Chrome, not on Railway.
