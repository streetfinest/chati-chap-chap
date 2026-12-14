import secrets
from getpass import getpass
from security import password_hash

password=getpass("Choose a private space password (at least 16 characters): ")
if len(password)<16 or len(password)>256:
    raise SystemExit("Use 16-256 characters; a random password of 24+ characters is recommended.")
if getpass("Repeat password: ")!=password:
    raise SystemExit("Passwords do not match.")
print("APP_SECRET="+secrets.token_urlsafe(48))
print("SPACE_PASSWORD_HASH="+password_hash(password))
print("Set both values privately in Vercel Environment Variables. Do not commit them.")
