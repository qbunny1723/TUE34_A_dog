# -*- coding: utf-8 -*-
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from rules import Game, RuleError, can_play, make_deck, COLORS  # noqa: E402


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def ids(g, seat, spec):
    """找手牌中符合 spec（例如 '紅5'、'變色'）的牌號。"""
    col, val = ("黑", spec) if spec in ("變色", "+4") else (spec[0], spec[1:])
    for c in g.hands[seat]:
        if c["color"] == col and c["value"] == val:
            return c["id"]
    raise AssertionError("找不到 " + spec)


def mk(hands=None, start="藍5", deck_top=(), humans=4, **kw):
    rig = {"hands": hands or [[], [], [], []], "start": start, "deck_top": list(deck_top)}
    kw.setdefault("clock", Clock())
    return Game(humans=humans, seed=7, rig=rig, ai_delay=0, bark_grace=3.0, **kw)


class DeckTests(unittest.TestCase):
    def test_deck_composition(self):
        d = make_deck()
        self.assertEqual(len(d), 108)
        self.assertEqual(sum(1 for c in d if c["kind"] == "wild4"), 4)
        self.assertEqual(sum(1 for c in d if c["color"] == "紅" and c["value"] == "0"), 1)
        self.assertEqual(sum(1 for c in d if c["color"] == "紅" and c["value"] == "7"), 2)

    def test_initial_state(self):
        for seed in range(30):
            g = Game(seed=seed)
            self.assertEqual([len(h) for h in g.hands], [7, 7, 7, 7])
            self.assertEqual(g.top["kind"], "num")
            self.assertEqual(g.color, g.top["color"])
            self.assertEqual((g.current, g.direction, g.over), (0, 1, False))
            self.assertEqual(len(g.deck), 108 - 28 - 1)
            self.assertEqual(g.total_cards(), 108)

    def test_can_play(self):
        top = {"color": "藍", "value": "5"}
        self.assertTrue(can_play({"color": "藍", "value": "9"}, top, "藍"))
        self.assertTrue(can_play({"color": "紅", "value": "5"}, top, "藍"))
        self.assertFalse(can_play({"color": "紅", "value": "6"}, top, "藍"))
        self.assertTrue(can_play({"color": "黑", "value": "+4"}, top, "藍"))
        # 變色後：只看指定顏色
        self.assertTrue(can_play({"color": "綠", "value": "3"}, {"color": "黑", "value": "變色"}, "綠"))
        self.assertFalse(can_play({"color": "紅", "value": "3"}, {"color": "黑", "value": "變色"}, "綠"))


class TurnTests(unittest.TestCase):
    def test_illegal_card_rejected(self):
        g = mk([["紅6"], [], [], []])
        with self.assertRaises(RuleError):
            g.act(0, {"type": "play", "card_id": ids(g, 0, "紅6")})
        self.assertEqual(g.version, 0)

    def test_not_your_turn(self):
        g = mk([[], ["藍1"], [], []])
        with self.assertRaises(RuleError) as cm:
            g.act(1, {"type": "play", "card_id": ids(g, 1, "藍1")})
        self.assertEqual(cm.exception.code, "not_your_turn")

    def test_skip(self):
        g = mk([["藍禁止"], [], [], []])
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍禁止")})
        self.assertEqual(g.current, 2)

    def test_reverse(self):
        g = mk([["藍迴轉"], [], [], []])
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍迴轉")})
        self.assertEqual((g.direction, g.current), (-1, 3))

    def test_draw2_no_stack(self):
        g = mk([["藍+2"], ["紅+2"], [], []])
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍+2")})
        self.assertEqual(len(g.hands[1]), 9)
        self.assertEqual(g.current, 2)  # 下一位立即罰抽並跳過，沒有疊加的機會

    def test_wild4_any_time_and_needs_color(self):
        g = mk([["+4", "藍1"], [], [], []])  # 手上有同色牌也能出 +4（程式無限制）
        cid = ids(g, 0, "+4")
        with self.assertRaises(RuleError) as cm:
            g.act(0, {"type": "play", "card_id": cid})
        self.assertEqual(cm.exception.code, "need_color")
        g.act(0, {"type": "play", "card_id": cid, "color": "綠"})
        self.assertEqual((g.color, len(g.hands[1]), g.current), ("綠", 11, 2))

    def test_wild_color(self):
        g = mk([["變色"], [], [], []])
        g.act(0, {"type": "play", "card_id": ids(g, 0, "變色"), "color": "黃"})
        self.assertEqual((g.color, g.current), ("黃", 1))

    def test_reverse_then_skip_wraps(self):
        g = mk([["藍迴轉"], [], [], ["藍禁止"]])
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍迴轉")})
        g.act(3, {"type": "play", "card_id": ids(g, 3, "藍禁止")})
        self.assertEqual(g.current, 1)  # 3 → (跳過 2) → 1


