"""Import original advanced job bodies and Peco variants from the extracted RO client.

Requires Pillow and numpy. Uses the same client overlay, ACT reader and lossless
atlas packing as the existing native sprite importers.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from build_pyramid_assets import ASSETS, dump, source_metadata
from ro_asset_packing import pack_sprite_atlas, save_png
from ro_client_assets import Client, read_actions, read_sprite_indexed


ACTIONS = ("idle", "walk", "sit", "pickup", "ready", "attack", "hurt",
           "freeze", "dead", "freeze2", "attack2", "attack3", "cast")
JOBS = {
    "lord_knight": ("로드나이트", "knight"),
    "lord_knight_peco": ("로드페코", "knight_peco"),
    "paladin_peco": ("페코팔라딘", "crusader_peco"),
    "high_wizard": ("하이위저드", "wizard"),
    "clown": ("클라운", "bard"),
    "gypsy": ("집시", "bard"),
    "champion": ("챔피온", "monk"),
    "assassin_cross": ("어쌔신크로스", "assassin"),
    "stalker": ("스토커", "rogue"),
    "whitesmith": ("화이트스미스", "blacksmith"),
    "creator": ("크리에이터", "alchemist"),
}


def render_pose(images, layers):
    parts = []
    for layer in layers:
        if layer["index"] < 0:
            continue
        if layer["kind"] or layer["color"] != (255, 255, 255, 255):
            raise ValueError("Body uses a non-indexed or tinted ACT layer")
        image = images[layer["index"]]
        if layer["mirror"]:
            image = ImageOps.mirror(image)
        if layer["sx"] < 0:
            image = ImageOps.mirror(image)
        if layer["sy"] < 0:
            image = ImageOps.flip(image)
        if (abs(layer["sx"]), abs(layer["sy"])) != (1, 1):
            image = image.resize((max(1, round(image.width * abs(layer["sx"]))),
                                  max(1, round(image.height * abs(layer["sy"])))),
                                 Image.Resampling.NEAREST)
        if layer["angle"]:
            image = image.rotate(-layer["angle"], resample=Image.Resampling.NEAREST, expand=True)
        # Match the existing bodies and heads: floor the top-left coordinate
        # before trimming, so odd-sized frames don't drift right or down.
        left = layer["x"] - (image.width + 1) // 2
        top = layer["y"] - (image.height + 1) // 2
        parts.append((image, left, top))
    if not parts:
        raise ValueError("Empty character body frame")
    left = min(x for _, x, _ in parts)
    top = min(y for _, _, y in parts)
    right = max(x + image.width for image, x, _ in parts)
    bottom = max(y + image.height for image, _, y in parts)
    canvas = Image.new("RGBA", (right - left, bottom - top))
    for image, x, y in parts:
        canvas.alpha_composite(image, (x - left, y - top))
    box = canvas.getbbox()
    if not box:
        raise ValueError("Transparent character body frame")
    return canvas.crop(box), (-left - box[0], -top - box[1])


def build_body(client, job, source_name, gender, target):
    sex = "남" if gender == "m" else "여"
    source = f"data/sprite/인간족/몸통/{sex}/{source_name}_{sex}"
    indices, palette = read_sprite_indexed(client.read(source + ".spr"))
    actions, _ = read_actions(client.read(source + ".act"), include_anchors=True)
    if len(actions) != len(ACTIONS) * 8:
        raise ValueError(f"Unexpected character action count: {source}")
    # Red stores the original SPR index. The existing loader resolves the palette.
    images = []
    for pixels in indices:
        rgba = np.zeros((*pixels.shape, 4), dtype=np.uint8)
        rgba[:, :, 0] = pixels
        rgba[:, :, 3] = np.where(pixels > 0, 255, 0)
        images.append(Image.fromarray(rgba))
    rendered, lookup, exported = [], {}, {}
    for group, name in enumerate(ACTIONS):
        directions = []
        for direction in range(8):
            action = actions[group * 8 + direction]
            poses = []
            for (layers, _), anchors in zip(action["frames"], action["anchors"]):
                image, origin = render_pose(images, layers)
                key = (image.size, origin, hashlib.sha256(image.tobytes()).digest())
                if key not in lookup:
                    lookup[key] = len(rendered)
                    rendered.append((image, origin))
                if len(anchors) != 1:
                    raise ValueError(f"Expected one head attachment: {source}, {name}")
                _, x, y, _ = anchors[0]
                poses.append([lookup[key], x, y])
            directions.append(poses)
        exported[name] = {"delay": actions[group * 8]["delay"], "dirs": directions}

    sheet, frames, _ = pack_sprite_atlas(rendered, share_mirrors=False)
    colors = []
    # Clown is called 클라운 in sprites and 크라운 in palettes.
    palette_name = "크라운" if job == "clown" else source_name
    for number in range(4):
        path = f"data/palette/몸/{palette_name}_{sex}_{number}.pal"
        raw = client.read(path) if path.casefold() in client.files else palette.tobytes()
        colors.append(np.frombuffer(raw, dtype=np.uint8).reshape(256, 4).copy())
        colors[-1][:, 3] = 255
        colors[-1][0, 3] = 0
    name = f"body_{job}_{gender}"
    meta = source_metadata(source + ".spr / .act")
    save_png(sheet, target / f"{name}.png", meta)
    save_png(Image.fromarray(np.stack(colors)), target / f"{name}.pal.png", meta)
    dump(target / f"{name}.json", {
        "image": f"{name}.png", "palette": f"{name}.pal.png", "palettes": len(colors),
        "frames": frames, "actions": exported,
    })
    return {"job": job, "gender": gender, "source": source, "frames": len(frames),
            "atlasSize": list(sheet.size), "palettes": len(colors)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    args = parser.parse_args()
    client = Client(args.source.resolve())
    manifest_path = ASSETS / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    target = ASSETS / "parts"
    reports = []
    for job, (name, base) in JOBS.items():
        genders = ("m",) if job == "clown" else ("f",) if job == "gypsy" else ("m", "f")
        for gender in genders:
            report = build_body(client, job, name, gender, target)
            reports.append(report)
            manifest["characters"]["bodies"].setdefault(job, {})[gender] = {
                "json": f"parts/body_{job}_{gender}.json", "palettes": report["palettes"],
            }
        # The original client shares weapon and shield sprites with the second job.
        # Keep those original item mappings, including dual-wield and item variants.
        for category in ("weapons", "shields", "dual"):
            parts = manifest["equipment"].get(category, {}).get(base, {})
            if parts:
                manifest["equipment"][category][job] = {
                    gender: parts[gender] for gender in genders if gender in parts
                }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    outputs = []
    for report in reports:
        for suffix in (".json", ".png", ".pal.png"):
            path = target / f"body_{report['job']}_{report['gender']}{suffix}"
            outputs.append({"file": path.relative_to(ASSETS).as_posix(),
                            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
    dump(target / "advanced-jobs-provenance.json", {
        "bodies": reports, "sources": client.used, "outputs": outputs,
        "notes": "Native SPR indices and palettes, ACT timing, transforms and head attachments. "
                 "Clown uses the male body and Gypsy the female body in the original client.",
    })
    print(json.dumps(reports, ensure_ascii=False))


if __name__ == "__main__":
    main()
