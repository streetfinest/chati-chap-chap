import os
import time
import logging
import hashlib
import hmac
import re
import secrets
from pathlib import Path
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from storage import R2Store, valid_id, safe_name, part_size, expected_parts, validate_parts, new_id, DEFAULT_LIMIT
from security import make_token, read_token, verify_password, password_hash

ROOT=Path(__file__).resolve().parent
app=FastAPI(title="Chati Chap Chap",docs_url=None,redoc_url=None,openapi_url=None)
app.mount("/assets",StaticFiles(directory=ROOT/"web"),name="assets")
log=logging.getLogger("chati")
COOKIE="ccc_locked_session"
LEGACY_COOKIE="ccc_session"
DAY=86400
SESSION_LEASE_SECONDS=300
MAX_SESSION_SECONDS=12*3600
LOGIN_WINDOW=900
SESSION_PREFIX="security/v1/sessions/"
RATE_PREFIX="security/v1/pin-rate/"
PIN_CONFIG_KEY="security/v1/pin-config.json"
PIN_SETUP_HASH="76b8cc7dc539435108e4c3f6f48cc3efa803aaaba44adbe34231fbb467907103"
PIN_SETUP_EXPIRES=1798199682

@lru_cache(maxsize=1)
def store():
    return R2Store()

def config():
    secret=os.getenv("APP_SECRET","")
    if len(secret)<32:
        raise HTTPException(503,"Complete the server configuration. See README.")
    return secret

@lru_cache(maxsize=1)
def configured_password_hash(password, secret):
    salt=hmac.new(secret.encode(),b"chati-pin-v1",hashlib.sha256).digest()[:16]
    return password_hash(password,salt)

def password_config():
    pin=os.getenv("SPACE_PASSWORD","").strip()
    if re.fullmatch(r"[0-9]{6}",pin):
        return configured_password_hash(pin,config())
    saved=store().get_json(PIN_CONFIG_KEY)
    encoded=saved.get("hash","") if isinstance(saved,dict) else ""
    if re.fullmatch(r"scrypt:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]{43}",encoded):
        return encoded
    raise HTTPException(503,"Workspace PIN has not been configured. Contact the owner.")

def credential_version(secret):
    return hmac.new(secret.encode(),password_config().encode(),hashlib.sha256).hexdigest()

def origin(request):
    return os.getenv("APP_ORIGIN",str(request.base_url).rstrip("/")).rstrip("/")

def same_origin(request):
    if request.headers.get("origin")!=origin(request) or request.headers.get("x-chati")!="1":
        raise HTTPException(403,"Invalid request.")

def session_key(sid):
    return SESSION_PREFIX+sid+".json"

def status_payload(data=None):
    return {"signedIn":bool(data),"csrf":data["csrf"] if data else "",
            "accessMode":"pin","maxBytes":size_limit(),"leaseSeconds":SESSION_LEASE_SECONDS,
            "expiresAt":data["exp"] if data else None}

def cookie_response(request,data,expiry):
    token=make_token(config(),"locked-session-v1",{"sid":data["sid"],"csrf":data["csrf"],"ver":data["ver"],"absolute":data["absolute"]},expiry)
    res=JSONResponse(status_payload({**data,"exp":expiry}))
    res.set_cookie(COOKIE,token,max_age=max(1,int(expiry-time.time())),httponly=True,
        secure=origin(request).startswith("https://"),samesite="strict",path="/")
    res.delete_cookie(LEGACY_COOKIE,path="/",secure=origin(request).startswith("https://"),httponly=True,samesite="strict")
    return res

def issue_session(request):
    secret=config()
    now=int(time.time())
    data={"sid":secrets.token_hex(32),"csrf":secrets.token_urlsafe(24),"ver":credential_version(secret),"absolute":now+MAX_SESSION_SECONDS}
    store().put_json(session_key(data["sid"]),{"ver":data["ver"],"absolute":data["absolute"]})
    return cookie_response(request,data,min(now+SESSION_LEASE_SECONDS,data["absolute"]))

