import os
import time
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
import app as module
from test_api import FakeStore, ENV,PASSWORD

class UpgradeSafetyTests(unittest.TestCase):
    def setUp(self):
        self.fake=FakeStore()
        self.env=patch.dict(os.environ,ENV)
        self.env.start()
        self.mock=patch.object(module,"store",lambda:self.fake)
        self.mock.start()
        self.c=TestClient(module.app)
        s=self.c.post("/api/login",json={"password":PASSWORD},headers={"Origin":"http://testserver","X-Chati":"1"})
        self.h={"Origin":"http://testserver","X-Chati":"1","X-CSRF":s.json()["csrf"]}
        self.id="a"*32
        self.md="inbox/keep/"+self.id+".json"
        self.key="files/keep/"+self.id
        self.md_old={"id":self.id,"name":"Important-old.pdf","size":123456,"text":"","created":time.time()-86400,"key":self.key,"keep":True,"expires":None,"legacy_field":"retain"}
        self.fake.put_json(self.md,self.md_old)
        self.fake.files[self.key]=123456
    def tearDown(self):
        self.mock.stop();self.env.stop()
    def test_existing_items_survive_listing_and_archive_restore(self):
        self.assertEqual(self.c.get("/api/inbox").json()["items"][0]["name"],"Important-old.pdf")
        url="/api/inbox/"+self.id
        self.assertEqual(self.c.patch(url,json={"archived":True},headers=self.h).status_code,200)
        self.assertEqual(self.fake.files,{self.key:123456})
        row=self.fake.get_json(self.md)
        self.assertEqual(row["legacy_field"],"retain")
        self.assertEqual({k:row[k] for k in self.md_old},self.md_old)
        self.assertTrue(row["archived"])
        self.assertEqual(self.c.get("/api/download/"+self.id,follow_redirects=False).status_code,303)
        self.assertEqual(self.c.patch(url,json={"archived":False},headers=self.h).status_code,200)
        self.assertFalse(self.fake.get_json(self.md)["archived"])
        self.assertEqual(self.c.patch(url,json={"name":"Renamed.pdf"},headers=self.h).status_code,200)
        row=self.fake.get_json(self.md)
        self.assertEqual(row["display_name"],"Renamed.pdf")
        self.assertEqual(row["name"],self.md_old["name"])
        self.assertEqual(row["key"],self.key)
        self.assertEqual(self.fake.files,{self.key:123456})
        self.assertEqual(self.c.patch(url,json={"key":"files/keep/other"},headers=self.h).status_code,400)
        self.assertEqual(self.c.patch(url,json={"archived":True}).status_code,403)
    def test_note_edit_keeps_identity_and_date(self):
        note=self.c.post("/api/note",json={"title":"Old note","text":"old content"},headers=self.h).json()
        old_id=note["id"];old_date=note["created"]
        result=self.c.patch("/api/inbox/"+old_id,json={"title":"Edited","text":"new content","archived":True},headers=self.h)
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json()["id"],old_id)
        self.assertEqual(result.json()["created"],old_date)
        self.assertEqual(result.json()["text"],"new content")
        self.assertEqual(self.fake.files,{self.key:123456})
    def test_repeated_upload_completion_preserves_metadata(self):
        pending={"id":self.id,"name":self.md_old["name"],"size":123456,"created":time.time(),"key":self.key,"keep":True,"text":"","chunk":8*1024**2,"upload_id":"test"}
        self.fake.put_json("pending/"+self.id+".json",pending)
        self.c.patch("/api/inbox/"+self.id,json={"archived":True,"name":"Renamed.pdf"},headers=self.h)
        r=self.c.post("/api/uploads/"+self.id+"/complete",headers=self.h)
        self.assertEqual(r.status_code,200)
        self.assertTrue(r.json()["archived"])
        self.assertEqual(r.json()["display_name"],"Renamed.pdf")
        self.assertEqual(self.fake.files,{self.key:123456})
    def test_production_markup(self):
        r=self.c.get("/")
        self.assertEqual(r.status_code,200)
        self.assertIn("chati-ocean-text-refined",r.text)
        self.assertNotIn("Replay opening",r.text)
        self.assertIn("script-src 'self'",r.headers["Content-Security-Policy"])
        for page in ["app.js","intro.js","style.css","fonts/manrope-700.woff","dm-sans-400.woff","coast-island.webp","crystal-icons.js","live-model.js"]:
            self.assertEqual(self.c.get("/assets/"+page).status_code,200)
