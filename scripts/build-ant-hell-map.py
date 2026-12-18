"""Rebuild the Ant Hell web assets from the extracted native client.

python3 scripts/build-ant-hell-map.py --source /path/to/RAGNAROK_261002-assets
Requires Pillow and numpy at build time only.
"""
from build_ant_hell_assets import main

if __name__ == "__main__":
    main()
