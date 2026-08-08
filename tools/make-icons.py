"""產生擴充功能圖示：深色圓角方塊 + 淺色月牙。8x 超取樣做抗鋸齒。"""
import struct
import zlib

BG = (0x24, 0x28, 0x2D)
MOON = (0xE8, 0xE6, 0xE3)
SS = 8  # 每軸超取樣數


def rounded_square(x, y, half=0.49, radius=0.13):
    """單位座標 (-0.5..0.5) 的圓角方塊涵蓋測試。"""
    ax, ay = abs(x), abs(y)
    inner = half - radius
    if ax <= inner and ay <= inner:
        return True
    if ax > half or ay > half:
        return False
    dx = max(0.0, ax - inner)
    dy = max(0.0, ay - inner)
    return dx * dx + dy * dy <= radius * radius


def crescent(x, y):
    """大圓扣掉偏右上的小圓 = 月牙。"""
    in_disc = x * x + y * y <= 0.30 * 0.30
    cx, cy = x - 0.145, y + 0.115
    in_cut = cx * cx + cy * cy <= 0.275 * 0.275
    return in_disc and not in_cut


def render(size):
    rows = []
    step = 1.0 / (size * SS)
    for py in range(size):
        row = []
        for px in range(size):
            bg_hits = moon_hits = 0
            for sy in range(SS):
                for sx in range(SS):
                    x = (px * SS + sx + 0.5) * step - 0.5
                    y = (py * SS + sy + 0.5) * step - 0.5
                    if rounded_square(x, y):
                        bg_hits += 1
                        if crescent(x, y):
                            moon_hits += 1
            total = SS * SS
            alpha = bg_hits / total
            if alpha == 0:
                row.append((0, 0, 0, 0))
                continue
            # 月牙覆蓋率決定前景與背景的混色
            m = moon_hits / bg_hits
            colour = tuple(round(BG[i] * (1 - m) + MOON[i] * m) for i in range(3))
            row.append((*colour, round(alpha * 255)))
        rows.append(row)
    return rows


def write_png(path, rows):
    size = len(rows)
    raw = b"".join(b"\x00" + bytes(v for px in row for v in px) for row in rows)

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    with open(path, "wb") as fh:
        fh.write(
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(raw, 9))
            + chunk(b"IEND", b"")
        )


if __name__ == "__main__":
    import sys

    out = sys.argv[1]
    for size in (16, 32, 48, 128):
        write_png(f"{out}/icon{size}.png", render(size))
        print(f"icon{size}.png")
