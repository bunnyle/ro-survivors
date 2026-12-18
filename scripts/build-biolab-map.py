"""Import the Biolabs story wing and build its separate expedition courtyard."""
import json

import numpy as np
from PIL import Image

from build_native_stage import import_native_stage
from build_pyramid_assets import MapCrop, connected_mask, dump
from ro_asset_packing import save_png


# North-up GAT cells. Leave scenery beyond the two cut edges for the camera.
STORY = MapCrop(bounds=(100, 100, 300, 300), rooms=((122, 118, 300, 300),), start=(192, 247))
COURT = (134, 226, 166, 262)
MARGIN = 16
ARENA = "lhz_dun01_arena"


def subdivide(grid):
    """Split each NW/NE/SW/SE quad into four, preserving UVs and shared edges."""
    rows, cols = grid.shape[:2]
    a, b, c, d = np.moveaxis(grid.reshape(rows, cols, 4, -1), 2, 0)
    top, bottom = (a+b)/2, (c+d)/2
    left, right = (a+c)/2, (b+d)/2
    center = (top+bottom)/2
    out = np.empty((2*rows, 2*cols, 4, a.shape[-1]), dtype="<f4")
    out[::2, ::2] = np.stack([a, top, left, center], 2)
    out[::2, 1::2] = np.stack([top, b, center, right], 2)
    out[1::2, ::2] = np.stack([left, center, c, bottom], 2)
    out[1::2, 1::2] = np.stack([center, right, bottom, d], 2)
    return out.reshape(2*rows, 2*cols, -1)


