"""Extract the six shared Bio Lab wisps, without the monster body or equipment."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from build_pyramid_assets import ASSETS, dump, source_metadata
from ro_asset_packing import pack_sprite_atlas, save_png
from ro_client_assets import Client, read_actions, read_sprite


def wisps(client, monster):
    path = f"data/sprite/몬스터/{monster}"
    sprites = read_sprite(client.read(path + ".spr"))
    actions, _ = read_actions(client.read(path + ".act"))
    # Seyren and Eremes place the animated layer behind the idle body and head.
    idle = actions[0]
    frames = []
    for layers, _ in idle["frames"]:
        layer = layers[0]
        if layer["kind"] or layer["mirror"] or layer["angle"] or layer["sx"] != 1 or layer["sy"] != 1:
            raise ValueError("Unexpected aura transform")
        image = sprites[layer["index"]]
        anchor = (image.width // 2 - layer["x"], image.height // 2 - layer["y"])
        frames.append((image, anchor, layer["index"]))
    if len(frames) != 6 or len({frame[2] for frame in frames}) != 6:
        raise ValueError(f"Missing six-frame {monster} aura")
    return idle["delay"], frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    client = Client(parser.parse_args().source.resolve())
    delay, frames = wisps(client, "seyren")
    other_delay, other = wisps(client, "eremes")
    # Compare alpha masks, ignoring the palette colour of transparent pixels.
    if delay != other_delay or any(a[0].getchannel("A").tobytes() != b[0].getchannel("A").tobytes()
                                   for a, b in zip(frames, other)):
        raise ValueError("Bio Lab sprites no longer share an animated effect")
    atlas, rects, _ = pack_sprite_atlas([(im, anchor) for im, anchor, _ in frames])
    folder = ASSETS / "sprites" / "biolab"
    folder.mkdir(parents=True, exist_ok=True)
    image = folder / "fx_biolab_aura.png"
    sheet = folder / "fx_biolab_aura.json"
    save_png(atlas, image, source_metadata("data/sprite/몬스터/seyren.spr / .act"))
    dump(sheet, {"image": image.name, "frames": rects,
                 "actions": {"a0": {"delay": delay, "dirs": [list(range(len(frames)))], "sounds": {}}}})
    dump(folder / "import-provenance.json", {
        "sources": list(client.used.values()), "frames": [i for _, _, i in frames],
        "verifiedAgainst": [i for _, _, i in other],
        "notes": "Seyren idle action, first layer only. Original pixels, offsets and frame delay. Red glow and tint applied at runtime.",
        "outputs": [{"file": p.relative_to(ASSETS).as_posix(), "sha256": sha256(p.read_bytes()).hexdigest()}
                    for p in (image, sheet)]})
    path = ASSETS / "manifest.json"
    manifest = json.loads(path.read_text())
    manifest["sprites"]["fx_biolab_aura"] = sheet.relative_to(ASSETS).as_posix()
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(sheet.read_text())


if __name__ == "__main__":
    main()
