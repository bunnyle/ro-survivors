"""Import Ant Hell (anthell02) terrain, Maya, the ant family and BGM from an extracted RO client.

python3 scripts/build-ant-hell-map.py --source /path/to/RAGNAROK_261002-assets
Build dependencies: Pillow and numpy. Runtime needs only the exported web assets.
"""
from build_native_stage import import_native_stage

# Maya's own floor, the second level of Ant Hell, with the client's Ant Hell BGM.
MAP = "anthell02"
FOLDER = "ant_hell"
# (asset id, client sprite name). The enraged queen of the world boss's last phase is
# the client's darker Illusion Maya (ill_maya); maya_puple only differs by headdress.
MONSTERS = (("maya", "maya"), ("maya_enraged", "ill_maya"), ("andre", "andre"), ("deniro", "deniro"),
            ("piere", "piere"), ("soldier_andre", "soldier_andre"), ("vitata", "vitata"),
            ("giearth", "giearth"), ("ant_egg", "ant_egg"))


def main():
    import_native_stage(MAP, FOLDER, MONSTERS, __doc__)


if __name__ == "__main__":
    main()