class DrawTests(unittest.TestCase):
    def test_draw_then_play_directly(self):
        # 驗收：沒合法牌，抽一張可出 → 能直接打出
        g = mk([["紅1", "紅2", "紅3", "紅4", "紅6", "紅7", "紅8"], [], [], []], deck_top=["藍9"])
        self.assertEqual(g.legal_ids(0), [])
        g.act(0, {"type": "draw"})
        self.assertEqual(g.current, 0)
        self.assertIsNotNone(g.pending)
        self.assertEqual(g.legal_ids(0), [g.pending["card_id"]])
        with self.assertRaises(RuleError):
            g.act(0, {"type": "draw"})        # 不能再抽
        with self.assertRaises(RuleError):
            g.act(0, {"type": "play", "card_id": ids(g, 0, "紅1")})  # 只能決定剛抽的
        g.act(0, {"type": "play_drawn"})
        self.assertEqual((g.top["value"], g.current, len(g.hands[0])), ("9", 1, 7))

    def test_draw_keep(self):
        g = mk([[], [], [], []], deck_top=["藍9"])
        g.act(0, {"type": "draw"})
        g.act(0, {"type": "keep"})
        self.assertEqual((g.current, len(g.hands[0])), (1, 8))

    def test_draw_unplayable_passes(self):
        g = mk([["紅1"], [], [], []], deck_top=["紅2"])
        g.act(0, {"type": "draw"})
        self.assertEqual((g.current, g.pending), (1, None))

    def test_reshuffle_keeps_total(self):
        g = mk()
        g.discard = g.discard + [g.deck.pop() for _ in range(len(g.deck))]
        top = g.top
        g.act(0, {"type": "draw"})
        self.assertIs(g.top, top)
        self.assertEqual(g.total_cards(), 108)

    def test_empty_deck_passes(self):
        g = mk()
        g.hands[1] += g.deck
        g.deck = []
        g.act(0, {"type": "draw"})
        self.assertEqual(g.current, 1)
        self.assertEqual(g.total_cards(), 108)


class BarkTests(unittest.TestCase):
    def two_left(self):
        g = mk([["藍1", "藍2"] + ["紅%d" % i for i in (1, 2, 3, 4, 6)], [], [], []])
        g.hands[0] = g.hands[0][:2]
        return g

    def test_bark_safe(self):
        g = self.two_left()
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        self.assertEqual(g.bark["owner"], 0)
        with self.assertRaises(RuleError):
            g.act(1, {"type": "bark"})
        g.act(0, {"type": "bark"})
        self.assertIsNone(g.bark)
        with self.assertRaises(RuleError):
            g.act(2, {"type": "catch"})

    def test_catch_penalty_only_once(self):
        g = self.two_left()
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        with self.assertRaises(RuleError):
            g.act(0, {"type": "catch"})       # 不能抓自己
        g.act(2, {"type": "catch"})           # 非下一位的其他玩家也能抓
        self.assertEqual(len(g.hands[0]), 3)
        with self.assertRaises(RuleError):
            g.act(1, {"type": "catch"})       # 第二次抓包無效
        with self.assertRaises(RuleError):
            g.act(0, {"type": "bark"})        # 被抓後喊汪也無效
        self.assertEqual(len(g.hands[0]), 3)

    def test_window_closes_on_next_action(self):
        g = self.two_left()
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        g.act(1, {"type": "draw"})            # 下一位行動 → 截止
        self.assertIsNone(g.bark)
        with self.assertRaises(RuleError):
            g.act(2, {"type": "catch"})
        self.assertEqual(len(g.hands[0]), 1)

    def test_window_after_skip_closes_on_actual_next_actor(self):
        g = mk([["藍禁止", "藍2"], [], [], []])
        g.hands[0] = g.hands[0][:2]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍禁止")})
        self.assertEqual((g.current, g.bark["owner"]), (2, 0))
        g.act(1, {"type": "catch"})           # 被跳過的人仍可抓
        self.assertEqual(len(g.hands[0]), 3)

    def test_ai_waits_grace_and_catches(self):
        clk = Clock()
        g = mk([["藍1", "藍2"], [], [], []], humans=1, clock=clk, ai_catch_human=1.0)
        g.hands[0] = g.hands[0][:2]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        self.assertAlmostEqual(g.ai_wait(), 3.0)
        self.assertGreater(g.ai_step(), 0)    # 寬限內電腦不能動
        self.assertEqual(len(g.hands[0]), 1)
        clk.t += 3.01
        g.ai_step()
        self.assertEqual(len(g.hands[0]), 3)
        self.assertTrue(any(e["type"] == "catch" for e in g.events))

    def test_human_barks_in_time_ai_cannot_catch(self):
        clk = Clock()
        g = mk([["藍1", "藍2"], [], [], []], humans=1, clock=clk, ai_catch_human=1.0)
        g.hands[0] = g.hands[0][:2]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        clk.t += 1
        g.act(0, {"type": "bark"})
        self.assertEqual(g.ai_wait(), 0)
        g.ai_step()
        self.assertEqual(len(g.hands[0]), 1)

    def test_ai_forget_opens_window(self):
        g = mk([[], ["藍1", "藍2"], [], []], humans=1, ai_forget_rate=1.0)
        g.hands[1] = g.hands[1][:2]
        g.current = 1
        g.ai_step(force=True)
        self.assertEqual(g.bark["owner"], 1)
        g2 = mk([[], ["藍1", "藍2"], [], []], humans=1, ai_forget_rate=0.0)
        g2.hands[1] = g2.hands[1][:2]
        g2.current = 1
        g2.ai_step(force=True)
        self.assertIsNone(g2.bark)


