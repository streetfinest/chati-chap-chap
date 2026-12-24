import os
import time
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
import app as module
from security import password_hash, make_token, read_token,verify_password
from storage import MIB,validate_parts,part_size,safe_name,disposition

PASSWORD="427581"
ENV={"APP_SECRET":"test-only-key-with-more-than-thirty-two-characters","SPACE_PASSWORD_HASH":password_hash(PASSWORD),"SPACE_PASSWORD":PASSWORD,"APP_ORIGIN":"http://testserver"}
class FakeStore:
    def __init__(self):
        self.rows={};self.files={};self.uploads={};self.count=0;self.versions={};self.serial=0
    def put_json(self,key,obj):
        import copy
        self.rows[key]=(copy.deepcopy(obj),time.time());self.serial+=1;self.versions[key]=str(self.serial)
    def get_json(self,key):
        import copy
        return copy.deepcopy(self.rows[key][0]) if key in self.rows else None
    def get_json_version(self,key):return self.get_json(key),self.versions.get(key)
    def put_json_conditional(self,key,obj,etag):
        if self.versions.get(key)!=etag:return False
        self.put_json(key,obj);return True
    def keys(self,prefix,limit=1000):return [(k,t) for k,(_,t) in self.rows.items() if k.startswith(prefix)][:limit]
    def delete(self,key):self.rows.pop(key,None);self.files.pop(key,None);self.versions.pop(key,None)
    def start(self,key,name):
        self.count+=1;uid=str(self.count);self.uploads[uid]={"key":key,"parts":[]};return uid
    def sign_part(self,key,uid,n):return f"https://test.r2.cloudflarestorage.com/{key}?partNumber={n}&uploadId={uid}"
    def parts(self,key,uid):return self.uploads[uid]["parts"] if uid in self.uploads else None
    def complete(self,key,uid,parts):
        self.files[key]=sum(p["Size"] for p in self.uploads[uid]["parts"]);self.uploads.pop(uid)
    def head(self,key):return self.files.get(key)
    def abort(self,key,uid):self.uploads.pop(uid,None)
    def sign_get(self,key,seconds=900):return f"https://test.r2.cloudflarestorage.com/{key}?expires={seconds}"

