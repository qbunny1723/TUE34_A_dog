"""把使用者的 7 張狗狗 GIF 轉成去背的橫向精靈圖（sprite sheet）＋ JSON。
用法：python -I make_sheets.py <gif資料夾> <輸出資料夾>
去背：從四周邊緣往內灌水，只吃「很亮、幾乎沒彩度」的底色；
地上的灰色影子（亮度中等、沒彩度、跟底色相連）保留成半透明黑影。"""
import sys, os, json, subprocess
from collections import deque

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
DUR = {7: 0.14}
MAX_H = 360   # 每格最高 360 px


def probe(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], capture_output=True, text=True)
    w, h = map(int, r.stdout.strip().split(','))
    return w, h


def frames(path, w, h):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], capture_output=True).stdout
    n = len(raw) // (w * h * 4)
    return [bytearray(raw[i * w * h * 4:(i + 1) * w * h * 4]) for i in range(n)]


def cut(buf, w, h):
    # 底色是純白 (254,254,254)；狗的白毛偏暖（約 248,241,236），所以只吃「三個色都 ≥ 251」的純白
    # 每張圖的底色不一定一樣（黃金獵犬是米白）：取四周最常見的顏色當底色，差 5 以內都算底色
    from collections import Counter
    cnt = Counter()
    for x in range(0, w, 2):
        for y in (2, 3, h - 3, h - 4):
            i = (y * w + x) * 4; cnt[(buf[i], buf[i + 1], buf[i + 2])] += 1
    bg = cnt.most_common(1)[0][0]
    isbg = lambda i: (abs(buf[i] - bg[0]) <= 6 and abs(buf[i + 1] - bg[1]) <= 6 and abs(buf[i + 2] - bg[2]) <= 6) or (buf[i] >= 251 and buf[i + 1] >= 251 and buf[i + 2] >= 251)
    for y in range(h):              # 最外圍 3 px 一律透明（GIF 邊框線）
        for x in range(w):
            if x < 3 or y < 3 or x >= w - 3 or y >= h - 3:
                buf[(y * w + x) * 4 + 3] = 0
    lum = lambda i: (buf[i] * 299 + buf[i + 1] * 587 + buf[i + 2] * 114) // 1000
    sat = lambda i: max(buf[i], buf[i + 1], buf[i + 2]) - min(buf[i], buf[i + 1], buf[i + 2])
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))
    while q:
        x, y = q.popleft()
        p = y * w + x
        if seen[p]:
            continue
        i = p * 4
        if isbg(i) or x < 3 or y < 3 or x >= w - 3 or y >= h - 3:
            buf[i + 3] = 0
        elif sat(i) <= 6 and 140 <= lum(i) < 251:      # 地上的灰影：半透明黑影
            L = lum(i); buf[i] = buf[i + 1] = buf[i + 2] = 40
            buf[i + 3] = min(255, int((251 - L) * 2.0))
        else:
            continue
        seen[p] = 1
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                q.append((nx, ny))
    # 板凳腳之間被圍起來的純白空隙（在圖的下 40%）也挖掉
    lab = bytearray(w * h)
    for sy in range(int(h * 0.6), h):
        for sx in range(w):
            p0 = sy * w + sx
            if seen[p0] or lab[p0] or not isbg(p0 * 4):
                continue
            comp, st = [], [p0]; lab[p0] = 1; top = sy
            while st:
                p = st.pop(); comp.append(p)
                y, x = divmod(p, w); top = min(top, y)
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        q2 = ny * w + nx
                        if not lab[q2] and not seen[q2] and isbg(q2 * 4):
                            lab[q2] = 1; st.append(q2)
            if top >= h * 0.6 and len(comp) >= 25:
                for p in comp:
                    buf[p * 4 + 3] = 0; seen[p] = 1
    # 邊緣柔化：貼著透明區、接近純白的像素 → 半透明
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            p = y * w + x; i = p * 4
            if seen[p] or buf[i + 3] == 0:
                continue
            if seen[p - 1] or seen[p + 1] or seen[p - w] or seen[p + w]:
                if min(buf[i], buf[i + 1], buf[i + 2]) >= 238 and sat(i) <= 8:
                    buf[i + 3] = 110
    return buf


meta = []
names = {1: '柴犬（側身）', 2: '大麥町', 3: '笑笑柴犬', 4: '邊境牧羊犬', 5: '黃金獵犬', 6: '花花小狗', 7: '花花小狗（全身）'}
for k in range(1, 8):
    path = os.path.join(SRC, f'{k}.gif')
    w, h = probe(path)
    fs = [cut(f, w, h) for f in frames(path, w, h)]
    # 所有格的聯集外框（不透明部分），統一裁切
    x0, y0, x1, y1 = w, h, 0, 0
    for f in fs:
        for y in range(h):
            row = y * w * 4
            for x in range(w):
                if f[row + x * 4 + 3] > 8:
                    if x < x0: x0 = x
                    if x > x1: x1 = x
                    if y < y0: y0 = y
                    if y > y1: y1 = y
    cw, ch = x1 - x0 + 1, y1 - y0 + 1
    sheet = bytearray(cw * len(fs) * ch * 4)
    for n, f in enumerate(fs):
        for y in range(ch):
            src = ((y + y0) * w + x0) * 4
            dst = (y * cw * len(fs) + n * cw) * 4
            sheet[dst:dst + cw * 4] = f[src:src + cw * 4]
    scale = min(1.0, MAX_H / ch)
    fw, fh = max(1, round(cw * scale)), max(1, round(ch * scale))
    out = os.path.join(OUT, f'dog{k}.png')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{cw * len(fs)}x{ch}', '-i', '-',
                    '-vf', f'scale={fw * len(fs)}:{fh}:flags=lanczos', '-pix_fmt', 'rgba', out], input=bytes(sheet), check=True)
    meta.append({'id': f'dog{k}', 'name': names[k], 'file': f'dog{k}.png', 'frames': len(fs), 'fw': fw, 'fh': fh, 'dur': DUR.get(k, 0.18)})
    print(k, len(fs), cw, ch, '->', fw, fh)
json.dump(meta, open(os.path.join(OUT, 'dogs.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
