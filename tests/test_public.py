import os
import time
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
import app as module
from test_api import FakeStore,ENV,PASSWORD

ORIGIN={"Origin":"http://testserver","X-Chati":"1"}

class PublicTests(unittest.TestCase):
    def setUp(self):
        self.env=patch.dict(os.environ,{**ENV,"SPACE_ACCESS_MODE":"link","SPACE_LINK_KEY":"obsolete_private_link_setting"})
        self.env.start()
        self.fake=FakeStore()
        self.mock=patch.object(module,"store",lambda:self.fake)
        self.mock.start()
        self.pc=TestClient(module.app)
        self.phone=TestClient(module.app)
    def tearDown(self):
        self.mock.stop()
        self.env.stop()
    def open_workspace(self,client):
        response=client.post("/api/login",json={"password":PASSWORD},headers=ORIGIN)
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.json()["accessMode"],"password")
        self.assertTrue(response.json()["signedIn"])
        self.assertIn("HttpOnly",response.headers.get("set-cookie",""))
        return {**ORIGIN,"X-CSRF":response.json()["csrf"]}
    def test_password_required(self):
        self.assertEqual(self.pc.get("/").status_code,200)
        self.assertNotIn(b'id="login-form"',self.pc.get("/").content)
        self.assertEqual(self.pc.get("/api/inbox").status_code,401)
        headers=self.open_workspace(self.pc)
        self.assertEqual(self.pc.get("/api/inbox").status_code,200)
        self.assertEqual(self.pc.post("/api/note",json={"text":"test"},headers=ORIGIN).status_code,403)
        self.assertEqual(self.pc.post("/api/note",json={"text":"test"},headers={**headers,"Origin":"https://other.example"}).status_code,403)
        self.assertEqual(self.pc.post("/api/note",json={"title":"Study notes","text":"hello"},headers=headers).status_code,200)
        self.open_workspace(self.phone)
        self.assertEqual(self.phone.get("/api/inbox").json()["items"][0]["title"],"Study notes")
    def test_previous_file_and_text_are_preserved(self):
        file_id="a"*32
        note_id="b"*32
        key="files/keep/"+file_id
        old_file={"id":file_id,"name":"old_document.pdf","text":"","size":8123,"created":time.time()-86400,"expires":None,"keep":True,"key":key}
        old_note={"id":note_id,"name":"","text":"Saved before V4","size":0,"created":time.time()-86400,"expires":None,"keep":True}
        self.fake.files[key]=8123
        self.fake.put_json("inbox/keep/"+file_id+".json",old_file)
        self.fake.put_json("inbox/keep/"+note_id+".json",old_note)
        keys_before=set(self.fake.rows)
        old_records={k:self.fake.get_json(k) for k in keys_before}
        self.open_workspace(self.pc)
        self.open_workspace(self.phone)
        rows=self.phone.get("/api/inbox").json()["items"]
        self.assertEqual({item["id"] for item in rows},{file_id,note_id})
        self.assertEqual(self.phone.get("/api/download/"+file_id,follow_redirects=False).status_code,303)
        self.assertEqual({k for k in self.fake.rows if not k.startswith("security/")},keys_before)
        self.assertEqual(self.fake.files[key],8123)
        for k in keys_before:self.assertEqual(self.fake.get_json(k),old_records[k])
    def test_note_title_idempotency(self):
        headers=self.open_workspace(self.pc)
        payload={"id":"c"*32,"title":"One","text":"hello"}
        a=self.pc.post("/api/note",json=payload,headers=headers)
        self.assertEqual(a.status_code,200)
        self.assertEqual(self.pc.post("/api/note",json=payload,headers=headers).json(),a.json())
        self.assertEqual(self.pc.post("/api/note",json={**payload,"title":"Changed"},headers=headers).status_code,409)
