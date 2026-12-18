"""Convert the supplied PC client textures and Monk sound used for the red Fury effect."""
import argparse
import hashlib
import json
from pathlib import Path

from build_pyramid_assets import ASSETS, source_metadata
from ro_asset_packing import save_png
from ro_client_assets import Client


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    client = Client(parser.parse_args().source.resolve())
    catalog = ASSETS / "manifest.json"
    manifest = json.loads(catalog.read_text())
    outputs = []
    textures = {"ring_red": "ring_red.tga", "current": "기류.tga",
                **{f"super{i}": f"super{i}.bmp" for i in range(1, 6)}}
    for key, name in textures.items():
        src = "data/texture/effect/" + name
        dst = f"fxtex/tex_fury_{key}.png"
        image = client.image(src, transparent=name.endswith(".bmp"))
        save_png(image, ASSETS / dst, source_metadata(src))
        manifest["fxTextures"][f"tex_fury_{key}"] = dst
        outputs.append(dst)
    sound = "sounds/monk_fury.wav"
    (ASSETS / sound).write_bytes(client.read("data/wav/effect/mon_폭기.wav"))
    outputs.append(sound)
    manifest["sounds"]["monk_fury"] = sound
    catalog.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    report = {"sources": list(client.used.values()),
              "outputs": [{"file": file, "sha256": hashlib.sha256((ASSETS / file).read_bytes()).hexdigest()}
                          for file in outputs],
              "notes": "Client pixels and audio. Magenta BMP key removed. Red tint, ring geometry and timing are applied at runtime."}
    path = ASSETS / "fxtex/monk-fury-sources.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print("Monk Fury:", len(outputs), "assets")


if __name__ == "__main__":
    main()
