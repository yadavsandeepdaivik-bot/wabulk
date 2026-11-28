# Bulk Sender (website)
Same dashboard as the Chrome extension (Messaging, Bulk Send, Campaigns, History, PTP Reminders, Settings, Admin), running on a server.
Railway Variables: ADMIN_PASSWORD (first admin password), SECRET (long random text), DATA_DIR=/data, AUTH_DIR=/data/auth. Add a Volume mounted at /data.
Open the site, log in as `admin`, click the "Scan QR" pill (top right) and link WhatsApp.