class EndTests(unittest.TestCase):
    def test_last_action_card_not_executed(self):
        g = mk([["藍+2"], [], [], []], places=1)
        g.hands[0] = g.hands[0][:1]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍+2")})
        self.assertTrue(g.over)
        self.assertEqual(g.winner, 0)
        self.assertEqual(len(g.hands[1]), 7)  # 先判勝，+2 不執行
        self.assertEqual(g.ranking()[0]["seat"], 0)

    def test_no_actions_after_over(self):
        g = mk([["藍1"], ["藍2"], [], []], places=1)
        g.hands[0] = g.hands[0][:1]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        for seat, a in ((1, {"type": "play", "card_id": ids(g, 1, "藍2")}), (1, {"type": "draw"}),
                        (0, {"type": "bark"}), (2, {"type": "catch"})):
            with self.assertRaises(RuleError) as cm:
                g.act(seat, a)
            self.assertEqual(cm.exception.code, "over")

    def test_full_random_games_ai_only(self):
        for seed in range(15):
            g = Game(humans=1, seed=seed, ai_delay=0, bark_grace=0)
            g.seats[0]["human"] = False   # 讓四家都由電腦自動玩
            steps = 0
            while not g.over and steps < 3000:
                g.ai_step(force=True)
                steps += 1
                self.assertEqual(g.total_cards(), 108)
                self.assertIn(g.color, COLORS)
            self.assertTrue(g.over, "seed %d 沒有結束" % seed)
            self.assertEqual(len(g.finished), 3)                     # 預設打到前三名
            self.assertTrue(all(len(g.hands[s]) == 0 for s in g.finished))
            self.assertEqual(g.winner, g.finished[0])
            self.assertEqual([r["seat"] for r in g.ranking()[:3]], g.finished)

    def test_play_on_after_first_finisher(self):
        """第一名出完不結束：跳過已出完的座位，直到第 3 名出完才結束，前三名上頒獎台。"""
        g = mk([["藍1"], ["藍2"], ["藍3"], ["藍4"]])
        for s in range(4):
            g.hands[s] = g.hands[s][:1]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        self.assertFalse(g.over)
        self.assertEqual((g.finished, g.winner, g.current), ([0], 0, 1))
        self.assertEqual(g.legal_ids(0), [])
        g.act(1, {"type": "play", "card_id": ids(g, 1, "藍2")})
        self.assertFalse(g.over)
        self.assertEqual(g.current, 2)
        g.act(2, {"type": "play", "card_id": ids(g, 2, "藍3")})
        self.assertTrue(g.over)
        self.assertEqual(g.view()["podium"], [0, 1, 2])
        self.assertEqual([r["rank"] for r in g.ranking()], [1, 2, 3, 4])
        self.assertEqual(g.events[-1]["type"], "win")
        self.assertEqual([e["place"] for e in g.events if e["type"] == "finish"], [1, 2, 3])

    def test_finished_seat_is_skipped(self):
        g = mk([["藍1"], ["藍禁止"], [], []])
        g.hands[0] = g.hands[0][:1]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})   # 座位1 出完，換座位2
        self.assertEqual(g.current, 1)
        g.direction = -1                                        # 逆時針時下一位本該是座位1，要跳過
        g.act(1, {"type": "play", "card_id": ids(g, 1, "藍禁止")})
        self.assertEqual(g.current, 2)                          # 逆時針：座位1 已出完跳過 → 座位4 被禁止 → 輪到座位3



class ViewTests(unittest.TestCase):
    def test_view_crops_private_info(self):
        g = Game(humans=2, seed=3)
        v = g.view(0)
        self.assertEqual(len(v["me"]["hand"]), 7)
        self.assertNotIn("hand", v["seats"][1])
        other_ids = {c["id"] for c in g.hands[1]}
        import json
        txt = json.dumps(v)
        self.assertFalse(any('"id": %d,' % i in txt or '"id": %d}' % i in txt for i in other_ids - {g.top["id"]}))
        pub = g.view(None)
        self.assertIsNone(pub["me"])

    def test_events_since(self):
        g = mk([["藍1"], [], [], []])
        n = g.view()["last_seq"]
        g.act(0, {"type": "play", "card_id": ids(g, 0, "藍1")})
        ev = g.view(since=n)["events"]
        self.assertEqual([e["type"] for e in ev], ["play", "turn"])


if __name__ == "__main__":
    unittest.main()