class ApiTests(unittest.TestCase):
    def setUp(self):
        self.fake=FakeStore()
        self.env=patch.dict(os.environ,ENV);self.env.start()
        self.mock=patch.object(module,"store",lambda:self.fake);self.mock.start()
        self.c=TestClient(module.app)
        self.h={"Origin":"http://testserver","X-Chati":"1"}
    def tearDown(self):self.mock.stop();self.env.stop()
    def login(self):
        r=self.c.post("/api/login",json={"password":PASSWORD},headers=self.h);self.assertEqual(r.status_code,200)
        self.h["X-CSRF"]=r.json()["csrf"];return r
    def start(self,size=100*MIB,keep=True):
        return self.c.post("/api/uploads",json={"name":"ZURI.apk","size":size,"keep":keep,"text":"Hello"},headers=self.h).json()
    def fill(self,rec,exclude=()):
        p=self.fake.get_json(f"pending/{rec['id']}.json")
        self.fake.uploads[p["upload_id"]]["parts"]=[{"PartNumber":i,"Size":min(rec["chunk"],rec["size"]-(i-1)*rec["chunk"]),"ETag":f'"e{i}"'} for i in range(1,(rec["size"]+rec["chunk"]-1)//rec["chunk"]+1) if i not in exclude]
    def test_home_and_security(self):
        self.assertEqual(self.c.get("/").status_code,200)
        self.assertEqual(self.c.get("/assets/app.js").status_code,200)
        self.assertEqual(self.c.get("/api/inbox").status_code,401)
        self.assertEqual(self.c.post("/api/login",json={"password":PASSWORD}).status_code,403)
        self.assertFalse(self.c.get("/api/session").json()["signedIn"])
        session=self.login();self.assertEqual(session.json()["accessMode"],"pin")
        self.assertEqual(self.c.get("/api/session").json()["signedIn"],True)
        self.assertEqual(self.c.post("/api/note",json={"text":"hi"}).status_code,403)
        self.c.cookies.clear()
        self.assertEqual(self.c.get("/api/inbox").status_code,401)
        self.login();self.assertEqual(self.c.get("/api/inbox").status_code,200)
    def test_notes_persist_and_escape(self):
        self.login();text="<img src=x onerror=alert(1)>"
        item=self.c.post("/api/note",json={"text":text,"keep":True},headers=self.h).json()
        self.assertEqual(item["text"],text)
        first=self.c.get("/api/inbox").json()
        self.assertEqual(first["items"][0]["text"],text)
        self.assertTrue(self.c.get("/api/inbox?version="+first["version"]).json()["unchanged"])
        self.assertEqual(self.c.delete("/api/inbox/"+item["id"],headers=self.h).status_code,200)
        self.assertEqual(self.c.get("/api/inbox").json()["items"],[])
    def test_100mb_resume_complete(self):
        self.login();rec=self.start();self.assertEqual(rec["chunk"],8*MIB)
        self.fill(rec,exclude=(3,))
        url="/api/uploads/"+rec["id"]
        self.assertNotIn(3,self.c.get(url).json()["parts"])
        self.assertEqual(self.c.post(url+"/complete",headers=self.h).status_code,409)
        signed=self.c.post(url+"/sign",headers=self.h,json={"parts":[3]}).json()["urls"]
        self.assertIn("partNumber=3",signed["3"])
        self.fill(rec)
        r=self.c.post(url+"/complete",headers=self.h)
        self.assertEqual(r.status_code,200);self.assertEqual(r.json()["size"],100*MIB)
        self.assertTrue(self.c.get(url).json()["completed"])
        self.assertEqual(self.c.post(url+"/complete",headers=self.h).status_code,200)
        self.assertEqual(len(self.c.get("/api/inbox").json()["items"]),1)
        self.assertEqual(self.c.get("/api/download/"+rec["id"],follow_redirects=False).status_code,303)
        link=self.c.post("/api/share/"+rec["id"],headers=self.h).json()["url"]
        guest=TestClient(module.app)
        self.assertEqual(guest.get("/api/download/"+rec["id"]).status_code,401)
        self.assertIn("/?shared=",guest.get(link,follow_redirects=False).headers["location"])
        self.assertEqual(guest.get(link+"bad",follow_redirects=False).status_code,404)
        self.c.delete("/api/inbox/"+rec["id"],headers=self.h)
        self.assertEqual(self.c.get(link,follow_redirects=False).status_code,404)
    def test_cancel_invalid_and_limit(self):
        self.login()
        r=self.c.post("/api/uploads",json={"name":"x","size":6*1024**3},headers=self.h);self.assertEqual(r.status_code,400)
        rec=self.start(1);url="/api/uploads/"+rec["id"]
        self.assertEqual(self.c.post(url+"/sign",headers=self.h,json={"parts":[2]}).status_code,400)
        self.assertEqual(self.c.delete(url,headers=self.h).status_code,200)
        self.assertEqual(self.c.get(url).status_code,404)
    def test_permanent_note_and_cross_device(self):
        self.login()
        item_id="e"*32
        data={"id":item_id,"text":"Permanent text","keep":False}
        first=self.c.post("/api/note",json=data,headers=self.h).json()
        self.assertIsNone(first["expires"])
        self.assertEqual(self.c.post("/api/note",json=data,headers=self.h).json(),first)
        second=TestClient(module.app)
        self.assertEqual(second.post("/api/login",json={"password":PASSWORD},headers=self.h).status_code,200)
        rows=second.get("/api/inbox").json()
        self.assertEqual(rows["items"],[first])
        self.assertEqual(rows["storedBytes"],len(data["text"].encode("utf-8")))
        self.assertEqual(self.c.delete("/api/inbox/"+first["id"],headers=self.h).status_code,200)
        self.assertEqual(second.get("/api/inbox").json()["storedBytes"],0)
    def test_storage_video_and_keep_always(self):
        self.login()
        r=self.c.post("/api/uploads",json={"name":"my video.mp4","size":350*MIB,"keep":False},headers=self.h)
        self.assertEqual(r.status_code,200)
        rec=r.json()
        self.fill(rec)
        result=self.c.post("/api/uploads/"+rec["id"]+"/complete",headers=self.h).json()
        self.assertIsNone(result["expires"])
        self.assertEqual(self.c.get("/api/inbox").json()["storedBytes"],350*MIB)
        self.c.delete("/api/inbox/"+rec["id"],headers=self.h)
        self.assertEqual(self.c.get("/api/inbox").json()["storedBytes"],0)
    def test_full_file_not_sent_to_app(self):
        self.login()
        self.assertEqual(self.c.post("/api/uploads",content=b"x"*140000,headers=self.h).status_code,413)

class PureTests(unittest.TestCase):
    def test_parts(self):
        self.assertEqual(part_size(100*MIB),8*MIB)
        self.assertEqual(validate_parts([{"PartNumber":1,"Size":1,"ETag":"e"}],1,8*MIB),[{"PartNumber":1,"ETag":"e"}])
        with self.assertRaises(ValueError):validate_parts([{"PartNumber":1,"Size":2,"ETag":"e"}],1,8*MIB)
        with self.assertRaises(ValueError):validate_parts([],100*MIB,8*MIB)
    def test_names(self):
        self.assertEqual(safe_name("../folder/data.txt"),"data.txt")
        self.assertNotIn("\r",disposition("test\r\n.apk"))
        with self.assertRaises(ValueError):safe_name("..")
    def test_token_and_password(self):
        secret=ENV["APP_SECRET"];self.assertTrue(verify_password(PASSWORD,ENV["SPACE_PASSWORD_HASH"]))
        self.assertFalse(verify_password("bad",ENV["SPACE_PASSWORD_HASH"]))
        token=make_token(secret,"share",{"id":"a"*32},time.time()+100)
        self.assertEqual(read_token(secret,token,"share")["id"],"a"*32)
        self.assertIsNone(read_token(secret,token,"session"))
        self.assertIsNone(read_token(secret,token+"x","share"))
        self.assertIsNone(read_token(secret,make_token(secret,"share",{},time.time()-1),"share"))

if __name__=="__main__":unittest.main()
