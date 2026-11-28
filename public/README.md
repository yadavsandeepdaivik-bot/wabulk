# Bulk Sender (website) - multi-user

- Every user has his OWN login, OWN data (campaigns, history, templates, settings) and OWN WhatsApp link. Users cannot see each other's data.
- Admin page shows every user: WhatsApp number, linked/connected status, messages sent / failed / today / this month, and has an "Export CSV" button.

Railway Variables: ADMIN_PASSWORD (first admin password), SECRET (long random text), DATA_DIR=/data, AUTH_DIR=/data/auth. Add a Volume mounted at /data.

Open the site, log in as `admin`, create user IDs in Admin. Each user logs in with his own ID, clicks the "Scan QR" pill (top right) and links his own WhatsApp.