def session(request,required=True):
    secret=config()
    current=credential_version(secret)
    data=read_token(secret,request.cookies.get(COOKIE),"locked-session-v1")
    if data:
        sid=data.get("sid","")
        if not re.fullmatch(r"[a-f0-9]{64}",sid) or not hmac.compare_digest(str(data.get("ver","")),current) or data.get("absolute",0)<=time.time():
            data=None
        else:
            record=store().get_json(session_key(sid))
            if not record or record.get("ver")!=current or record.get("absolute")!=data["absolute"]:
                data=None
    if not data and required:
        raise HTTPException(401,"Workspace locked. Enter your PIN.")
    return data

def auth(request):
    data=session(request)
    if request.method not in ("GET","HEAD"):
        same_origin(request)
        if not hmac.compare_digest(request.headers.get("x-csrf",""),data["csrf"]):
            raise HTTPException(403,"Invalid request.")
    return data

def rate_slot(key,limit):
    backend=store()
    window=int(time.time()//LOGIN_WINDOW)
    for _ in range(12):
        prev,etag=backend.get_json_version(key)
        count=prev.get("count",0) if prev and prev.get("window")==window else 0
        if count>=limit:
            raise HTTPException(429,"Too many PIN attempts. Try again in 15 minutes.",headers={"Retry-After":str(LOGIN_WINDOW)})
        if backend.put_json_conditional(key,{"window":window,"count":count+1},etag):
            return window
    raise HTTPException(503,"Workspace busy. Try again shortly.")

def refund_login_slot(key,window):
    backend=store()
    try:
        for _ in range(12):
            prev,etag=backend.get_json_version(key)
            if not prev or prev.get("window")!=window or prev.get("count",0)<=0:
                return
            if backend.put_json_conditional(key,{"window":window,"count":prev["count"]-1},etag):
                return
    except Exception:
        log.warning("Unable to release PIN attempt reservation")

def throttle_login(request):
    ip=(request.headers.get("x-vercel-forwarded-for") if os.getenv("VERCEL") else None) or (request.client.host if request.client else "unknown")
    ip=ip.split(",")[0].strip()[:100]
    key=RATE_PREFIX+hmac.new(config().encode(),ip.encode(),hashlib.sha256).hexdigest()+".json"
    used=[(key,rate_slot(key,5))]
    global_key=RATE_PREFIX+"global.json"
    try:
        used.append((global_key,rate_slot(global_key,10)))
    except HTTPException:
        refund_login_slot(*used[0])
        raise
    return used

def error(msg,code=400):
    raise HTTPException(code,msg)

def ident(value):
    if not valid_id(value):error("Invalid identifier.")
    return value

def note(value):
    if not isinstance(value,str) or len(value)>12000:error("Text must contain at most 12,000 characters.")
    return value.strip()

def size_limit():
    try:return max(1,min(int(os.getenv("MAX_FILE_BYTES",str(DEFAULT_LIMIT))),100*1024**3))
    except ValueError:return DEFAULT_LIMIT

def key_for(item_id,keep):
    return f"inbox/{'keep' if keep else 'temp'}/{item_id}.json"

def file_key(item_id,keep):
    return f"files/{'keep' if keep else 'temp'}/{item_id}"

def get_item(item_id):
    ident(item_id)
    for keep in (True,False):
        item=store().get_json(key_for(item_id,keep))
        if item:
            if item.get("expires") and item["expires"]<=time.time():error("File or message expired.",404)
            return item
    error("File or message not found.",404)

def pending(item_id):
    ident(item_id)
    data=store().get_json(f"pending/{item_id}.json")
    if not data:error("Upload session not found. Start again.",404)
    if data["created"]<=time.time()-7*DAY:error("Upload session expired. Start again.",410)
    return data

def public_item(item):
    return {k:v for k,v in item.items() if k not in ("key","upload_id","chunk","fingerprint")}

@app.middleware("http")
async def guard(request, call_next):
    if request.url.path.startswith("/api/"):
        try:
            if int(request.headers.get("content-length","0"))>128*1024:
                return JSONResponse({"detail":"Only metadata may pass through the server."},status_code=413)
        except ValueError:return JSONResponse({"detail":"Invalid request."},status_code=400)
    try:
        response=await call_next(request)
    except Exception as e:
        log.error("Request failed: %s",type(e).__name__)
        response=JSONResponse({"detail":"Service unavailable. Check storage configuration and retry."},status_code=503)
    response.headers["X-Content-Type-Options"]="nosniff"
    response.headers["Referrer-Policy"]="no-referrer"
    response.headers["X-Robots-Tag"]="noindex, nofollow, noarchive"
    response.headers["X-Frame-Options"]="DENY"
    response.headers["Content-Security-Policy"]="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' https://*.r2.cloudflarestorage.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    if not request.url.path.startswith("/assets/"):response.headers["Cache-Control"]="no-store"
    elif request.url.path.endswith((".js",".css",".woff")):response.headers["Cache-Control"]="no-cache"
    return response

@app.get("/")
def home():
    return FileResponse(ROOT/"web"/"index.html")

@app.get("/manifest.webmanifest")
def manifest():
    return FileResponse(ROOT/"web"/"manifest.webmanifest",media_type="application/manifest+json")

@app.get("/sw.js")
def service_worker():
    return FileResponse(ROOT/"web"/"sw.js",media_type="application/javascript")

@app.get("/api/session")
def get_session(request:Request):
    return status_payload(session(request,False))

@app.post("/api/pin/setup")
def setup_pin(body:dict,request:Request):
    same_origin(request)
    supplied=body.get("token")
    if time.time()>=PIN_SETUP_EXPIRES or not isinstance(supplied,str) or len(supplied)!=43 or not hmac.compare_digest(hashlib.sha256(supplied.encode()).hexdigest(),PIN_SETUP_HASH):
        raise HTTPException(403,"This setup link is invalid or expired.")
    pin=body.get("pin")
    if not isinstance(pin,str) or not re.fullmatch(r"[0-9]{6}",pin):
        raise HTTPException(400,"Enter exactly six digits.")
    if re.fullmatch(r"[0-9]{6}",os.getenv("SPACE_PASSWORD","").strip()) or store().get_json(PIN_CONFIG_KEY) is not None:
        raise HTTPException(409,"PIN is already configured. Use the unlock screen.")
    if not store().put_json_conditional(PIN_CONFIG_KEY,{"hash":password_hash(pin)},None):
        raise HTTPException(409,"PIN is already configured. Use the unlock screen.")
    return issue_session(request)

@app.post("/api/login")
def login(body:dict,request:Request):
    same_origin(request)
    hashed=password_config()
    password=body.get("password")
    if not isinstance(password,str) or not re.fullmatch(r"[0-9]{6}",password):
        raise HTTPException(400,"Enter exactly six digits.")
    reserved=throttle_login(request)
    if not verify_password(password,hashed):
        raise HTTPException(401,"Incorrect PIN.")
    for key,window in reserved:
        refund_login_slot(key,window)
    return issue_session(request)

@app.post("/api/session/activity")
def activity(request:Request):
    data=auth(request)
    return cookie_response(request,data,min(int(time.time())+SESSION_LEASE_SECONDS,data["absolute"]))

@app.post("/api/logout")
def logout(request:Request):
    same_origin(request)
    data=session(request,False)
    if data:
        if not hmac.compare_digest(request.headers.get("x-csrf",""),data["csrf"]):
            raise HTTPException(403,"Invalid request.")
        store().delete(session_key(data["sid"]))
    return JSONResponse(status_payload())

@app.get("/api/inbox")
def inbox(request:Request,version:str=""):
    auth(request)
    backend=store()
    keys=sorted(backend.keys("inbox/",None),key=lambda x:x[1],reverse=True)
    stamp=hashlib.sha256(repr((keys,int(time.time()//300) if any("/temp/" in k for k,_ in keys) else 0)).encode()).hexdigest()
    if version==stamp:return {"unchanged":True,"version":stamp}
    with ThreadPoolExecutor(max_workers=12) as pool:
        found=list(pool.map(backend.get_json,[k for k,_ in keys]))
    items=[public_item(item) for item in found if item and (not item.get("expires") or item["expires"]>time.time())]
    stored=sum(i.get("size",0)+len(i.get("text","").encode("utf-8")) for i in items)
    return {"items":sorted(items,key=lambda i:i["created"],reverse=True),"version":stamp,"storedBytes":stored}

@app.post("/api/note")
def new_note(body:dict,request:Request):
    auth(request)
    text=note(body.get("text",""))
    title=body.get("title","")
    if not isinstance(title,str) or len(title)>160:error("Title must contain at most 160 characters.")
    title=title.strip()
    if not text:error("Write a message first.")
    keep=True
    item_id=body.get("id") or new_id()
    ident(item_id)
    existing=store().get_json(key_for(item_id,True))
    if existing:
        if existing.get("name") or existing.get("text")!=text or existing.get("title","")!=title:error("Message ID is already in use.",409)
        return public_item(existing)
    item={"id":item_id,"text":text,"name":"","size":0,"created":time.time(),"expires":None,"keep":True}
    if title:item["title"]=title
    store().put_json(key_for(item["id"],keep),item)
    return public_item(item)

@app.post("/api/uploads")
def start_upload(body:dict,request:Request):
    auth(request)
    try:name=safe_name(body.get("name"))
    except ValueError as e:error(str(e))
    size=body.get("size")
    if type(size) is not int or not 1<=size<=size_limit():error("File size outside the configured limit.")
    keep=True
    text=note(body.get("text",""))
    item_id=new_id();key=file_key(item_id,keep);chunk=part_size(size)
    upload_id=store().start(key,name)
    rec={"id":item_id,"name":name,"size":size,"text":text,"keep":keep,"created":time.time(),
         "key":key,"chunk":chunk,"upload_id":upload_id}
    try:store().put_json(f"pending/{item_id}.json",rec)
    except Exception:
        store().abort(key,upload_id);raise
    return {"id":item_id,"chunk":chunk,"size":size,"name":name,"parts":[]}

@app.get("/api/uploads/{item_id}")
def status(item_id:str,request:Request):
    auth(request)
    p=pending(item_id)
    if store().head(p["key"])==p["size"]:
        return {"id":item_id,"chunk":p["chunk"],"size":p["size"],"name":p["name"],"completed":True,"parts":[]}
    actual=store().parts(p["key"],p["upload_id"])
    if actual is None:error("Upload session expired. Start again.",410)
    matched=[]
    for part in actual:
        n=part["PartNumber"]
        if 1<=n<=expected_parts(p["size"],p["chunk"]) and part["Size"]==min(p["chunk"],p["size"]-(n-1)*p["chunk"]):
            matched.append(n)
    return {"id":item_id,"chunk":p["chunk"],"size":p["size"],"name":p["name"],"parts":matched}

@app.post("/api/uploads/{item_id}/sign")
def sign_parts(item_id:str,body:dict,request:Request):
    auth(request);p=pending(item_id)
    nums=body.get("parts")
    if not isinstance(nums,list) or not 1<=len(nums)<=12 or any(type(n) is not int or not 1<=n<=expected_parts(p["size"],p["chunk"]) for n in nums):
        error("Invalid part numbers.")
    return {"urls":{str(n):store().sign_part(p["key"],p["upload_id"],n) for n in set(nums)}}

@app.post("/api/uploads/{item_id}/complete")
def complete(item_id:str,request:Request):
    auth(request);p=pending(item_id)
    actual=store().head(p["key"])
    if actual is None:
        raw_parts=store().parts(p["key"],p["upload_id"])
        if raw_parts is None:error("Upload session expired. Start again.",410)
        try:parts=validate_parts(raw_parts,p["size"],p["chunk"])
        except ValueError as e:error(str(e),409)
        store().complete(p["key"],p["upload_id"],parts)
        actual=store().head(p["key"])
    if actual!=p["size"]:error("Uploaded file size could not be verified.",409)
    existing=store().get_json(key_for(item_id,p["keep"]))
    if existing:
        if existing.get("key")!=p["key"] or existing.get("size")!=p["size"]:
            error("Existing item conflicts with the upload.",409)
        return public_item(existing)
    item={k:p[k] for k in ("id","name","size","text","key","keep")}
    item["created"]=p["created"]
    item["expires"]=None if p["keep"] else p["created"]+7*DAY
    store().put_json(key_for(item_id,p["keep"]),item)
    return public_item(item)

@app.delete("/api/uploads/{item_id}")
def cancel(item_id:str,request:Request):
    auth(request);p=pending(item_id)
    if store().head(p["key"]) is not None:error("Upload is already complete. Finish or delete it from inbox.",409)
    store().abort(p["key"],p["upload_id"]);store().delete(f"pending/{item_id}.json")
    return {"ok":True}

@app.get("/api/download/{item_id}")
def download(item_id:str,request:Request):
    auth(request);item=get_item(item_id)
    if not item.get("key"):error("This is a text message.",404)
    return RedirectResponse(store().sign_get(item["key"],120),status_code=303)

@app.post("/api/share/{item_id}")
def share(item_id:str,request:Request):
    auth(request);item=get_item(item_id)
    if not item.get("key"):error("This is a text message.",400)
    secret=config()
    expiration=min(time.time()+DAY,item.get("expires") or time.time()+DAY)
    token=make_token(secret,"share",{"id":item_id},expiration)
    return {"url":origin(request)+"/share/"+token,"expires":expiration}

@app.get("/share/{token}")
def shared_file(token:str,request:Request):
    secret=config()
    grant=read_token(secret,token,"share")
    if not grant:error("Share link expired or invalid.",404)
    if not session(request,False):
        return RedirectResponse(origin(request)+"/?shared="+token,status_code=303)
    item=get_item(grant["id"])
    if not item.get("key"):error("File unavailable.",404)
    return RedirectResponse(store().sign_get(item["key"],min(120,max(1,int(grant["exp"]-time.time())))),status_code=303)

@app.patch("/api/inbox/{item_id}")
def update_item(item_id:str,body:dict,request:Request):
    auth(request)
    item=get_item(item_id)
    allowed={"archived","name"} if item.get("name") else {"archived","title","text"}
    if not body or set(body)-allowed:
        error("Invalid item update.")
    changed=dict(item)
    if "archived" in body:
        if type(body["archived"]) is not bool:
            error("Archived must be true or false.")
        changed["archived"]=body["archived"]
    if "name" in body:
        try:
            display=safe_name(body["name"])
        except ValueError as e:
            error(str(e))
        # Preserve the original object filename and key; never copy or move an object.
        changed["display_name"]=display
    if "title" in body:
        title=body["title"]
        if not isinstance(title,str) or len(title)>160:
            error("Title must contain at most 160 characters.")
        changed["title"]=title.strip()
    if "text" in body:
        text=note(body["text"])
        if not text:
            error("Write a message first.")
        changed["text"]=text
    changed["modified"]=time.time()
    store().put_json(key_for(item_id,item["keep"]),changed)
    return public_item(changed)

@app.delete("/api/inbox/{item_id}")
def delete(item_id:str,request:Request):
    auth(request);item=get_item(item_id)
    if item.get("key"):store().delete(item["key"])
    store().delete(key_for(item_id,item["keep"]))
    store().delete(f"pending/{item_id}.json")
    return {"ok":True}

if __name__=="__main__":
    import uvicorn
    uvicorn.run(app,host="127.0.0.1",port=5000)
