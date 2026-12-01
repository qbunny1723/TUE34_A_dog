# -*- coding: utf-8 -*-
"""汪汪出牌（原組名：汪汪 UNO）規則核心。

規則來源（以程式為主）：
  * 第二週 wangwang-uno-flask/server.py（最新、最完整的程式版本）—— 主要依據
  * 第一週 main_tk.py / main.py —— 對照
  * 期中報告 AI報告.pdf 第 5 頁「遊戲流程」—— 抓包截止時點的文字依據
本檔不含任何 Flask / 畫面程式，可單獨測試。
"""
import random
import secrets
import time

COLORS = ["紅", "黃", "藍", "綠"]
KIND_LABEL = {"skip": "禁止", "reverse": "迴轉", "draw2": "+2", "wild": "變色", "wild4": "+4"}
HAND_SIZE = 7
DOG_NAMES = ["柴柴", "米格魯", "柯基", "臘腸"]

# 暫行設定（待組員確認，改這裡即可；README「規則差異／暫行假設」逐條說明）
RULE_VERSION = "汪汪出牌 3D 版 v2（依第二週 server.py；打到前三名）"
RULE_NOTES = [
    ("加二／加四可否疊", "不可疊：被罰的下一位立刻抽 2／4 張並跳過回合", "server.py apply_special()、main_tk.py apply_special_card()、main.py handle_draw_two() 三份程式一致"),
    ("加四使用限制", "無限制：任何時候都能出（變色牌亦同）", "三份程式的 can_play 都是黑牌一律可出"),
    ("名次", "第一個出完的狗不會結束遊戲：其他狗繼續打，直到第 2、3 名也出完（只剩 1 隻）才結束，前三名一起上頒獎台", "使用者 2026-11-25 指定；原作第一人出完即結束"),
    ("最後一張是功能牌", "手牌歸零立即完成（拿到名次），功能效果不執行（變色仍記下所選顏色）", "server.py commit_play() 與 main_tk.py play_card() 先判勝；main.py 會先執行效果，列為差異"),
    ("抓包截止", "下一位行動者（被跳過者不算）按下出牌或抽牌時截止；電腦至少等候 3 秒寬限，由伺服器計時", "期中報告 p.5「在下一位玩家出牌前」；server.py 於下一位行動時清除（_clear_missed_catch／ai_step）"),
    ("抓包懲罰", "罰抽 2 張，只罰一次，抓到後視窗關閉", "server.py catch_bark()；main.py apply_bark_penalty()"),
    ("有牌可出時能否抽牌", "可以（照程式）；抽到可出的牌可選擇立刻打出或留著", "server.py human_draw() 不檢查；報告寫「若無牌可出，須抽一張」，列為差異"),
    ("電腦行為", "電腦 30% 忘記喊汪；抓包機率：抓人類 60%、抓電腦 40%", "server.py commit_play()、ai_step()"),
]


def make_deck():
    """108 張：每色 0×1、1–9×2、禁止／迴轉／+2 各 2；變色、+4 各 4。"""
    cards = []
    for color in COLORS:
        cards.append({"color": color, "kind": "num", "value": "0"})
        for n in range(1, 10):
            cards += [{"color": color, "kind": "num", "value": str(n)} for _ in range(2)]
        for k in ("skip", "reverse", "draw2"):
            cards += [{"color": color, "kind": k, "value": KIND_LABEL[k]} for _ in range(2)]
    for k in ("wild", "wild4"):
        cards += [{"color": "黑", "kind": k, "value": KIND_LABEL[k]} for _ in range(4)]
    for i, c in enumerate(cards):
        c["id"] = i
    return cards


def parse_spec(spec):
    """'紅5'、'紅禁止'、'藍+2'、'變色'、'+4' → (color, value)"""
    if spec in ("變色", "+4"):
        return "黑", spec
    return spec[0], spec[1:]


def card_text(c):
    return c["value"] if c["color"] == "黑" else c["color"] + c["value"]


def can_play(card, top, color):
    """同色、同數字／同符號，或黑色萬用牌（變色、+4）一律可出。"""
    return card["color"] == "黑" or card["color"] == color or card["value"] == top["value"]


