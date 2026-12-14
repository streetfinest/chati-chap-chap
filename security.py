import base64
import hashlib
import hmac
import json
import os
import secrets
import time

def b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")

def unb64(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value)%4))

def password_hash(password, salt=None):
    salt=salt or secrets.token_bytes(16)
    key=hashlib.scrypt(password.encode(),salt=salt,n=32768,r=8,p=1,maxmem=64*1024*1024,dklen=32)
    return "scrypt:" + b64(salt) + ":" + b64(key)

def verify_password(password, encoded):
    if not isinstance(password,str) or len(password)>256 or not isinstance(encoded,str): return False
    try:
        mode,salt,_=encoded.split(":")
        if mode!="scrypt":return False
        return hmac.compare_digest(password_hash(password,unb64(salt)),encoded)
    except (ValueError,TypeError):return False

def make_token(secret, purpose, data, expires):
    body=b64(json.dumps({"purpose":purpose,"exp":int(expires),**data},separators=(",",":")).encode())
    return body+"."+b64(hmac.new(secret.encode(),body.encode(),hashlib.sha256).digest())

def read_token(secret, token, purpose):
    try:
        if not token or len(token)>2048:return None
        body,signature=token.split(".")
        desired=b64(hmac.new(secret.encode(),body.encode(),hashlib.sha256).digest())
        if not hmac.compare_digest(signature,desired):return None
        data=json.loads(unb64(body))
        if data.get("purpose")!=purpose or int(data["exp"])<=time.time():return None
        return data
    except (ValueError,TypeError,KeyError,AttributeError):return None
