import unittest
import os
import time
from unittest.mock import patch
from fastapi.testclient import TestClient
from test_api import FakeStore, ENV, PASSWORD
import app as module
from security import make_token

HEADERS={"Origin":"http://testserver","X-Chati":"1"}

class LockTests(unittest.TestCase):
    def setUp(self):
        self.store=FakeStore()
        self.env=patch.dict(os.environ,ENV)
        self.env.start()
        self.mock=patch.object(module,"store",lambda:self.store)
        self.mock.start()
        self.pc=TestClient(module.app)
    def tearDown(self):
        self.mock.stop()
        self.env.stop()
    def login(self,client=None,password=PASSWORD):
        client=client or self.pc
        r=client.post("/api/login",json={"password":password},headers=HEADERS)
        self.assertEqual(r.status_code,200,r.text)
        return {**HEADERS,"X-CSRF":r.json()["csrf"]}
    def test_anonymous_and_legacy_cookie(self):
        legacy=make_token(ENV["APP_SECRET"],"session",{"csrf":"old"},time.time()+3600)
        self.pc.cookies.set(module.LEGACY_COOKIE,legacy)
        self.assertFalse(self.pc.get("/api/session").json()["signedIn"])
        for method,path in [("GET","/api/inbox"),("POST","/api/note"),("GET","/api/download/"+"a"*32),("POST","/api/uploads"),("PATCH","/api/inbox/"+"a"*32),("POST","/api/share/"+"a"*32),("GET","/api/uploads/"+"a"*32)]:
            r=self.pc.request(method,path,headers=HEADERS,json={} if method!="GET" else None)
            self.assertEqual(r.status_code,401,path)
    def test_session_lease_passive_reads_and_renewal(self):
        h=self.login()
        t=time.time()
        with patch.object(module.time,"time",return_value=t+100):
            old=self.pc.get("/api/session").json()["expiresAt"]
            self.assertEqual(self.pc.get("/api/inbox").status_code,200)
            self.assertEqual(self.pc.get("/api/session").json()["expiresAt"],old)
            r=self.pc.post("/api/session/activity",headers=h)
            self.assertGreater(r.json()["expiresAt"],old)
        with patch.object(module.time,"time",return_value=t+401):
            self.assertEqual(self.pc.get("/api/inbox").status_code,401)
    def test_logout_revokes_replayed_cookie_and_other_device_survives(self):
        h=self.login()
        token=self.pc.cookies.get(module.COOKIE)
        phone=TestClient(module.app);self.login(phone)
        self.assertEqual(self.pc.post("/api/logout",headers=h).status_code,200)
        replay=TestClient(module.app);replay.cookies.set(module.COOKIE,token)
        self.assertEqual(replay.get("/api/inbox").status_code,401)
        self.assertEqual(phone.get("/api/inbox").status_code,200)
        self.login()
        self.assertEqual(self.pc.get("/api/inbox").status_code,200)
    def test_wrong_password_throttled(self):
        with patch.object(module.time,"time",return_value=1800000010):
            for i in range(5):
                self.assertEqual(self.pc.post("/api/login",json={"password":"999917"},headers=HEADERS).status_code,401)
            self.assertEqual(self.pc.post("/api/login",json={"password":PASSWORD},headers=HEADERS).status_code,429)
        with patch.object(module.time,"time",return_value=1800000910):self.login()
    def test_new_secret_overrides_old_and_invalidates_sessions(self):
        self.login()
        with patch.dict(os.environ,{"SPACE_PASSWORD":"381752"}):
            self.assertEqual(self.pc.get("/api/inbox").status_code,401)
            self.assertEqual(self.pc.post("/api/login",json={"password":PASSWORD},headers=HEADERS).status_code,401)
            self.login(password="381752")
            self.assertEqual(self.pc.get("/api/inbox").status_code,200)
    def test_configuration_failure_closed(self):
        with patch.dict(os.environ,{"SPACE_PASSWORD":""}):
            self.assertEqual(self.pc.get("/api/inbox").status_code,503)

    def test_pin_format_and_leading_zero(self):
        for malformed in ("12345","1234567","abcdef","１２３４５６",123456):
            self.assertEqual(self.pc.post("/api/login",json={"password":malformed},headers=HEADERS).status_code,400)
        with patch.dict(os.environ,{"SPACE_PASSWORD":"001273"}):
            self.login(password="001273")
            self.assertEqual(self.pc.get("/api/inbox").status_code,200)

    def test_global_limit_survives_multiple_networks(self):
        with patch.dict(os.environ,{"VERCEL":"1"}),patch.object(module.time,"time",return_value=1800000010):
            for i in range(10):
                r=self.pc.post("/api/login",json={"password":"999917"},headers={**HEADERS,"x-vercel-forwarded-for":f"192.0.2.{i+1}"})
                self.assertEqual(r.status_code,401)
            r=self.pc.post("/api/login",json={"password":PASSWORD},headers={**HEADERS,"x-vercel-forwarded-for":"192.0.2.99"})
            self.assertEqual(r.status_code,429)

    def test_single_use_setup_and_persistence(self):
        import hashlib
        token="T"*43
        with patch.dict(os.environ,{"SPACE_PASSWORD":"short"}),patch.object(module,"PIN_SETUP_HASH",hashlib.sha256(token.encode()).hexdigest()),patch.object(module,"PIN_SETUP_EXPIRES",time.time()+600):
            self.assertEqual(self.pc.get("/api/inbox").status_code,503)
            self.assertEqual(self.pc.post("/api/pin/setup",json={"token":"X"*43,"pin":"748291"},headers=HEADERS).status_code,403)
            self.assertEqual(self.pc.post("/api/pin/setup",json={"token":token,"pin":"bad"},headers=HEADERS).status_code,400)
            self.assertEqual(self.pc.post("/api/pin/setup",json={"token":token,"pin":"748291"},headers=HEADERS).status_code,200)
            record=self.store.get_json(module.PIN_CONFIG_KEY)
            self.assertTrue(record["hash"].startswith("scrypt:"))
            self.assertNotIn("748291",str(record))
            self.assertEqual(self.pc.get("/api/inbox").status_code,200)
            self.assertEqual(self.pc.post("/api/pin/setup",json={"token":token,"pin":"751293"},headers=HEADERS).status_code,409)
            other=TestClient(module.app);self.login(other,password="748291")
            self.assertEqual(other.get("/api/inbox").status_code,200)

    def test_expired_setup_link(self):
        import hashlib
        token="T"*43
        with patch.dict(os.environ,{"SPACE_PASSWORD":""}),patch.object(module,"PIN_SETUP_HASH",hashlib.sha256(token.encode()).hexdigest()),patch.object(module,"PIN_SETUP_EXPIRES",time.time()-1):
            self.assertEqual(self.pc.post("/api/pin/setup",json={"token":token,"pin":"748291"},headers=HEADERS).status_code,403)
            self.assertIsNone(self.store.get_json(module.PIN_CONFIG_KEY))

    def test_correct_pin_can_be_reentered_repeatedly_without_throttle(self):
        with patch.object(module.time,"time",return_value=1800000010):
            for i in range(12):
                headers=self.login()
                self.assertEqual(self.pc.post("/api/logout",headers=headers).status_code,200)
            for i in range(5):
                self.assertEqual(self.pc.post("/api/login",json={"password":"999917"},headers=HEADERS).status_code,401)
            self.assertEqual(self.pc.post("/api/login",json={"password":PASSWORD},headers=HEADERS).status_code,429)

    def test_logout_revokes_without_overwriting_newer_cookie(self):
        headers=self.login()
        response=self.pc.post("/api/logout",headers=headers)
        self.assertEqual(response.status_code,200)
        self.assertNotIn("set-cookie",response.headers)
        self.assertFalse(self.pc.get("/api/session").json()["signedIn"])