class RuleError(Exception):
    def __init__(self, message, code="illegal", status=400):
        super().__init__(message)
        self.code, self.status = code, status


class Game:
    def __init__(self, humans=1, names=None, seed=None, rig=None, clock=None,
                 ai_forget_rate=0.3, ai_catch_human=0.6, ai_catch_ai=0.4,
                 ai_delay=0.9, bark_grace=3.0, places=3):
        self.rng = random.Random(seed)
        self.clock = clock or time.monotonic
        self.ai_forget_rate, self.ai_catch_human, self.ai_catch_ai = ai_forget_rate, ai_catch_human, ai_catch_ai
        self.ai_delay, self.bark_grace = ai_delay, bark_grace
        self.places = max(1, min(3, int(places)))   # 打到幾名才結束（預設前三名）
        self.finished = []                           # 依出完順序的座位
        humans = max(1, min(4, int(humans)))
        names = list(names or [])
        self.seats = []
        for i in range(4):
            human = i < humans
            nm = (names[i] if i < len(names) and names[i] else None) or (
                ("玩家%d" % (i + 1)) if human else "電腦" + DOG_NAMES[i])
            self.seats.append({"seat": i, "name": str(nm)[:10], "human": human,
                               "style": "prick" if i % 2 == 0 else "floppy",
                               "token": secrets.token_hex(12) if human else None})
        self.events = []
        self.version = 0
        self.seen_actions = {}
        self._deal(rig)
        self.direction = 1
        self.current = 0
        self.pending = None      # {"seat", "card_id"} 抽到可出的牌，等待決定
        self.bark = None         # {"owner", "opened", "deadline"} 剩一張未喊汪的抓包視窗
        self.over = False
        self.winner = None
        self.turn_no = 1
        self.next_ai_at = self.clock() + self.ai_delay
        self._event("start", text="新局開始！起始牌 %s，由 %s 先出。" % (card_text(self.top), self.seats[0]["name"]),
                    card=self.top, color=self.color)

    # ---------- 牌堆 ----------
    def _deal(self, rig):
        deck = make_deck()
        if rig:
            pool = list(deck)

            def take(spec):
                col, val = parse_spec(spec)
                for c in pool:
                    if c["color"] == col and c["value"] == val:
                        pool.remove(c)
                        return c
                raise ValueError("牌序設定找不到：" + spec)
            hands = [[take(s) for s in h] for h in rig.get("hands", [[], [], [], []])]
            start = take(rig["start"]) if rig.get("start") else None
            top_cards = [take(s) for s in rig.get("deck_top", [])]
            self.rng.shuffle(pool)
            for h in hands:
                while len(h) < HAND_SIZE:
                    h.append(pool.pop())
            if start is None:
                i = next(i for i in range(len(pool) - 1, -1, -1) if pool[i]["kind"] == "num")
                start = pool.pop(i)
            self.deck = pool + list(reversed(top_cards))   # 末端是牌頂
            self.hands = hands
            self.discard = [start]
        else:
            self.rng.shuffle(deck)
            self.deck = deck
            self.discard = []
            self.hands = [[self.deck.pop() for _ in range(HAND_SIZE)] for _ in range(4)]
            # 起始牌必須是數字牌（server.py choose_starting_card：非數字牌放回牌底）
            while True:
                c = self.deck.pop()
                if c["kind"] == "num":
                    self.discard = [c]
                    break
                self.deck.insert(0, c)
        self.color = self.discard[-1]["color"]

    @property
    def top(self):
        return self.discard[-1]

    def draw_one(self, seat):
        """抽一張；牌堆空時把棄牌（保留頂牌）洗回。沒有牌可抽回傳 None。"""
        if not self.deck:
            if len(self.discard) <= 1:
                return None
            top = self.discard.pop()
            self.deck = self.discard[:]
            self.discard = [top]
            self.rng.shuffle(self.deck)
            self._event("reshuffle", text="牌堆用完，棄牌洗回牌堆。")
        c = self.deck.pop()
        self.hands[seat].append(c)
        return c

    def _give(self, seat, n):
        got = 0
        for _ in range(n):
            if self.draw_one(seat) is None:
                break
            got += 1
        return got

    # ---------- 工具 ----------
    def name(self, s):
        return self.seats[s]["name"]

    def active(self, s):
        return s not in self.finished

    def next_seat(self, steps=1):
        """依目前方向往後數 steps 位，已經出完牌的狗跳過。"""
        s = self.current
        for _ in range(steps):
            s = (s + self.direction) % 4
            while not self.active(s):
                s = (s + self.direction) % 4
        return s

    def _event(self, kind, **kw):
        self.events.append(dict(kw, seq=len(self.events) + 1, type=kind))

    def _touch(self):
        self.version += 1
        self.next_ai_at = self.clock() + self.ai_delay

    def find(self, seat, card_id):
        for c in self.hands[seat]:
            if c["id"] == card_id:
                return c
        raise RuleError("手牌裡沒有這張牌")

    def can_play(self, card):
        return can_play(card, self.top, self.color)

    def legal_ids(self, seat):
        if self.over or seat != self.current:
            return []
        if self.pending:
            return [self.pending["card_id"]] if self.pending["seat"] == seat else []
        return [c["id"] for c in self.hands[seat] if self.can_play(c)]

    # ---------- 功能牌 ----------
    def apply_action_card(self, card):
        """回傳前進步數。+2／+4 不可疊：下一位立即抽牌並被跳過。"""
        k = card["kind"]
        target = self.next_seat(1)
        if k == "skip":
            self._event("skip", seat=target, text=self.name(target) + " 被禁止出牌！")
            return 2
        if k == "reverse":
            self.direction *= -1
            self._event("reverse", direction=self.direction, text="出牌方向反轉！")
            return 1
        if k in ("draw2", "wild4"):
            n = 2 if k == "draw2" else 4
            got = self._give(target, n)
            self._event("penalty", seat=target, n=got, reason=card["value"],
                        text="%s 抽 %d 張並跳過回合！" % (self.name(target), got))
            return 2
        return 1

    # ---------- 喊汪／抓包 ----------
    def _close_window(self):
        if self.bark:
            self._event("window_closed", seat=self.bark["owner"], text="抓包時間結束，%s 逃過一劫。" % self.name(self.bark["owner"]))
            self.bark = None

    def press_bark(self, seat):
        if not self.bark or self.bark["owner"] != seat:
            raise RuleError("現在不需要喊汪（只有剛出到剩一張、還沒被抓包時能喊）", "no_bark")
        self.bark = None
        self._event("bark", seat=seat, text=self.name(seat) + "：汪！")

    def catch_missing_bark(self, by):
        if not self.bark:
            raise RuleError("沒有可以抓包的對象", "no_catch")
        owner = self.bark["owner"]
        if owner == by:
            raise RuleError("不能抓自己，請按「汪！」", "no_catch")
        self.bark = None   # 只罰一次
        got = self._give(owner, 2)
        self._event("catch", seat=owner, by=by, n=got,
                    text="%s 抓包成功！%s 罰抽 %d 張。" % (self.name(by), self.name(owner), got))

    # ---------- 出牌流程 ----------
    def _commit_play(self, seat, card, chosen):
        if card["color"] == "黑" and chosen not in COLORS:
            raise RuleError("請先選擇顏色", "need_color")
        hand = self.hands[seat]
        hand.remove(card)
        self.discard.append(card)
        self.color = card["color"] if card["color"] != "黑" else chosen
        self._event("play", seat=seat, card=card, color=self.color,
                    text="%s 打出 %s%s" % (self.name(seat), card_text(card),
                                         ("，指定 %s 色" % chosen) if card["color"] == "黑" else ""))
        if not hand:   # 先判名次：最後一張功能牌不執行效果（server.py commit_play）
            self.finished.append(seat)
            place = len(self.finished)
            if self.winner is None:
                self.winner = seat
            if self.bark and self.bark["owner"] == seat:
                self.bark = None
            self._event("finish", seat=seat, place=place,
                        text="%s 手牌出完，拿到第 %d 名！" % (self.name(seat), place))
            if place >= self.places or sum(self.active(s) for s in range(4)) <= 1:
                self.over = True
                self.bark = None
                podium = self.finished[:3]
                self._event("win", seat=self.winner, podium=podium,
                            text="比賽結束！" + "、".join("第 %d 名 %s" % (k + 1, self.name(s)) for k, s in enumerate(podium)))
                return
            self._advance(1)
            return
        steps = None
        if len(hand) == 1:
            if not self.seats[seat]["human"] and self.rng.random() >= self.ai_forget_rate:
                self._event("bark", seat=seat, text=self.name(seat) + "：汪！")
            else:
                now = self.clock()
                self.bark = {"owner": seat, "opened": now, "deadline": now + self.bark_grace}
                self._event("last_card", seat=seat, text="%s 只剩 1 張，還沒喊汪！" % self.name(seat))
        steps = self.apply_action_card(card)
        self._advance(steps)

    def _advance(self, steps):
        self.current = self.next_seat(steps)
        self.turn_no += 1
        self._event("turn", seat=self.current, direction=self.direction,
                    text="輪到 %s" % self.name(self.current))

    def act(self, seat, action):
        """玩家（或電腦）動作的唯一入口。"""
        if self.over:
            raise RuleError("本局已結束，請重開新局", "over", 409)
        t = action.get("type")
        if t == "bark":
            self.press_bark(seat)
        elif t == "catch":
            self.catch_missing_bark(seat)
        elif t in ("play", "draw", "play_drawn", "keep"):
            if seat != self.current:
                raise RuleError("還沒輪到你", "not_your_turn", 409)
            if t == "play":
                if self.pending:
                    raise RuleError("請先決定剛抽到的牌要不要出", "pending")
                try:
                    cid = int(action.get("card_id"))
                except (TypeError, ValueError):
                    raise RuleError("缺少牌號")
                card = self.find(seat, cid)
                if not self.can_play(card):
                    raise RuleError("這張牌的顏色或數字不符合規則！", "mismatch")
                if card["color"] == "黑" and action.get("color") not in COLORS:
                    raise RuleError("請先選擇顏色", "need_color")
                self._close_window()
                self._commit_play(seat, card, action.get("color"))
            elif t == "draw":
                if self.pending:
                    raise RuleError("這回合已經抽過牌了", "pending")
                self._close_window()
                c = self.draw_one(seat)
                if c is None:
                    self._event("empty", seat=seat, text="牌堆已經沒有牌了！%s 跳過。" % self.name(seat))
                    self._advance(1)
                elif self.can_play(c):
                    self.pending = {"seat": seat, "card_id": c["id"]}
                    self._event("draw", seat=seat, n=1, playable=True, text="%s 抽了 1 張（可以直接打出）" % self.name(seat))
                else:
                    self._event("draw", seat=seat, n=1, playable=False, text="%s 抽了 1 張，回合結束" % self.name(seat))
                    self._advance(1)
            else:
                if not self.pending or self.pending["seat"] != seat:
                    raise RuleError("沒有待決定的牌", "no_pending")
                card = self.find(seat, self.pending["card_id"])
                if t == "play_drawn":
                    if card["color"] == "黑" and action.get("color") not in COLORS:
                        raise RuleError("請先選擇顏色", "need_color")
                    self.pending = None
                    self._commit_play(seat, card, action.get("color"))
                else:
                    self.pending = None
                    self._event("keep", seat=seat, text="%s 把抽到的牌留著，回合結束" % self.name(seat))
                    self._advance(1)
        else:
            raise RuleError("未知的動作")
        self._touch()

    # ---------- 電腦玩家（只看自己手牌與公開資訊） ----------
    def ai_wait(self):
        """距離電腦可以行動還要等幾秒（伺服器計時；抓包視窗開著時至少等到寬限截止）。"""
        if self.over or self.seats[self.current]["human"]:
            return None
        ready = self.next_ai_at
        if self.bark:
            ready = max(ready, self.bark["deadline"])
        return max(0.0, ready - self.clock())

    def ai_step(self, force=False):
        w = self.ai_wait()
        if w is None:
            raise RuleError("現在不是電腦的回合", "not_ai", 409)
        if w > 0 and not force:
            return w
        seat = self.current
        if self.bark and self.bark["owner"] != seat:
            rate = self.ai_catch_human if self.seats[self.bark["owner"]]["human"] else self.ai_catch_ai
            if self.rng.random() < rate:
                self.catch_missing_bark(seat)
        hand = self.hands[seat]
        info = {"hand": list(hand), "top": self.top, "color": self.color}   # 電腦可知的資訊
        ok = [c for c in info["hand"] if can_play(c, info["top"], info["color"])]
        if ok:
            card = next((c for c in ok if c["color"] != "黑"), ok[0])
            self.act(seat, {"type": "play", "card_id": card["id"], "color": self._best_color(hand, card)})
            return 0
        self.act(seat, {"type": "draw"})
        if self.pending and self.pending["seat"] == seat:
            c = self.find(seat, self.pending["card_id"])
            self.act(seat, {"type": "play_drawn", "color": self._best_color(hand, c)})
        return 0

    def _best_color(self, hand, played):
        cnt = {}
        for c in hand:
            if c is not played and c["color"] in COLORS:
                cnt[c["color"]] = cnt.get(c["color"], 0) + 1
        if not cnt:
            return self.rng.choice(COLORS)
        return max(COLORS, key=lambda k: cnt.get(k, 0))

    # ---------- 輸出 ----------
    def seat_by_token(self, token):
        if not token:
            return None
        for s in self.seats:
            if s["token"] and secrets.compare_digest(s["token"], str(token)):
                return s["seat"]
        return None

    def ranking(self):
        if not self.over:
            return []
        # 出完的依出完順序排前面；其餘依剩餘張數
        fin = {s: k for k, s in enumerate(self.finished)}
        order = sorted(range(4), key=lambda s: (fin.get(s, 9), len(self.hands[s]), s))
        out, last, rank = [], None, 0
        for i, s in enumerate(order):
            key = (fin.get(s, 9), len(self.hands[s]))
            if key != last:
                rank, last = i + 1, key
            out.append({"seat": s, "name": self.name(s), "rank": rank, "left": len(self.hands[s])})
        return out

    def view(self, seat=None, since=0):
        now = self.clock()
        w = self.ai_wait()
        v = {
            "version": self.version, "turn_no": self.turn_no,
            "seats": [{"seat": s["seat"], "name": s["name"], "human": s["human"], "style": s["style"],
                       "count": len(self.hands[s["seat"]])} for s in self.seats],
            "top": self.top, "color": self.color, "direction": self.direction, "current": self.current,
            "deck_count": len(self.deck), "discard_count": len(self.discard),
            "pending_seat": self.pending["seat"] if self.pending else None,
            "bark": ({"owner": self.bark["owner"], "ms_left": int(max(0, self.bark["deadline"] - now) * 1000)}
                     if self.bark else None),
            "over": self.over, "winner": self.winner, "ranking": self.ranking(),
            "finished": list(self.finished), "places": self.places,
            "podium": self.finished[:3] if self.over else [],
            "ai_wait_ms": None if w is None else int(w * 1000),
            "events": [e for e in self.events if e["seq"] > since],
            "last_seq": len(self.events), "rule_version": RULE_VERSION,
            "me": None,
        }
        if seat is not None:
            hand = self.hands[seat]
            legal = self.legal_ids(seat)
            can = []
            if not self.over:
                if seat == self.current:
                    can += ["play_drawn", "keep"] if self.pending else (["play"] if legal else []) + ["draw"]
                if self.bark and self.bark["owner"] == seat:
                    can.append("bark")
                if self.bark and self.bark["owner"] != seat:
                    can.append("catch")
            v["me"] = {"seat": seat, "name": self.name(seat), "hand": hand, "legal": legal,
                       "pending_card": (self.find(seat, self.pending["card_id"])
                                        if self.pending and self.pending["seat"] == seat else None),
                       "can": can}
        return v

    def total_cards(self):
        return len(self.deck) + len(self.discard) + sum(len(h) for h in self.hands)
