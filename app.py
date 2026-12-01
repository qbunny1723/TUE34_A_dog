# -*- coding: utf-8 -*-
"""汪汪出牌 3D（原組名：汪汪 UNO）Flask 權威伺服器。

  POST /api/new       開局 {humans, names}        → {game, tokens, state}
  POST /api/restart   重開 {game}                 → 同上（同設定、新牌、新 token）
  GET  /api/state     取狀態 ?game=&token=&since=  （沒有 token 只給公開視圖）
  POST /api/action    動作 {game, token, version, action_id, type, card_id?, color?}
  POST /api/ai_step   推進電腦 {game, version}     → 未到時間回 {wait_ms}
測試模式（WOOF_TEST=1）另有 /api/test/new（固定牌序）與 /api/test/peek（看全部手牌）。
"""
import os
import secrets
import socket
import threading

from flask import Flask, jsonify, render_template, request

from rules import Game, RuleError, RULE_NOTES, RULE_VERSION

app = Flask(__name__)
app.json.ensure_ascii = False
LOCK = threading.Lock()
GAMES = {}
SETUPS = {}
MAX_GAMES = 300
TEST_MODE = os.environ.get("WOOF_TEST") == "1"


def err(message, code, status, g=None, seat=None):
    body = {"ok": False, "error": message, "code": code}
    if g is not None:
        body["state"] = g.view(seat)
    return jsonify(body), status


def _create(gid, setup):
    g = Game(**setup)
    GAMES[gid] = g
    SETUPS[gid] = setup
    g.recent = {}
    while len(GAMES) > MAX_GAMES:
        old = next(iter(GAMES))
        GAMES.pop(old, None)
        SETUPS.pop(old, None)
    tokens = {str(s["seat"]): s["token"] for s in g.seats if s["token"]}
    return g, tokens


def _start(setup, gid=None):
    gid = gid or secrets.token_hex(6)
    g, tokens = _create(gid, setup)
    return jsonify({"ok": True, "game": gid, "tokens": tokens, "state": g.view(None)})


@app.get("/")
def index():
    return render_template("index.html", test_mode=TEST_MODE)


@app.get("/api/rules")
def api_rules():
    return jsonify({"version": RULE_VERSION,
                    "notes": [{"item": a, "adopt": b, "basis": c} for a, b, c in RULE_NOTES]})


@app.post("/api/new")
def api_new():
    d = request.get_json(silent=True) or {}
    try:
        humans = int(d.get("humans", 1))
    except (TypeError, ValueError):
        humans = 1
    names = [str(n)[:10] for n in (d.get("names") or [])][:4]
    with LOCK:
        return _start({"humans": max(1, min(4, humans)), "names": names})


@app.post("/api/restart")
def api_restart():
    d = request.get_json(silent=True) or {}
    with LOCK:
        setup = SETUPS.get(d.get("game"))
        if setup is None:
            return err("牌局已過期，請重新開局", "no_game", 404)
        setup = {k: v for k, v in setup.items() if k not in ("seed", "rig")} if not d.get("same_deal") else setup
        return _start(setup)


@app.get("/api/state")
def api_state():
    with LOCK:
        g = GAMES.get(request.args.get("game"))
        if g is None:
            return err("牌局已過期，請重新開局", "no_game", 404)
        token = request.args.get("token")
        seat = g.seat_by_token(token)
        if token and seat is None:
            return err("身分驗證失敗", "bad_token", 403, g)
        try:
            since = int(request.args.get("since", 0))
        except ValueError:
            since = 0
        return jsonify({"ok": True, "state": g.view(seat, since)})


@app.post("/api/action")
def api_action():
    d = request.get_json(silent=True) or {}
    with LOCK:
        g = GAMES.get(d.get("game"))
        if g is None:
            return err("牌局已過期，請重新開局", "no_game", 404)
        seat = g.seat_by_token(d.get("token"))
        if seat is None:
            return err("身分驗證失敗：請先交棒並確認身分", "bad_token", 403, g)
        aid = d.get("action_id")
        if aid and aid in g.recent:
            return jsonify({"ok": True, "duplicate": True, "state": g.view(seat, int(d.get("since") or 0))})
        if d.get("version") != g.version:
            return err("畫面不是最新狀態，已重新同步", "stale", 409, g, seat)
        try:
            g.act(seat, d)
        except RuleError as e:
            return err(str(e), e.code, e.status, g, seat)
        if aid:
            g.recent[aid] = True
            if len(g.recent) > 200:
                g.recent.pop(next(iter(g.recent)))
        return jsonify({"ok": True, "state": g.view(seat, int(d.get("since") or 0))})


@app.post("/api/ai_step")
def api_ai_step():
    d = request.get_json(silent=True) or {}
    with LOCK:
        g = GAMES.get(d.get("game"))
        if g is None:
            return err("牌局已過期，請重新開局", "no_game", 404)
        seat = g.seat_by_token(d.get("token"))
        if d.get("version") != g.version:
            return err("畫面不是最新狀態，已重新同步", "stale", 409, g, seat)
        try:
            w = g.ai_step()
        except RuleError as e:
            return err(str(e), e.code, e.status, g, seat)
        body = {"ok": True, "state": g.view(seat, int(d.get("since") or 0))}
        if w:
            body["wait_ms"] = int(w * 1000)
        return jsonify(body)


if TEST_MODE:
    @app.post("/api/test/new")
    def api_test_new():
        d = request.get_json(silent=True) or {}
        allowed = ("humans", "names", "seed", "rig", "ai_forget_rate", "ai_catch_human",
                   "ai_catch_ai", "ai_delay", "bark_grace", "places")
        setup = {k: d[k] for k in allowed if k in d}
        with LOCK:
            return _start(setup)

    @app.get("/api/test/peek")
    def api_test_peek():
        with LOCK:
            g = GAMES.get(request.args.get("game"))
            if g is None:
                return err("no game", "no_game", 404)
            return jsonify({"hands": g.hands, "total": g.total_cards(), "deck": len(g.deck),
                            "version": g.version})


def pick_port():
    env = os.environ.get("WOOF_PORT")
    if env:
        return int(env)
    for p in (5122, 5142):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    return 5142


if __name__ == "__main__":
    port = pick_port()
    print("汪汪出牌 3D：http://127.0.0.1:%d" % port, flush=True)
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