def courtyard_geometry(source, dest, meta):
    x0, y0, x1, y1 = COURT
    left, top = (x0 - STORY.bounds[0])//2, (y0 - STORY.bounds[1])//2
    width, height = x1-x0, y1-y0
    rows, cols = meta["height"], meta["width"]
    crop = np.s_[top:top+height//2, left:left+width//2]
    p = MARGIN
    room = np.s_[p:-p, p:-p]
    native = np.fromfile(source/"cells.bin", "<f4").reshape(rows, cols, 8)
    elevations = np.fromfile(source/"heights.bin", "<f4").reshape(rows, cols, 4)

    # Continue the native tiled maintenance deck, hazard stripe and metal rim
    # around the whole court, with no passages into the old side corridors.
    yy, xx = np.indices((height+2*p, width+2*p))
    dx = np.maximum(p-xx, xx-(p+width-1))
    dy = np.maximum(p-yy, yy-(p+height-1))
    band = np.maximum(dx, dy)
    cells = native[top+yy%4, left-6+xx%4]
    for distance, row, col in ((1, top-1, left-1), (2, top-3, left-2)):
        north_south = (band == distance) & (dy >= dx)
        sides = (band == distance) & (dy < dx)
        cells[north_south] = native[row, left+xx[north_south]%4]
        cells[sides] = native[top+yy[sides]%4, col]
    cells[room] = subdivide(native[crop])
    cells.tofile(dest/"cells.bin")

    # Level the four plinths and taper the terrain to a continuous low wall.
    # The original south wall is taller than a player and hides the bottom lane.
    rim = -4
    ground = np.full((*band.shape, 4), rim, dtype="<f4")
    floor = subdivide(elevations[crop])
    y, x, corner = np.indices(floor.shape)
    x += corner % 2
    y += corner // 2
    edge_x, edge_y = np.minimum(x, width-x), np.minimum(y, height-y)
    floor[(edge_x == 0) | (edge_y == 0) | ((edge_x <= 7) & (edge_y <= 7))] = 0
    ground[room] = floor
    ground.tofile(dest/"heights.bin")
    subdivide(ground).tofile(dest/"altitude.bin")

    # Reuse the inner wall's four native face orientations and UVs.
    native_walls = np.fromfile(source/"walls.bin", "<f4").reshape(-1, 20)
    walls = []
    for x, y, count, vertical, reverse in (
            (p, p, width, False, False), (p, p+height, width, False, True),
            (p, p, height, True, True), (p+width, p, height, True, False)):
        if vertical:
            u, v = (left if reverse else left+width//2), top+2
        else:
            u, v = left+2, (top+height//2 if reverse else top)
        face, = native_walls[(native_walls[:, 0] == u) & (native_walls[:, 1] == v)
                             & (native_walls[:, 3] == u + int(not vertical))]
        a, b = (rim, 0) if reverse else (0, rim)
        for i in range(count):
            x0, y0 = (x, y+i+1) if vertical else (x+i, y)
            x1, y1 = (x, y+i) if vertical else (x+i+1, y)
            walls.append([x0,y0,a, x1,y1,a, x0,y0,b, x1,y1,b, *face[12:]])
    np.asarray(walls, dtype="<f4").tofile(dest/"walls.bin")

    size = meta["lightmapCell"]
    for name, mode in (("shadow.png", "L"), ("light.png", "RGB")):
        with Image.open(source/name) as image:
            region = image.convert(mode).crop((left*size, top*size, (left+width//2)*size, (top+height//2)*size))
        values = np.clip(250 - band*20, 45, 255).astype("uint8")
        background = Image.fromarray(values).resize(((width+2*p)*size, (height+2*p)*size))
        if mode == "RGB":
            background = Image.new(mode, background.size)
        background.paste(region.resize((width*size, height*size), Image.Resampling.BILINEAR), (p*size, p*size))
        save_png(background, dest/name)
    return (width+2*p)*2, (height+2*p)*2


def place_capsules(source, dest, mask):
    """Reuse the lab's tank and glass meshes at their original size."""
    data = json.loads((source/"models.json").read_text())
    vertices = np.fromfile(source/"models.bin", "<f4")
    models, textures, parts, instances = [], [], [], []
    for suffix in ("몬실험관1.rsm", "실험관유리2.rsm"):
        model = next(m for m in data["models"] if m["file"].endswith(suffix))
        models.append(model)
        for mesh in model["meshes"]:
            start = mesh["offset"]
            textures.append("../" + data["textures"][mesh["tex"]])
            mesh.update(tex=len(textures)-1, offset=sum(part.size for part in parts))
            parts.append(vertices[start:start + 5*mesh["count"]])
    np.concatenate(parts).tofile(dest/"models.bin")
    h, w = mask.shape
    # Native 4x4 footprint with passable corners. Keep lanes open between tanks.
    footprint = np.array([[1,0,0,1], [0,0,0,0], [0,0,0,0], [1,0,0,1]], dtype="u1")
    for sx in (-1, 1):
        for sy in (-1, 1):
            for dx, dy in ((5, 5), (11, 5), (5, 11)):
                x = w//2 + sx*(w//2 - MARGIN*2 - dx)
                y = h//2 + sy*(h//2 - MARGIN*2 - dy)
                mask[y-2:y+2, x-2:x+2] = footprint
                for m, lift, dz in ((0, 0, 0), (1, -5, 1.74)):
                    instances.append({"m": m, "pos": [(x-w//2)*5, lift, (h//2-y)*5+dz],
                                      "rot": [0,0,0], "scale": [1,1,1]})
    dump(dest/"models.json", dict(models=models, textures=textures, instances=instances, light=data["light"]))


def build_courtyard(source):
    dest = source/"arena"
    dest.mkdir()
    meta = json.loads((source/"map.json").read_text())
    w, h = courtyard_geometry(source, dest, meta)
    pad = MARGIN*2
    walk = np.zeros((h, w), dtype="u1")
    walk[pad:-pad, pad:-pad] = 1
    place_capsules(source, dest, walk)
    if connected_mask(walk)[2] or not walk[h//2, w//2]:
        raise ValueError("Unreachable cells in the expedition courtyard")
    walk.tofile(dest/"walk.bin")
    # The minimap covers the enclosed court and its rim, with each tank marked.
    edge = pad-8
    visible = walk[edge:-edge, edge:-edge]
    pixels = np.where(visible, 25, 153).astype("uint8")
    pixels[:6] = pixels[-6:] = pixels[:, :6] = pixels[:, -6:] = 50
    minimap = Image.fromarray(pixels).convert("RGB")
    save_png(minimap.resize((visible.shape[1]*4, visible.shape[0]*4), Image.Resampling.NEAREST),
             dest/"minimap.png")
    meta.update(name=ARENA, width=w//2, height=h//2, start=[w//2, h//2], atlas="../atlas.png",
                minimapSource="arena/walk.bin", minimapBounds=dict(x0=edge, y0=edge, x1=w-edge, y1=h-edge))
    for key in ("collision", "altitude"):
        meta[key].update(w=w, h=h)
    dump(dest/"map.json", meta)
    return {ARENA: {"file": "arena/map.json", "sourceRoomGAT": COURT, "scale": 2,
                    "walkableCells": int(walk.sum()), "capsules": 12}}


if __name__ == "__main__":
    monsters = ("whikebain", "kavac", "armaia", "erend", "rawrel", "ygnizem")
    bosses = (("lab_knight", "seyren"), ("lab_priest", "magaleta"),
              ("lab_assassin", "eremes"), ("lab_wizard", "katrinn"),
              ("lab_blacksmith", "harword"), ("lab_hunter", "shecil"))
    import_native_stage("lhz_dun01", "biolab_b1", [(name, name) for name in monsters] + list(bosses),
                        __doc__, npcs=(("npc_lab_director", "4_m_doctor"),),
                        crop=STORY, variants=build_courtyard)
