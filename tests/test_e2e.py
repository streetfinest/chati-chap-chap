import hashlib
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from fastapi import Request
from fastapi.responses import Response
import app as module
from test_api import FakeStore,ENV,PASSWORD
from storage import MIB

class ByteStore(FakeStore):
    def __init__(self):
        super().__init__()
        self.blobs={}
        self.chunks={}
    def sign_part(self,key,uid,n):
        return f"http://testserver/test-put/{uid}/{n}"
    def complete(self,key,uid,parts):
        self.blobs[key]=b"".join(self.chunks.pop((uid,p["PartNumber"])) for p in parts)
        super().complete(key,uid,parts)
    def sign_get(self,key,seconds=900):
        return "http://testserver/test-get/"+key
    def delete(self,key):
        super().delete(key)
        self.blobs.pop(key,None)

class TransferE2E(unittest.TestCase):
    def test_actual_bytes_two_devices_resume_download_and_delete(self):
        import os
        backend=ByteStore()
        with patch.dict(os.environ,ENV),patch.object(module,"store",lambda:backend):
            @module.app.put("/test-put/{uid}/{n}")
            async def put(uid:str,n:int,request:Request):
                data=await request.body()
                backend.chunks[(uid,n)]=data
                upload=backend.uploads[uid]
                upload["parts"]=[p for p in upload["parts"] if p["PartNumber"]!=n]+[{"PartNumber":n,"Size":len(data),"ETag":hashlib.sha256(data).hexdigest()}]
                return Response()
            @module.app.get("/test-get/{key:path}")
            def get(key:str):
                return Response(backend.blobs[key],media_type="application/octet-stream",headers={"Content-Disposition":"attachment; filename=test.mp4"})
            pc,phone=TestClient(module.app),TestClient(module.app)
            def sign(client):
                headers={"Origin":"http://testserver","X-Chati":"1"}
                result=client.post("/api/login",json={"password":PASSWORD},headers=headers)
                self.assertEqual(result.status_code,200)
                headers["X-CSRF"]=result.json()["csrf"]
                return headers
            h=sign(pc);phone_h=sign(phone)
            payload=bytes(range(256))*69633
            rec=pc.post("/api/uploads",headers=h,json={"name":"test.mp4","size":len(payload)}).json()
            path="/api/uploads/"+rec["id"]
            self.assertEqual(rec["chunk"],8*MIB)
            urls=pc.post(path+"/sign",headers=h,json={"parts":[1,2,3]}).json()["urls"]
            self.assertEqual(pc.put(urls["1"],content=payload[:8*MIB]).status_code,200)
            self.assertEqual(pc.get(path).json()["parts"],[1])
            self.assertEqual(phone.get("/api/inbox").json()["items"],[])
            self.assertEqual(pc.post(path+"/complete",headers=h).status_code,409)
            for n in (2,3):
                self.assertEqual(pc.put(urls[str(n)],content=payload[(n-1)*8*MIB:n*8*MIB]).status_code,200)
            self.assertEqual(pc.post(path+"/complete",headers=h).status_code,200)
            received=phone.get("/api/download/"+rec["id"])
            self.assertEqual(hashlib.sha256(received.content).digest(),hashlib.sha256(payload).digest())
            self.assertEqual(phone.get("/api/inbox").json()["storedBytes"],len(payload))
            self.assertEqual(phone.delete("/api/inbox/"+rec["id"],headers=phone_h).status_code,200)
            self.assertEqual(pc.get("/api/inbox").json()["items"],[])
            self.assertEqual(pc.get("/api/inbox").json()["storedBytes"],0)
