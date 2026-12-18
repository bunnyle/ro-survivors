"""Pack the supplied guild war Emperium for the native scenery loader."""

import argparse
import hashlib
from pathlib import Path

import numpy as np

from build_pyramid_assets import ASSETS, dump, source_metadata
from ro_asset_packing import save_png
from ro_client_assets import Client, read_model


MODEL = "data/model/길드전/엠펠리움.rsm"


def build(client, output):
    output.mkdir(parents=True, exist_ok=True)
    # The Emperium is one textured mesh. Keep its native scale and UVs.
    (texture, vertices), = read_model(client.read(MODEL)).items()
    source = "data/texture/" + texture.replace("\\", "/")
    save_png(client.image(source, transparent=True), output / "empelium_01.png", source_metadata(source))
    data = np.asarray(vertices, dtype="<f4").reshape(-1, 5)
    data.tofile(output / "models.bin")
    dump(output / "models.json", {
        "textures": ["empelium_01.png"],
        "models": [{"file": MODEL, "meshes": [{"tex": 0, "offset": 0, "count": len(data)}]}],
    })
    dump(output / "import-provenance.json", {
        "sources": list(client.used.values()),
        "outputs": [{"file": name, "sha256": hashlib.sha256((output / name).read_bytes()).hexdigest()}
                    for name in ("models.json", "models.bin", "empelium_01.png")],
    })


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    build(Client(parser.parse_args().source.resolve()), ASSETS / "props/emperium")
