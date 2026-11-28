# Bulk Sender (website)
Railway: deploy this repo, add Variables `ADMIN_PASSWORD` (your login password) and `SECRET` (any long random text).
Add a Volume mounted at `/data` and set `AUTH_DIR=/data/auth`, otherwise you must re-scan the QR after every deploy.
Generate a domain, open it, log in, scan the QR (WhatsApp > Linked devices).
