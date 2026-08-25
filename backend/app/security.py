import base64
import hashlib
import hmac
import os
from datetime import UTC, datetime, timedelta
import jwt
from fastapi import HTTPException, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from .config import settings

bearer = HTTPBearer()


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)
    return base64.b64encode(salt + digest).decode()


def verify_password(password: str, stored: str) -> bool:
    raw = base64.b64decode(stored)
    actual = hashlib.pbkdf2_hmac("sha256", password.encode(), raw[:16], 600_000)
    return hmac.compare_digest(actual, raw[16:])


def create_token(user_id: str) -> str:
    return jwt.encode({"sub": user_id, "exp": datetime.now(UTC) + timedelta(days=7)}, settings.jwt_secret, algorithm="HS256")


def current_user_id(credentials: HTTPAuthorizationCredentials = Security(bearer)) -> str:
    try:
        return str(jwt.decode(credentials.credentials, settings.jwt_secret, algorithms=["HS256"])["sub"])
    except jwt.PyJWTError as exc:
        raise HTTPException(401, "Your session is invalid or has expired. Please sign in again.") from exc
