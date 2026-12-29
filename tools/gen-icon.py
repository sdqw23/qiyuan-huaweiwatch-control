from PIL import Image, ImageDraw, ImageFilter
S = 4
N = 144 * S
img = Image.new('RGBA', (N, N), (0, 0, 0, 0))

# 渐变底：左上蓝 -> 右下青绿
grad = Image.new('RGBA', (N, N))
gp = grad.load()
c1 = (43, 108, 255)
c2 = (18, 190, 160)
for y in range(N):
    for x in range(N):
        t = (x + y) / (2.0 * (N - 1))
        # smoothstep
        t = t * t * (3 - 2 * t)
        gp[x, y] = (
            int(c1[0] + (c2[0] - c1[0]) * t),
            int(c1[1] + (c2[1] - c1[1]) * t),
            int(c1[2] + (c2[2] - c1[2]) * t),
            255,
        )

# 圆形遮罩
mask = Image.new('L', (N, N), 0)
ImageDraw.Draw(mask).ellipse([0, 0, N - 1, N - 1], fill=255)
img.paste(grad, (0, 0), mask)

# 轻微高光（左上）
hi = Image.new('RGBA', (N, N), (0, 0, 0, 0))
hd = ImageDraw.Draw(hi)
hd.ellipse([-N * 0.25, -N * 0.45, N * 0.85, N * 0.45], fill=(255, 255, 255, 34))
hi = hi.filter(ImageFilter.GaussianBlur(N * 0.06))
img = Image.alpha_composite(img, Image.composite(hi, Image.new('RGBA', (N, N), (0, 0, 0, 0)), mask))

# ---- 车形遮罩 ----
glyph = Image.new('L', (N, N), 0)
g = ImageDraw.Draw(glyph)

def p(x, y):
    return (x * N / 576.0, y * N / 576.0)

# 车身下段
g.rounded_rectangle([p(86, 262)[0], p(86, 262)[1], p(486, 352)[0], p(486, 352)[1]], radius=34 * N / 576.0, fill=255)
# 车顶（梯形，后面做圆角处理）
g.polygon([p(150, 275), p(214, 186), p(352, 186), p(430, 275)], fill=255)
# 圆角化车顶：模糊+阈值
roof = glyph.filter(ImageFilter.GaussianBlur(N * 0.012))
glyph = roof.point(lambda v: 255 if v > 128 else 0)
# 重新补回车身（避免阈值收缩）
g2 = ImageDraw.Draw(glyph)
g2.rounded_rectangle([p(84, 258)[0], p(84, 258)[1], p(488, 354)[0], p(488, 354)[1]], radius=36 * N / 576.0, fill=255)
g2.rounded_rectangle([p(150, 190)[0], p(150, 190)[1], p(430, 300)[0], p(430, 300)[1]], radius=52 * N / 576.0, fill=255)

# 车窗（挖空，露出底图）
g2.rounded_rectangle([p(238, 202)[0], p(238, 202)[1], p(286, 262)[0], p(286, 262)[1]], radius=8 * N / 576.0, fill=0)
g2.rounded_rectangle([p(300, 202)[0], p(300, 202)[1], p(388, 262)[0], p(388, 262)[1]], radius=8 * N / 576.0, fill=0)

# 轮子：外圈白 + 内圈挖空 + 中心白点
for cx in (182, 398):
    r = 56 * N / 576.0
    c = p(cx, 346)
    g2.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=255)
    # 轮拱缺口（把车身与轮胎之间挖一圈？简化：内圈挖空）
    r2 = 30 * N / 576.0
    g2.ellipse([c[0] - r2, c[1] - r2, c[0] + r2, c[1] + r2], fill=0)
    r3 = 13 * N / 576.0
    g2.ellipse([c[0] - r3, c[1] - r3, c[0] + r3, c[1] + r3], fill=255)

# 车灯小缺口（前脸）
g2.rounded_rectangle([p(92, 286)[0], p(92, 286)[1], p(140, 300)[0], p(140, 300)[1]], radius=6 * N / 576.0, fill=0)

# 只保留圆内
glyph = Image.composite(glyph, Image.new('L', (N, N), 0), mask)

white = Image.new('RGBA', (N, N), (255, 255, 255, 255))
img = Image.composite(white, img, glyph)

# 外圈轻微描边让边缘干净
ring = Image.new('RGBA', (N, N), (0, 0, 0, 0))
rd = ImageDraw.Draw(ring)
rd.ellipse([2, 2, N - 3, N - 3], outline=(255, 255, 255, 40), width=int(N * 0.012))
img = Image.alpha_composite(img, ring)

out144 = img.resize((144, 144), Image.LANCZOS)
out92 = img.resize((92, 92), Image.LANCZOS)
out144.save('work-icon/icon_144.png')
out92.save('work-icon/icon_92.png')

# 预览：深/浅底上各放 144 和 64
prev = Image.new('RGBA', (560, 240), (255, 255, 255, 255))
d = ImageDraw.Draw(prev)
d.rectangle([0, 0, 279, 239], fill=(18, 20, 26, 255))
d.rectangle([280, 0, 559, 239], fill=(240, 242, 246, 255))
for base_x in (10, 290):
    prev.alpha_composite(out144, (base_x, 20))
    prev.alpha_composite(out92, (base_x + 160, 40))
    small = out144.resize((64, 64), Image.LANCZOS)
    prev.alpha_composite(small, (base_x + 160, 150))
prev.convert('RGB').save('work-icon/icon_preview.png')
print('ok')
