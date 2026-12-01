# -*- coding: utf-8 -*-
import json
import os
import sys
import unittest

os.environ["WOOF_TEST"] = "1"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import app as appmod  # noqa: E402


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()

    def new(self, **kw):
        body = {"humans": 2, "seed": 5, "ai_delay": 0, "bark_grace": 0}
        body.update(kw)
        r = self.c.post("/api/test/new", json=body)
        self.assertEqual(r.status_code, 200)
        return r.get_json()

    def state(self, gid, tok=None):
        q = "/api/state?game=%s" % gid + ("&token=%s" % tok if tok else "")
        return self.c.get(q).get_json()["state"]

    def peek(self, gid):
        return self.c.get("/api/test/peek?game=" + gid).get_json()

    def test_index_and_rules(self):
        r = self.c.get("/")
        self.assertEqual(r.status_code, 200)
        html = r.get_data(as_text=True)
        self.assertIn("汪汪出牌", html)
        self.assertNotIn("UNO", html.upper())
        notes = self.c.get("/api/rules").get_json()["notes"]
        self.assertGreaterEqual(len(notes), 5)

    def test_new_public_game(self):
        d = self.c.post("/api/new", json={"humans": 1}).get_json()
        self.assertEqual(list(d["tokens"].keys()), ["0"])
        self.assertIsNone(d["state"]["me"])
        self.assertEqual([s["count"] for s in d["state"]["seats"]], [7, 7, 7, 7])

    def test_token_cropping(self):
        d = self.new()
        gid, t = d["game"], d["tokens"]
        hands = self.peek(gid)["hands"]
        s0 = self.state(gid, t["0"])
        self.assertEqual({c["id"] for c in s0["me"]["hand"]}, {c["id"] for c in hands[0]})
        txt = json.dumps(s0)
        for c in hands[1] + hands[2]:
            self.assertNotIn('"id": %d,' % c["id"], txt.replace('"id":%d,' % c["id"], ''))
        pub = self.state(gid)
        self.assertIsNone(pub["me"])
        self.assertNotIn("hand", json.dumps(pub["seats"]))
        r = self.c.get("/api/state?game=%s&token=bad" % gid)
        self.assertEqual(r.status_code, 403)

    def test_wrong_token_and_stale_and_duplicate(self):
        d = self.new(rig={"hands": [["藍1"], [], [], []], "start": "藍5"})
        gid, t = d["game"], d["tokens"]
        s = self.state(gid, t["0"])
        cid = next(c["id"] for c in s["me"]["hand"] if c["color"] == "藍" and c["value"] == "1")
        # 第 2 席拿自己的 token 想出牌 → 不是他的回合
        r = self.c.post("/api/action", json={"game": gid, "token": t["1"], "version": s["version"], "type": "draw"})
        self.assertEqual(r.status_code, 409)
        r = self.c.post("/api/action", json={"game": gid, "token": "x", "version": s["version"], "type": "draw"})
        self.assertEqual(r.status_code, 403)
        body = {"game": gid, "token": t["0"], "version": s["version"], "type": "play", "card_id": cid, "action_id": "a1"}
        r1 = self.c.post("/api/action", json=body)
        self.assertEqual(r1.status_code, 200)
        r2 = self.c.post("/api/action", json=body)  # 重送同一動作
        self.assertTrue(r2.get_json().get("duplicate"))
        body["action_id"] = "a2"
        r3 = self.c.post("/api/action", json=body)  # 過時版本
        self.assertEqual(r3.status_code, 409)
        self.assertEqual(r3.get_json()["code"], "stale")
        self.assertEqual(self.peek(gid)["version"], 1)
        self.assertEqual(len(self.peek(gid)["hands"][0]), 6)

    def test_finished_game_rejects_play(self):
        d = self.new(rig={"hands": [["藍1"], ["藍2"], [], []], "start": "藍5"}, places=1)
        gid, t = d["game"], d["tokens"]
        g = appmod.GAMES[gid]
        g.hands[0] = g.hands[0][:1]
        s = self.state(gid, t["0"])
        r = self.c.post("/api/action", json={"game": gid, "token": t["0"], "version": s["version"],
                                             "type": "play", "card_id": s["me"]["hand"][0]["id"]})
        st = r.get_json()["state"]
        self.assertTrue(st["over"])
        self.assertEqual(st["winner"], 0)
        s1 = self.state(gid, t["1"])
        r = self.c.post("/api/action", json={"game": gid, "token": t["1"], "version": s1["version"],
                                             "type": "play", "card_id": s1["me"]["hand"][0]["id"]})
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.get_json()["code"], "over")
        r = self.c.post("/api/ai_step", json={"game": gid, "version": s1["version"]})
        self.assertEqual(r.status_code, 409)

    def test_catch_via_api_once(self):
        d = self.new(rig={"hands": [["藍1", "藍2"], [], [], []], "start": "藍5"})
        gid, t = d["game"], d["tokens"]
        appmod.GAMES[gid].hands[0] = appmod.GAMES[gid].hands[0][:2]
        s = self.state(gid, t["0"])
        cid = s["me"]["hand"][0]["id"]
        st = self.c.post("/api/action", json={"game": gid, "token": t["0"], "version": s["version"],
                                              "type": "play", "card_id": cid}).get_json()["state"]
        self.assertEqual(st["bark"]["owner"], 0)
        r = self.c.post("/api/action", json={"game": gid, "token": t["1"], "version": st["version"], "type": "catch"})
        self.assertEqual(r.status_code, 200)
        v = r.get_json()["state"]["version"]
        r = self.c.post("/api/action", json={"game": gid, "token": t["1"], "version": v, "type": "catch"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(len(self.peek(gid)["hands"][0]), 3)

    def test_ai_step_waits_and_restart(self):
        d = self.new(humans=1, ai_delay=5)
        gid, t = d["game"], d["tokens"]
        g = appmod.GAMES[gid]
        g.current = 1
        r = self.c.post("/api/ai_step", json={"game": gid, "version": g.version}).get_json()
        self.assertGreater(r["wait_ms"], 0)
        self.assertEqual(r["state"]["current"], 1)
        r = self.c.post("/api/restart", json={"game": gid}).get_json()
        self.assertNotEqual(r["game"], gid)
        s = r["state"]
        self.assertEqual(([x["count"] for x in s["seats"]], s["current"], s["direction"], s["over"]),
                         ([7, 7, 7, 7], 0, 1, False))
        self.assertEqual(s["deck_count"], 79)


if __name__ == "__main__":
    unittest.main()
