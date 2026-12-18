"""Pack Maya's native idle and walk actions without loading the full boss in town.

python3 scripts/build-maya-pet.py --source /path/to/RAGNAROK_261002-assets
"""
import argparse
import json
from pathlib import Path

from build_pyramid_assets import ASSETS, build_sprite
from ro_asset_packing import shared_sound_files
from ro_client_assets import Client


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    client = Client(parser.parse_args().source.resolve())
    manifest = json.loads((ASSETS / "manifest.json").read_text())
    # Share the existing Ant Hell movement sound. The pet lives alongside the
    # other companions, outside the directory replaced by the map importer.
    target = ASSETS / manifest["sprites"]["maya_pet"]
    report = build_sprite(client, target.stem, target.parent, manifest,
                          source="data/sprite/몬스터/maya", folder="ant_hell",
                          sound_files=shared_sound_files(ASSETS, manifest),
                          truecolor=True, states=("idle", "walk"))
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
